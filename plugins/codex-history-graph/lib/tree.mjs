import {randomUUID} from 'node:crypto';
import {readProjects} from './projects.mjs';

// Bound concurrent metadata reads. The list endpoint may omit forkedFromId.
export async function eachLimited(items,fn){
  const queue=items.values();
  await Promise.all(Array.from({length:Math.min(items.length,3)},async()=>{
    for(const item of queue)await fn(item);
  }));
}

export async function resolveFamily(service,id,active){
  const current=await service.read(id);
  const byId=new Map(active.map(t=>[t.id,t]));
  byId.set(id,current);
  const saved=new Map(service.branches().map(b=>[b.childThreadId,b]));
  await eachLimited([...byId.values()],async t=>{
    if(t.forkedFromId || service.parents.has(t.id))return;
    try { await service.read(t.id); } catch { /* Retry on next refresh. */ }
  });
  const parent=t=>t.forkedFromId || service.parents.get(t.id) || saved.get(t.id)?.parentThreadId;
  const children=new Map();
  for(const t of byId.values()){
    const key=parent(t);
    if(!children.has(key))children.set(key,[]);
    children.get(key).push({...t,forkedFromId:key});
  }
  let root=current;
  const path=new Set();
  while(byId.has(parent(root))){
    if(path.has(root.id))throw Error('Conversation ancestry contains a cycle');
    path.add(root.id);root=byId.get(parent(root));
  }
  const family=[root];
  for(const t of family){
    const next=children.get(t.id)||[];
    next.sort((a,b)=>(a.createdAt||0)-(b.createdAt||0)||a.id.localeCompare(b.id));
    family.push(...next);
  }
  return family;
}

export async function verifyFork(service,branch){
  const {childThreadId:id,parentThreadId:parent,parentTurnId:turn}=branch;
  const child=await service.read(id);
  if(child.forkedFromId!==parent)throw Error('Could not verify the parent conversation');
  const original=await service.turns(parent,'summary');
  const fork=await service.turns(id,'summary');
  const boundary=original.findIndex(t=>t.id===turn);
  if(boundary<0 || fork.length!==boundary+1 || !fork.every((t,i)=>t.id===original[i].id))
    throw Error('Inherited turns differ from the selected fork point');
  return child;
}

// Only a native ID or a unique, exact project root can be used for a write.
// Never persist the overview's approximate grouping of nested directories.
async function destination(service,parent,child){
  if(child.projectId || child.forkedFromId!==parent.id)return;
  if(parent.projectId)return {projectId:parent.projectId,projectName:service.matchProject?.(parent)?.projectName};
  if(!parent.cwd || parent.cwd!==child.cwd || service.demo)return;
  const match=await readProjects(service.rpc);
  return match(parent,true);
}

async function assign(service,id,projectId){
  await service.rpc.request('thread/metadata/update',{threadId:id,projectId});
  const check=await service.read(id);
  if(check.projectId!==projectId)throw Error('Could not verify the project assignment');
}

export async function inheritProject(service,child){
  const parent=await service.read(child.forkedFromId);
  if(child.projectId && parent.projectId && child.projectId!==parent.projectId)
    throw Error('Branch already belongs to another project');
  const target=await destination(service,parent,child);
  if(target)await assign(service,child.id,target.projectId);
  else if(!child.projectId && !service.demo)throw Error('Could not determine the project automatically');
}

async function candidate(service,id,visible){
  const child=await service.read(id);
  if(!visible.has(child.forkedFromId)||child.projectId)return;
  const parent=await service.read(child.forkedFromId);
  const target=await destination(service,parent,child);
  if(!target)return;
  return {id,parentId:parent.id,name:child.name||'Untitled branch',parentName:parent.name||'Untitled conversation',
    inferred:!parent.projectId,...target};
}

export async function previewRepairs(service,threads){
  const visible=new Set(threads.map(t=>t.id));
  const items=[];let skipped=0;
  await eachLimited(threads.filter(t=>!t.projectId),async t=>{
    try {
      const item=await candidate(service,t.id,visible);
      if(item)items.push(item);
    }catch{skipped++}
  });
  items.sort((a,b)=>a.name.localeCompare(b.name));
  const token=randomUUID();
  service.repairPlan={token,items,until:Date.now()+300000};
  return {token,items,skipped};
}

export async function applyRepairs(service,threads,token,ids){
  const plan=service.repairPlan;
  if(!plan || plan.token!==token || Date.now()>plan.until)throw Error('Preview the branches to repair again');
  if(!Array.isArray(ids) || !ids.length || !ids.every(id=>plan.items.some(t=>t.id===id)))throw Error('Select branches from the preview');
  const chosen=plan.items.filter(t=>ids.includes(t.id));
  service.repairPlan=null;
  const visible=new Set(threads.map(t=>t.id));
  let updated=0;
  for(const item of chosen){
    if(!visible.has(item.id))continue;
    try{
      const fresh=await candidate(service,item.id,visible);
      if(fresh?.parentId!==item.parentId || fresh.projectId!==item.projectId)continue;
      await assign(service,item.id,item.projectId);
      updated++;
    }catch{ /* Other independent assignments may still succeed. */ }
  }
  return {updated,skipped:chosen.length-updated};
}
