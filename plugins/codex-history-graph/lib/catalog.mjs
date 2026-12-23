// Index only thread metadata. The tail is revisited on page changes and periodically
// so older archives, moves and renames eventually reconcile without reading turns.
export class Catalog {
  constructor(service){this.service=service;this.at=0;this.fullAt=0;this.revision=0}
  invalidate(){this.at=this.fullAt=0;this.revision++}
  async get(force=false){
    if(this.pending){
      const page=await this.pending;
      if(!force)return page;
    }
    if(!force && this.cache && Date.now()-this.at<2500)return this.cache;
    this.pending=this.scan(force).finally(()=>this.pending=null);
    return this.pending;
  }
  async scan(force){
    const rev=this.revision;
    let page=await this.service.list();
    const first=JSON.stringify(page);
    if(!force && this.cache && first===this.first && Date.now()-this.fullAt<120000){
      this.at=Date.now();return this.cache;
    }
    const ids=new Map(),seen=new Set();
    for(;;){
      for(const t of page.threads)ids.set(t.id,t);
      if(!page.nextCursor)break;
      if(seen.has(page.nextCursor))throw Error('Conversation pagination failed. Try refreshing later.');
      seen.add(page.nextCursor);
      page=await this.service.list({cursor:page.nextCursor});
    }
    if(rev!==this.revision)return this.scan(true);
    for(const old of this.cache?.threads || [])if(!ids.has(old.id))this.service.archived.add(old.id);
    this.first=first;this.at=this.fullAt=Date.now();
    this.cache={threads:[...ids.values()],demo:this.service.demo};
    return this.cache;
  }
}
