const parts=path=>(path||'').split(/[\\/]/).filter(Boolean);
export const projectKey=t=>t?.projectName && t.projectId?'project:'+t.projectId:'dir:'+(t?.cwd||'');
const projectLabel=t=>t.projectName || parts(t.cwd).at(-1) || 'Other conversations';

// Project grouping is structural only. It never creates context edges.
export function overview(threads) {
  const groups=new Map(), nodes=[], edges=[];
  for(const t of threads){
    const id=projectKey(t);
    if(!groups.has(id))groups.set(id,[]);
    groups.get(id).push(t);
  }
  const labels=[...groups.values()].map(items=>projectLabel(items[0]));
  for(const [id,items] of groups){
    const first=items[0], name=projectLabel(first);
    const path=[...new Set(items.map(t=>t.cwd).filter(Boolean))].join('\n');
    const label=!first.projectName && first.cwd && labels.filter(n=>n===name).length>1
      ? parts(first.cwd).slice(-2).join('/') : name;
    nodes.push({id,label,project:true,count:items.length,path});
    for(const t of items){
      nodes.push({id:t.id,label:t.name,session:t,group:id});
      edges.push({from:id,to:t.id,type:'group'});
    }
  }
  return {nodes,edges,threads,overview:true};
}

const normalized=value=>(value||'').normalize('NFKC').trim().toLowerCase();
export function searchCatalog(threads,query,loaded=[]) {
  const q=normalized(query), matches=value=>normalized(value).includes(q);
  const hits=[], seen=new Set(), visible=new Map(threads.map(t=>[t.id,t]));
  for(const node of loaded){
    const session=visible.get(node.threadId);
    if(!session || (q ? ![node.label,node.user,node.preview].some(matches) : !node.favorite))continue;
    hits.push({session,node});
    seen.add(node.id);
  }
  if(q)for(const session of threads){
    for(const node of session.customNodes || []){
      if(!seen.has(node.id) && matches(node.label))hits.push({session,node});
    }
  }
  for(const session of threads){
    const project=projectLabel(session);
    if(!q || [session.name,project,session.cwd].some(matches))hits.push({session,project});
  }
  return hits;
}

export function overviewLayout(graph,folds,width){
  const positions=new Map(), parents=new Map(),children=new Map();
  const count=graph.nodes.filter(n=>n.project).length;
  const cols=Math.max(1,Math.min(count,Math.floor((width-16)/320)));
  const span=Math.min(360,Math.max(180,(width-20)/cols));
  const heights=Array(cols).fill(0);
  let column=0;
  for(const n of graph.nodes){
    if(n.project){
      column=heights.indexOf(Math.min(...heights));
      if(heights[column])heights[column]+=18;
      children.set(n.id,[]);
    }else{
      children.get(n.group).push(n.id);
      parents.set(n.id,n.group);
      if(folds.has(n.group))continue;
    }
    const indent=n.project?0:26;
    positions.set(n.id,{x:column*span+indent,y:heights[column],w:span-indent-8});
    heights[column]+=n.project?43:38;
  }
  return {positions,parents,children,width:span*cols-8,height:Math.max(...heights)};
}
export function groupPath(a,b){
  const x=a.x+14,y=a.y+22,u=b.x+9,v=b.y+17;
  return 'M'+x+' '+y+' V'+(v-13)+' Q'+x+' '+v+' '+(x+13)+' '+v+' H'+u;
}
