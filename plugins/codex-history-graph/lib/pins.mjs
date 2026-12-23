import {publicTurn,nodeKey} from './graph.mjs';
import {eachLimited} from './tree.mjs';

// Keep only ordered references in SQLite. Resolve display text against the
// current account's active catalog, including labels changed in other panels.
export class Pinboard {
  constructor(service){
    this.service=service;
    this.store=service.store;
    this.cache=new Map();
  }

  async collect(thread,wanted){
    const cached=this.service.summaries.get(thread.id);
    const turns=cached && cached.updatedAt===thread.updatedAt
      ? cached.turns : (await this.service.turns(thread.id,'summary')).map(publicTurn);
    const found=new Map();
    turns.forEach((turn,i)=>{
      const id=nodeKey(thread.id,turn.id);
      if(wanted.has(id))found.set(id,{id,threadId:thread.id,turnId:turn.id,index:i+1,
        user:turn.user,preview:turn.preview});
    });
    for(const id of wanted)this.cache.set(id,{time:thread.updatedAt,node:found.get(id)});
  }

  async update(input,threads){
    const {op,id,target}=input;
    const owner=typeof id==='string' ? id.split(':')[0] : '';
    const active=new Map(threads.map(t=>[t.id,t]));
    if(op==='hide' && typeof input.hidden==='boolean'){
      this.store.set('pinsHidden',input.hidden);
      return;
    }
    if(!active.has(owner) || !id.startsWith(owner+':'))throw Error('Only active conversations from this account are supported');
    if(op==='add'){
      await this.collect(active.get(owner),new Set([id]));
      if(!this.cache.get(id)?.node){
        this.cache.delete(id);
        throw Error('Turn missing');
      }
    }
    // Re-read after any await so two panels cannot overwrite each other's adds.
    const ids=this.store.get('pins',[]);
    const index=ids.indexOf(id);
    if(op==='add'){
      if(index<0)ids.push(id);
      this.store.set('pinsHidden',false);
    }else if(op==='remove'){
      if(index>=0)ids.splice(index,1);
      this.cache.delete(id);
    }else if(op==='move'){
      const dest=ids.indexOf(target);
      if(index<0 || dest<0 || !active.has(target.split(':')[0]))throw Error('Pinned turns changed. Refresh the graph.');
      ids.splice(index,1);
      ids.splice(dest,0,id);
    }else throw Error('Invalid pin action');
    this.store.set('pins',ids);
  }

  async snapshot(threads){
    const visible=new Map(threads.map(t=>[t.id,t]));
    const ids=this.store.get('pins',[]).filter(id=>visible.has(id.split(':')[0]));
    const hidden=this.store.get('pinsHidden',false);
    const kept=new Set(ids);
    for(const id of this.cache.keys())if(!kept.has(id))this.cache.delete(id);
    if(hidden)return {items:ids.map(id=>({id})),hidden};
    const missing=new Map();
    for(const id of ids){
      const owner=id.split(':')[0];
      const row=this.cache.get(id);
      if(row && row.time===visible.get(owner).updatedAt)continue;
      if(!missing.has(owner))missing.set(owner,new Set());
      missing.get(owner).add(id);
    }
    await eachLimited([...missing],async ([owner,wanted])=>{
      try{
        await this.collect(visible.get(owner),wanted);
      }catch{ /* A temporarily unavailable pin must not block the graph. */ }
    });
    const labels=this.store.get('labels',{});
    const items=ids.map(id=>{
      const threadId=id.split(':')[0];
      const node=this.cache.get(id)?.node;
      return {id,threadId,...node,label:labels[id]||'',unavailable:!node};
    });
    return {items,hidden};
  }
}
