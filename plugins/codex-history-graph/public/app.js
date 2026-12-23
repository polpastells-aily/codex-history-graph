import {createPinboard} from './pins.js';
import {layout,edgePath,titleFor,findText} from './layout.js';

import {overview,overviewLayout,groupPath,projectKey,searchCatalog} from './overview.js';
const panel=window.webkit?.messageHandlers?.historyPanel;
const request=new URLSearchParams(location.search);
const $ = id => document.getElementById(id);
const view = $('view'), world = $('world'), menu = $('menu'), dialog = $('dialog'), content = $('content');
const token = location.hash.slice(1) || sessionStorage.getItem('map-key') || localStorage.getItem('map-key');
if(token) {
  sessionStorage.setItem('map-key', token);
  localStorage.setItem('map-key', token);
  history.replaceState(null,'',location.pathname + location.search);
}
const make = (tag,text,cls) => {
  const e=document.createElement(tag);
  if(text !== undefined) e.textContent=text;
  if(cls) e.className=cls;
  return e;
};
const button = (label,fn,cls) => {
  const b=make('button',label,cls); b.type='button';
  b.onclick=()=>Promise.resolve().then(fn).catch(fail); return b;
};
let catalog=[],lastNode,observed=0,loadedStamp='',loadingMap=false;
const projectFolds=new Set();
const isMap=()=>!!graph?.overview;
const treeViews=new Map();
function stamp(id){
  const ids=new Set(graph?.threads?.map(t=>t.id));
  ids.add(id);
  return JSON.stringify(catalog.map(t=>ids.has(t.id)
    ?[t.id,t.updatedAt,t.name,t.status?.type,t.customNodes,t.forkedFromId]:t.id).sort((a,b)=>String(a).localeCompare(String(b))));
}
let graph, tree, thread, selected, demo, serial=0, noticeTimer, hoverTimer, currentCheck=0;
let transform={x:0,y:0,z:1}, linkFrom=null, busy=false;
const collapsed=new Set(), checks=new Map(), elements=new Map(), paths=[];
const nodeById=id=>graph.nodes.find(n=>n.id===id);
const source=n=>graph.memberships[n.id]?.includes(thread)?thread:n.threadId;
const key=(n,id=source(n))=>id+'|'+n.turnId+'|'+graph.threadTips[id];
const tip=()=>graph.pending?.[thread] || graph.threadTips[thread];
const current=()=>graph.threads.find(t=>t.id===thread);
const short=s=>s.replace(/\s+/g,' ').trim();
async function api(path,data) {
  const res=await fetch('/api/'+path,{method:data===undefined?'GET':'POST',headers:{'X-Graph-Token':token||'','Content-Type':'application/json'},body:JSON.stringify(data)});
  const value=await res.json();
  if(!res.ok) throw new Error(value.error || 'Request failed');
  return value;
}
let pinVersion=0;
function renderPins(result){
  const height=view.clientHeight;
  pins.render(result);
  // Keep the graph centered in its own viewport, preserving manual zoom and pan.
  const delta=view.clientHeight-height;
  if(delta && graph){
    transform.y+=delta/2;
    apply();
  }
}
const pins=createPinboard({
  bar:$('pinboard'),list:$('pins'),title:titleFor,menu:showMenu,hideHint,
  hover:(pin,el)=>hover(pin,el,true),
  activate:(pin,open)=>visitPin(pin,open).catch(fail),
  rename:pin=>editTitle(pin),
  change:async input=>{
    try{
      const result=await api('pin',input);
      pinVersion++;renderPins(result);
      if(input.op==='add'){
        const item=Array.from($('pins').children).find(el=>el.dataset.id===input.id);
        item?.scrollIntoView({block:'nearest'});
      }
    }catch(error){fail(error)}
  }
});
async function visitPin(pin,open){
  if(loadingMap||busy)return;
  loadingMap=true;
  clearMenu();linkFrom=null;
  try{
    if(!graph||isMap()||thread!==pin.threadId||!nodeById(pin.id))await load(pin.threadId);
    const n=nodeById(pin.id);
    if(!n || thread!==pin.threadId || n.turnId!==pin.turnId){
      toast('This turn has changed. Refresh the graph.');return;
    }
    if(!tree.positions.has(n.id)){
      for(let p=tree.parents.get(n.id);p;p=tree.parents.get(p))collapsed.delete(p);
      draw();
    }
    currentCheck++;selected=n.id;markSelection();
    if(transform.z<.55)fit(true);
    reveal(n.id);
    if(open)await select(n);
    else if(n.id!==graph.threadTips[thread])check(n).catch(fail);
  }finally{loadingMap=false}
}
function editTitle(n){
  rename('Turn title',n.label||titleFor(n),async label=>{
    await api('label',{id:n.id,label});
    await syncIndex();
  });
}
function togglePins(){
  clearMenu();
  if(!pins.count){toast('Right-click a turn and choose Pin to top.');return}
  return pins.toggle();
}
function toast(text,action,fn,ttl=4000) {
  clearTimeout(noticeTimer);
  const box=$('toast'); box.replaceChildren(document.createTextNode(text));
  if(action) box.append(button(action,()=>{box.hidden=true;return fn()}));
  box.hidden=false;
  if(ttl)noticeTimer=setTimeout(()=>box.hidden=true,ttl);
}
function fail(error) { toast(error.message || 'Action failed. Try again.',null,null,6400); }
function empty(message) {
  const box=$('empty');box.hidden=false;box.replaceChildren(document.createTextNode(message));
  if(token) box.append(button('Choose a conversation',()=>picker()));
}
function position(box,x,y) {
  box.hidden=false;
  box.style.left=Math.max(8,Math.min(x,innerWidth-box.offsetWidth-8))+'px';
  box.style.top=Math.max(8,Math.min(y,innerHeight-box.offsetHeight-8))+'px';
}
function hideHint(){clearTimeout(hoverTimer);$('hint').hidden=true}
function clearMenu(){menu.hidden=true;hideHint()}
function hover(node,el,pinned=false){
  hideHint();
  hoverTimer=setTimeout(()=>{
    if(!menu.hidden || dialog.open || !el.isConnected || !el.matches(':hover') || pointers.size) return;
    const box=$('hint'),rect=el.getBoundingClientRect();
    if(pinned){
      const t=catalog.find(t=>t.id===node.threadId);
      const project=t?.projectName || t?.cwd?.split(/[\\/]/).filter(Boolean).at(-1);
      box.replaceChildren(make('small',[project,t?.name,node.index?'Turn '+node.index:''].filter(Boolean).join(' · ')));
      box.append(make('strong',short(node.user||'').slice(0,120)||node.label||'Turn unavailable'));
      if(node.preview)box.append(make('p',short(node.preview)));
    }else if(isMap()){
      box.replaceChildren(make('strong',node.label));
      box.append(make('p',node.project?(node.path || 'Other conversations'):(node.session.cwd || '')));
    }else if(node.pending){
      box.replaceChildren(make('strong',node.threadName),make('p','Forked at turn '+node.index+' · Continue in Codex'));
    }else{
    box.replaceChildren(make('small','Turn '+node.index+' · '+node.threadName.slice(0,36)));
    box.append(make('strong',short(node.user).slice(0,96) || titleFor(node)));
    if(node.preview) box.append(make('p',short(node.preview)));
    const result=checks.get(key(node));
    if(result) box.append(make('p',checkLabel(result)));
    }
    position(box,rect.left,rect.bottom+7);
    if(box.getBoundingClientRect().top<rect.bottom) position(box,rect.left,rect.top-box.offsetHeight-6);
  },520);
}
function apply(){
  const {x,y,z}=transform;
  world.style.transform='translate('+x+'px,'+y+'px) scale('+z+')';
  world.classList.toggle('tiny',z<.55);
}
function fit(focus=false){
  if(!tree?.positions.size)return;
  const z=Math.max(.18,Math.min(1.1,(innerWidth-22)/tree.width,(view.clientHeight-52)/tree.height));
  const zoom=focus?(isMap()?Math.min(1,Math.max(.94,z)):Math.max(graph.threads.length>1 ? .56 : .86,z)):z;
  const p=tree.positions.get(selected);
  const y=tree.height*zoom<=view.clientHeight-48?(view.clientHeight-tree.height*zoom)/2:
    Math.min(32,Math.max(view.clientHeight-32-tree.height*zoom,view.clientHeight*.62-(p?.y||0)*zoom));
  transform={x:Math.max(10,(innerWidth-tree.width*zoom)/2),y,z:zoom};
  apply();
}
function zoomTo(next,x=innerWidth/2,y=view.offsetTop+view.clientHeight/2) {
  if(!graph || loadingMap)return;
  y-=view.offsetTop;
  const z=Math.max(isMap() ? .24 : .12,Math.min(3.5,next)), ratio=z/transform.z;
  transform={x:x-(x-transform.x)*ratio,y:y-(y-transform.y)*ratio,z};apply();
}
function markSelection(){
  pins.mark(isMap()?null:selected);
  const route=new Set();
  for(let id=selected;id;id=tree.parents.get(id))route.add(id);
  for(const [id,el] of elements){
    el.classList.toggle('selected',id===selected);
    el.classList.toggle('on-route',!isMap()&&route.has(id));
    el.setAttribute('aria-pressed',String(id===selected));
  }
  for(const [e,path] of paths){
    const active=route.has(e.to) && e.type!=='reference';
    path.classList.toggle('route',active);
    if(active)$('wires').append(path);
  }
}
function draw(){
  if(!graph)return;
  tree=isMap()?overviewLayout(graph,projectFolds,innerWidth):layout(graph,collapsed,innerWidth);
  elements.clear();paths.length=0;
  $('wires').replaceChildren();$('nodes').replaceChildren();
  $('empty').hidden=true;
  if(!tree.positions.size){empty(isMap()?'No active conversations':'This conversation has no turns yet.');return}
  for(const e of graph.edges){
    const a=tree.positions.get(e.from),b=tree.positions.get(e.to); if(!a||!b)continue;
    const path=document.createElementNS('http://www.w3.org/2000/svg','path');
    path.setAttribute('d',isMap()?groupPath(a,b):edgePath(a,b,e.type,tree.columns));path.setAttribute('class',e.type);
    $('wires').append(path);paths.push([e,path]);
  }
  const byId=new Map(graph.nodes.map(n=>[n.id,n]));
  const threadNames=new Map((graph.threads || []).map(t=>[t.id,t.name]));
  for(const [id,p] of tree.positions){
    const n=byId.get(id),el=make('button',undefined,'turn');
    el.style.left=p.x+'px';el.style.top=p.y+'px';el.style.width=p.w+'px';
    el.setAttribute('aria-label',isMap()?(n.project?'Project, ':'Conversation, ')+n.label:'Turn '+n.index+', '+titleFor(n));
    if(isMap()){
      el.classList.add(n.project?'project':'session');
      if(n.session)el.dataset.session=n.id;
    }
    if(n.pending){
      el.classList.add('pending');
      el.setAttribute('aria-label','Awaiting follow-up, '+n.threadName);
    }
    if(n.status==='inProgress')el.classList.add('generating');
    el.classList.toggle('starred',!!n.favorite);el.classList.toggle('folded',(isMap()?projectFolds:collapsed).has(id));
    if(!isMap() && tree.branchStarts.has(n.id)){
      const name=threadNames.get(n.threadId) || n.threadName;
      if(name){
        el.append(make('span',name,'branch-label'));
        el.setAttribute('aria-label',name+', '+(n.pending ? 'Awaiting follow-up' : 'Turn '+n.index+', '+titleFor(n)));
      }
    }
    el.append(make('i',undefined,'dot'),make('span',titleFor(n),'name'));
    if(n.project)el.append(make('small',String(n.count)));
    el.onclick=evt=>{if(!moved || evt.detail===0) select(n).catch(fail)};
    el.oncontextmenu=evt=>{evt.preventDefault();evt.stopPropagation();nodeMenu(n,evt.clientX,evt.clientY)};
    el.onpointerenter=()=>hover(n,el);el.onpointerleave=hideHint;
    el.onkeydown=evt=>{
      if(evt.key==='ContextMenu'||(evt.shiftKey&&evt.key==='F10')){
        evt.preventDefault();const r=el.getBoundingClientRect();nodeMenu(n,r.left,r.bottom);
      }
    };
    $('nodes').append(el);elements.set(id,el);if(!isMap()&&!n.pending)flag(n);
  }
  markSelection();apply();
}
function checkLabel(result){
  if(result.status==='changed')return 'Files changed · '+(result.recordedChanges?.length||0)+' recorded entries, '+(result.changes?.length||0)+' fingerprint changes';
  return result.status==='consistent'?'Checked files match':'File status unknown';
}
function flag(node){
  const el=elements.get(node.id);if(!el)return;
  el.querySelector('.flag')?.remove();
  const r=checks.get(key(node)); if(!r||r.status==='consistent')return;
  const dot=make('i',undefined,'flag '+r.status);dot.setAttribute('aria-label',checkLabel(r));
  dot.onclick=evt=>{evt.stopPropagation();showFiles(r)};el.append(dot);
}
async function check(node,show=false){
  const id=source(node),cacheKey=key(node,id),run=++currentCheck;
  const r=await api('consistency?'+new URLSearchParams({threadId:id,turnId:node.turnId}));
  if(run!==currentCheck || !graph || !nodeById(node.id))return;
  checks.set(cacheKey,r);flag(node);
  if(show)showFiles(r);
  else if(r.status==='changed' && selected===node.id)toast('Files changed after this turn','View',()=>showFiles(r),5200);
}
function modal(title,...children){
  clearMenu();dialog.querySelector('h2').textContent=title;content.replaceChildren(...children);
  if(!dialog.open)dialog.showModal();
}
function showFiles(r){
  const items=[make('p',r.message),make('small',r.cwd||'')];
  for(const [label,values] of [['File changes recorded after this turn',r.recordedChanges],['Changes since the fingerprint baseline',r.changes]]){
    if(!values?.length)continue;
    const list=make('ul');for(const f of values)list.append(make('li',(typeof f.kind==='string'?f.kind+' · ':'')+f.path));
    items.push(make('p',label),list);
  }
  if(r.opaqueCommands)items.push(make('p','Some tool actions may omit file changes.','muted'));
  if(r.skipped?.length)items.push(make('p',r.skipped.length+' entries skipped.','muted'));
  modal(checkLabel(r),...items);
}
async function copyPhrase(n) {
  const phrase=findText(n,graph);
  try {await navigator.clipboard.writeText(phrase);toast('Copied. Press ⌘F in the chat and paste to search.')}
  catch {const input=make('input');input.readOnly=true;input.value=phrase;modal('Copy this text and press ⌘F in the chat',input);input.select()}
}
async function native(id,node){
  if(demo)return;
  try {return (await api('open',{threadId:id,node})).confirmed}
  catch(error){
    const a=make('a','Open conversation in Codex');a.href='codex://threads/'+encodeURIComponent(id);
    modal('Open conversation',make('p',error.message),a);
  }
}
function saveView(){
  if(graph?.rootId)treeViews.set(graph.rootId,{transform:{...transform},folds:[...collapsed]});
}
function reveal(id){
  const p=tree.positions.get(id);if(!p)return;
  const {x,y,z}=transform,px=x+(p.x+14)*z,py=y+(p.y+17)*z;
  if(px<10 || px>innerWidth-42)transform.x=24-p.x*z;
  if(py<14 || py>view.clientHeight-22)transform.y=view.clientHeight*.56-p.y*z;
  apply();
}
function showAll(){
  saveView();
  if(!isMap()){lastNode=selected;selected=thread}
  projectFolds.delete(projectKey(catalog.find(t=>t.id===thread)));
  currentCheck++;serial++;clearTimeout(keyboardTimer);linkFrom=null;clearMenu();$('toast').hidden=true;
  graph=overview(catalog);
  document.title='All conversations · History Graph';
  remember();draw();fit(true);
}
async function expand(id,node){
  if(loadingMap || !id)return;
  loadingMap=true;
  try{
    const target=node || (isMap() && id===thread ? lastNode : null);
    await load(id);
    if(target && graph?.memberships?.[target]?.includes(id)){selected=target;markSelection();reveal(target)}
    }finally{loadingMap=false}
}
async function select(n){
  if(n.project){
    if(projectFolds.has(n.id))projectFolds.delete(n.id);else projectFolds.add(n.id);
    const y=tree.positions.get(n.id).y;
    draw();transform.y+=(y-tree.positions.get(n.id).y)*transform.z;apply();return;
  }
  if(n.session){clearMenu();await expand(n.id);return}
  clearMenu();
  if(linkFrom && n.pending){toast("Select an existing turn");return}
  if(linkFrom){
    const from=linkFrom;linkFrom=null;$('toast').hidden=true;
    if(from===n.id)return;
    await api('reference',{threadId:thread,from,to:n.id});await refresh();return;
  }
  const id=source(n);
  clearTimeout(keyboardTimer);
  serial++;
  selected=n.id;thread=id;markSelection();remember();
  document.title='History Graph · '+(current()?.name || '');
  currentCheck++;
  $('toast').hidden=true;
  const historical=!n.pending && selected!==graph.threadTips[id];
  if(historical){
    check(n).catch(fail);
    if(n.user)toast('Press ⌘F in the chat to find this prompt','Copy excerpt',()=>copyPhrase(n),5200);
  }
  const confirmed=await native(id,n.id);
  if(n.pending&&!demo&&!confirmed)toast('Continue in the Codex branch','Open branch',()=>native(id,n.id),6500);
}
function remember(){
  const url=new URL(location.href);
  if(thread)url.searchParams.set('thread',thread);else url.searchParams.delete('thread');
  url.searchParams.delete('node');
  if(isMap())url.searchParams.set('scope','all');else url.searchParams.delete('scope');
  history.replaceState(null,'',url.pathname+url.search);
}
async function load(id,retain=false,incremental=false){
  const run=++serial;
  const next=await api('graph?threadId='+encodeURIComponent(id)+(incremental?'&incremental=1':''));
  if(run!==serial || (retain && id!==thread))return false;
  if(retain && JSON.stringify(next)===JSON.stringify(graph)){loadedStamp=stamp(id);return true}
  const same=!!next.rootId && graph?.rootId===next.rootId;
  const follow=retain && selected===tip() && tip()!==(next.pending?.[id]||next.threadTips[id]);
  const anchor=same && tree.positions.get(selected);
  saveView();
  const saved=treeViews.get(next.rootId);
  if(!same){
    collapsed.clear();checks.clear();
    if(saved){
      transform={...saved.transform};
      for(const node of saved.folds)collapsed.add(node);
    }
  }
  if(!retain){linkFrom=null;clearMenu();currentCheck++}
  graph=next;thread=id;loadedStamp=stamp(id);remember();
  document.title='History Graph · '+(current()?.name || '');
  if(!retain||follow||!nodeById(selected))selected=tip()||graph.nodes.at(-1)?.id;
  if(!retain && collapsed.size){
    const parents=new Map(graph.edges.filter(e=>e.type!=='reference').map(e=>[e.to,e.from]));
    for(let p=parents.get(selected);p;p=parents.get(p))collapsed.delete(p);
  }
  draw();
  const pos=tree.positions.get(selected);
  if(!saved)fit(true);
  else if(retain && anchor && pos && !follow){
    transform.x+=(anchor.x-pos.x)*transform.z;
    transform.y+=(anchor.y-pos.y)*transform.z;
    apply();
  }else if(!retain||follow)reveal(selected);
  if(!retain&&graph.warnings.length)toast(graph.warnings[0]);
  return true;
}
async function refresh(){
  if(isMap()){await syncIndex(true);showAll()}
  else if(thread)await load(thread,true);
}
function showMenu(x,y,entries){
  hideHint();menu.replaceChildren();
  for(const entry of entries){
    if(!entry){menu.append(make('hr'));continue}
    const [name,fn,shortcut,disabled]=entry;
    const b=button(name,()=>{clearMenu();return fn()});
    b.setAttribute('role','menuitem');b.disabled=Boolean(disabled);
    if(shortcut)b.append(make('kbd',shortcut));menu.append(b);
  }
  position(menu,x,y);
}
function rename(title,value,save){
  const input=make('input');input.maxLength=100;input.value=value;input.placeholder='Leave blank to restore the default title';
  if(title==='Conversation name')input.placeholder='Enter a conversation name';
  const submit=button('Save',async()=>{await save(input.value.trim());dialog.close();await refresh()},'action primary');
  input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)submit.click()};
  modal(title,input,submit);input.select();
}
async function fork(n,requestId=crypto.randomUUID()){
  if(busy)return;
  const parent=source(n);busy=true;
  toast('Creating branch…');
  try{
    let result;
    try{result=await api('fork',{threadId:parent,turnId:n.turnId,requestId})}
    catch(error){toast(error.message,'Retry',()=>fork(n,requestId),9000);return}
    const id=result.threadId;
    await syncIndex(true).catch(()=>{});
    if(!result.verified){
      modal('Branch created',make('p',result.warning),
        button('Verify again',async()=>{
          const check=await api('verify',{threadId:id}).catch(error=>{
            content.querySelector('p').textContent=error.message;return null;
          });
          if(!check)return;
          dialog.close();await load(id);const confirmed=await native(id);
          if(!confirmed&&!demo)toast(check.warning||'Branch verified. Check that Codex switched chats.','Open branch',()=>native(id),9000);
        },'action'),button('Open branch',()=>{dialog.close();return native(id)},'action'));
      return;
    }
    const confirmed=await native(id);
    try{await load(id)}catch{
      toast('Branch created. Graph update pending.','Open branch',()=>native(id),10000);return;
    }
    if(demo)toast('Demo branch created');
    else if(!confirmed)toast(result.warning||'Branch created. Check that Codex switched chats.','Open branch',()=>native(id),9000);
    else toast(result.warning||'Opened new branch');
  }finally{busy=false}
}
async function repairProjects(){
  const plan=await api('repairs');
  if(!plan.items.length){toast(plan.skipped?'Some conversations could not be checked. Try again later.':'No branches need repair');return}
  const list=make('div'),chosen=new Set();
  for(const item of plan.items){
    const row=make('label',undefined,'repair'),box=make('input'),text=make('span',item.name+' → '+(item.projectName||item.projectId));
    box.type='checkbox';
    box.onchange=()=>{
      if(box.checked)chosen.add(item.id);else chosen.delete(item.id);
      submit.disabled=!chosen.size;
      submit.textContent=chosen.size?'Confirm repair ('+chosen.size+')':'Select branches';
    };
    text.append(make('small','From '+item.parentName+(item.inferred?' · Unique root match':' · Use parent project')));
    row.append(box,text);list.append(row);
  }
  const submit=button('Select branches',async()=>{
    submit.disabled=true;
    try{
      const result=await api('repair',{token:plan.token,ids:[...chosen]});
      dialog.close();await syncIndex(true);await refresh();
      toast('Repaired '+result.updated+', skipped '+result.skipped);
    }catch(error){dialog.close();fail(error)}
  },'action primary');
  submit.disabled=true;
  modal('Repair branch projects',make('p','Only selected Codex conversations will change.'),list,submit);
}
function archive(t){
  const archived=!t.archived;
  modal(archived?'Archive this conversation?':'Restore this conversation?',make('p',t.name),
    button(archived?'Archive':'Restore',async()=>{
      await api('archive',{threadId:t.id,archived});dialog.close();
      if(isMap()){if(t.id===thread)thread=null;await refresh();return}
      await syncIndex(true);
      if(archived&&t.id===thread){
        const res=await api('threads');
        if(res.threads.length)await load(res.threads[0].id);
        else {thread=null;graph=null;$('nodes').replaceChildren();$('wires').replaceChildren();empty('No active conversations')}
      }else await refresh();
    },'action primary'));
}
function nodeMenu(n,x,y){
  if(isMap()){
    const t=n.session;
    const actions=n.project?[[projectFolds.has(n.id)?'Expand project':'Collapse project',()=>select(n)]]:[
      ['Expand conversation',()=>expand(n.id)],['Open in Codex',()=>native(n.id)],null,
      ['Rename conversation',()=>rename('Conversation name',t.name,name=>api('rename',{threadId:t.id,name}))],
      ['Archive conversation',()=>archive(t)]];
    showMenu(x,y,[...actions,null,...windowActions()]);return;
  }
  const id=source(n),t=graph.threads.find(t=>t.id===id);
  if(n.pending){
    showMenu(x,y,[['Open branch',()=>select(n)],
      ['Rename conversation',()=>rename('Conversation name',t.name,name=>api('rename',{threadId:id,name}))],
      [t.archived?'Restore conversation':'Archive conversation',()=>archive(t)],null,['All conversations',showAll,'G']]);
    return;
  }
  const entries=[
    ['Fork here',()=>fork(n),'',busy||n.status!=='completed'||t.archived],
    ['Copy search excerpt',()=>copyPhrase(n),'⌘F',!n.user],
    ['View file changes',()=>check(n,true)],null,
    [n.favorite?'Remove favorite':'Favorite turn',async()=>{await api('favorite',{id:n.id,enabled:!n.favorite});await refresh()}],
    [pins.has(n.id)?'Unpin':'Pin to top',()=>pins.change({op:pins.has(n.id)?'remove':'add',id:n.id}),'',!catalog.some(item=>item.id===n.threadId)],
    ['Rename turn',()=>editTitle(n)],
  ];
  if(graph.memberships[n.id]?.length>1 && id!==n.threadId)
    entries.push(['Open original conversation',async()=>{await load(n.threadId);await native(n.threadId)}]);
  if(tree.children.get(n.id)?.length)entries.push([collapsed.has(n.id)?'Expand descendants':'Collapse descendants',()=>{
    const anchor=tree.positions.get(n.id);
    if(collapsed.has(n.id))collapsed.delete(n.id);else collapsed.add(n.id);
    draw();if(!tree.positions.has(selected)){selected=n.id;markSelection()}
    const next=tree.positions.get(n.id);
    transform.y+=(anchor.y-next.y)*transform.z;apply();
  }]);
  entries.push(['Link to another turn',()=>{linkFrom=n.id;toast('Select a target turn or press Esc to cancel','Cancel',()=>{linkFrom=null},0)}]);
  for(const edge of graph.edges.filter(e=>e.type==='reference'&&[e.from,e.to].includes(n.id))){
    const other=nodeById(edge.from===n.id?edge.to:edge.from);
    entries.push(['Remove link · '+titleFor(other).slice(0,10),async()=>{await api('reference',{...edge,threadId:thread,remove:true});await refresh()}]);
  }
  entries.push(null,['Rename conversation',()=>rename('Conversation name',t.name,name=>api('rename',{threadId:id,name}))],
    [t.archived?'Restore conversation':'Archive conversation',()=>archive(t)],['Switch conversation',()=>picker()]);
  entries.push(['All conversations',showAll,'G']);
  showMenu(x,y,entries);
}
async function picker(archived=false){
  const field=make('input');field.type='search';field.placeholder='Search projects, conversations, or turns';
  const bar=make('div',undefined,'bar'),list=make('div');
  bar.append(button('Recent',()=>picker(false),'action'+(!archived?' active':'')),button('Archived',()=>picker(true),'action'+(archived?' active':'')));
  modal('Switch conversation',bar,field,list);field.focus();
  let cursor=null,threads=[];
  function render(){
    list.replaceChildren();
    const loaded=!archived && graph && !isMap()?graph.nodes:[];
    for(const {session:t,node,project} of searchCatalog(threads,field.value,loaded)){
      const b=button('',async()=>{
        dialog.close();
        if(!node){
          await load(t.id);
          if(!archived)await native(t.id);
          return;
        }
        if(!loaded.includes(node))await load(t.id);
        const target=nodeById(node.id);
        if(!target || !graph.memberships?.[node.id]?.includes(t.id)){
          toast('Turn missing. Refresh the graph.');return;
        }
        linkFrom=null;
        if(!tree.positions.has(node.id)){
          for(let p=tree.parents.get(node.id);p;p=tree.parents.get(p))collapsed.delete(p);
          draw();
        }
        selected=node.id;markSelection();reveal(selected);
        if(!archived)await select(target);
      },'row'+(!node&&thread===t.id?' chosen':''));
      const label=node?(node.favorite?'☆ ':'')+titleFor(node):t.name;
      const detail=node?t.name:project;
      b.append(make('span',label),make('small',detail));b.title=label+' · '+detail;list.append(b);
    }
    if(cursor)list.append(button('Load more',page,'action'));
    if(!list.childElementCount)list.append(make('p','No conversations found','muted'));
  }
  async function page(){
    const params=new URLSearchParams({archived});if(cursor)params.set('cursor',cursor);
    const res=await api('threads?'+params);threads.push(...res.threads);cursor=res.nextCursor;render();
  }
  field.oninput=render;
  if(archived)return page();
  const {changed}=await syncIndex(true);
  if(changed && isMap()){graph=overview(catalog);draw()}
  threads=catalog;render();
}

const pointers=new Map();
let moved=false,origin=null,resizeTimer,keyboardTimer;
const midpoint=([a,b])=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2,d:Math.hypot(b.x-a.x,b.y-a.y)});
view.addEventListener('pointerdown',e=>{
  if(e.button!==0)return;
  clearMenu();
  if(!pointers.size){moved=false;origin={x:e.clientX,y:e.clientY}}
  pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
  if(pointers.size>1)moved=true;
});
window.addEventListener('pointermove',e=>{
  const prev=pointers.get(e.pointerId);if(!prev)return;
  const x=e.clientX,y=e.clientY;
  if(!moved && Math.hypot(x-origin.x,y-origin.y)<4)return;
  moved=true;hideHint();view.classList.add('dragging');
  const old=[...pointers.values()];pointers.set(e.pointerId,{x,y});
  if(old.length===2){
    const a=midpoint(old),b=midpoint([...pointers.values()]);
    zoomTo(transform.z*b.d/Math.max(1,a.d),a.x,a.y);
    transform.x+=b.x-a.x;transform.y+=b.y-a.y;
  } else if(old.length===1) {transform.x+=x-prev.x;transform.y+=y-prev.y}
  apply();
});
for(const type of ['pointerup','pointercancel'])window.addEventListener(type,e=>{
  pointers.delete(e.pointerId);if(!pointers.size)view.classList.remove('dragging');
});
window.addEventListener('blur',()=>{pointers.clear();view.classList.remove('dragging');hideHint()});
view.addEventListener('wheel',e=>{
  e.preventDefault();clearMenu();
  const unit=e.deltaMode===1 ? 16 : e.deltaMode===2 ? view.clientHeight : 1;
  const dy=e.deltaY*unit;
  if(e.ctrlKey){
    zoomTo(transform.z*Math.exp(-dy*.009),e.clientX,e.clientY);
  }else{
    if(!tree?.positions.size)return;
    const right=view.clientWidth-32-tree.width*transform.z;
    const bottom=view.clientHeight-32-tree.height*transform.z;
    transform.x=Math.max(Math.min(32,right),Math.min(Math.max(32,right),transform.x-e.deltaX*unit));
    transform.y=Math.max(Math.min(32,bottom),Math.min(Math.max(32,bottom),transform.y-dy));
    hideHint();
    apply();
  }
},{passive:false});
view.ondblclick=e=>{if(!e.target.closest('button'))fit()};
$('zoom-controls').addEventListener('pointerdown',e=>e.stopPropagation());
$('zoom-out').onclick=()=>zoomTo(transform.z/1.2);
$('zoom-fit').onclick=()=>fit();
$('zoom-in').onclick=()=>zoomTo(transform.z*1.2);
function windowActions(){
  if(demo)return [];
  if(!panel)return [['Open floating window',async()=>{
    await api('float',{threadId:thread,node:isMap()?lastNode:selected,scope:isMap()?'all':'thread'});
  }]];
  const options=window.panelOptions || {};
  const toggle=(id,title)=>[(options[id]?'✓  ':'')+title,()=>panel.postMessage(id)];
  return [toggle('pin','Always on top'),toggle('snap','Snap to nearby windows'),toggle('focus','Show only when Codex is active'),
    ['Zoom window',()=>panel.postMessage('zoomWindow')],
    ['Follow Codex conversations',()=>panel.postMessage('follow')],
    ['Hide floating window',()=>panel.postMessage('hide'),options.shortcut?'⌥⌘G':''],['Quit floating window',()=>panel.postMessage('quit')]];
}
view.oncontextmenu=e=>{
  e.preventDefault();
  showMenu(e.clientX,e.clientY,[
    [isMap()?'Back to conversation':'All conversations',()=>isMap()?expand(thread||catalog[0]?.id):showAll(),'G'],
    ['Switch conversation',()=>picker(),'⌘K'],['Refresh graph',async()=>{if(!isMap())await syncIndex(true);await refresh()}],
    ...(pins.count?[[pins.hidden?'Show pins':'Hide pins',togglePins,'P']]:[]),
    ['Repair branch projects',repairProjects],null,['Fit graph',()=>fit(),'0'],['Zoom in',()=>zoomTo(transform.z*1.2),'+'],['Zoom out',()=>zoomTo(transform.z/1.2),'−'],
    ['Expand all',()=>{(isMap()?projectFolds:collapsed).clear();draw();fit(true)}],null,...windowActions(),
  ]);
};
document.addEventListener('pointerdown',e=>{if(!menu.contains(e.target))clearMenu()},true);
document.addEventListener('keydown',e=>{
  if(dialog.open)return;
  if(e.key==='Escape'){pins.cancel();clearMenu();linkFrom=null;$('toast').hidden=true;return}
  if(!menu.hidden && ['ArrowDown','ArrowUp'].includes(e.key)){
    e.preventDefault();const choices=[...menu.querySelectorAll('button:not(:disabled)')];
    const i=choices.indexOf(document.activeElement);choices[(i+(e.key==='ArrowDown'?1:-1)+choices.length)%choices.length]?.focus();return;
  }
  if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){e.preventDefault();picker().catch(fail);return}
  if((e.metaKey||e.ctrlKey) && !e.altKey && ['+','=','-','0'].includes(e.key)){
    e.preventDefault();
    if(e.key==='0')fit();
    else zoomTo(e.key==='-' ? transform.z/1.2 : transform.z*1.2);
    return;
  }
  if(e.metaKey||e.ctrlKey||e.altKey)return;
  if(e.key.toLowerCase()==='p'&&!e.isComposing){
    e.preventDefault();if(!e.repeat&&!pins.dragging)togglePins();return;
  }
  if(e.key.toLowerCase()==='g'){clearMenu();if(isMap())expand(thread||catalog[0]?.id).catch(fail);else showAll();return}
  if(e.key==='0')fit();
  if(e.key==='+'||e.key==='=')zoomTo(transform.z*1.2);
  if(e.key==='-')zoomTo(transform.z/1.2);
  if(tree && ['ArrowDown','ArrowUp'].includes(e.key)){
    e.preventDefault();const ids=[...tree.positions.keys()];
    selected=ids[Math.min(ids.length-1,Math.max(0,ids.indexOf(selected)+(e.key==='ArrowDown'?1:-1)))];
    markSelection();
    const node=nodeById(selected);
    clearTimeout(keyboardTimer);
    if(!isMap() && node && !node.pending && node.id!==graph.threadTips[source(node)])keyboardTimer=setTimeout(()=>{
      if(selected===node.id && graph && elements.has(node.id))check(node).catch(fail);
    },250);
    elements.get(selected)?.focus({preventScroll:true});
    const p=tree.positions.get(selected);if(!p)return;
    const y=transform.y+p.y*transform.z;
    if(y<16||y>view.clientHeight-44){transform.y=view.clientHeight/2-p.y*transform.z;apply()}
  }
});
$('close').onclick=()=>dialog.close();
dialog.onclick=e=>{if(e.target===dialog && !dialog.matches(':hover'))dialog.close()};
// Safari on macOS sends gesture events for trackpad pinch.
let gestureZoom=1;
view.addEventListener('gesturestart',e=>{e.preventDefault();gestureZoom=transform.z;clearMenu()});
view.addEventListener('gesturechange',e=>{e.preventDefault();zoomTo(gestureZoom*e.scale,e.clientX,e.clientY)});
let viewportWidth=view.clientWidth,viewportHeight=view.clientHeight;
window.addEventListener('resize',()=>{
  clearTimeout(resizeTimer);
  resizeTimer=setTimeout(()=>{
    const oldPosition=tree?.positions.get(selected);
    const width=view.clientWidth,height=view.clientHeight;
    draw();
    const newPosition=tree?.positions.get(selected);
    if(oldPosition && newPosition){
      transform.x+=(width-viewportWidth)/2+(oldPosition.x-newPosition.x)*transform.z;
      transform.y+=(height-viewportHeight)/2+(oldPosition.y-newPosition.y)*transform.z;
      apply();
    }
    viewportWidth=width;viewportHeight=height;
  },100);
});

let desktopSelection, checkedSelection, followPending=false;
if (panel) window.followCodexConversation = (id, title) => {
  desktopSelection = {id,title};
  followPending=true;
  poll();
  return true;
};
let polling=false,started=false;
async function syncIndex(force=false){
  const version=pinVersion;
  const result=await api('catalog'+(force?'?force=1':''));
  const changed=JSON.stringify(catalog)!==JSON.stringify(result.threads);
  catalog=result.threads;demo=result.demo;
  if(version===pinVersion)renderPins(result.pins);
  return {changed,focus:result.focus};
}
async function poll(){
  if(polling||busy||pins.dragging||loadingMap||!started||!menu.hidden||dialog.open||
     (document.hidden && !followPending)||pointers.size||!token)return;
  polling=true;
  const selectionAtStart=desktopSelection;
  followPending=false;
  try{
    const {changed,focus}=await syncIndex();
    if(desktopSelection && checkedSelection !== desktopSelection){
      const selection = desktopSelection;
      const matches = catalog.filter(t => selection.id ? t.id === selection.id : t.name === selection.title);
      if(matches.length === 1){
        if(isMap() || matches[0].id !== thread){
          const loaded=await load(matches[0].id,false,true);
          if(!loaded){followPending=true;return}
        }
        checkedSelection = selection;
        observed = focus?.sequence || 0;
        return;
      }
      followPending=true;
    }
    if(focus && observed!==focus.sequence){
      observed=focus.sequence;
      if((panel || focus.reason==='fork') &&
         (isMap() ? focus.reason==='fork' : thread!==focus.threadId || (focus.node && selected!==focus.node))){
        await expand(focus.threadId,focus.node);return;
      }
    }
    if(isMap()){
      if(changed){graph=overview(catalog);draw()}
    }else if(thread && (stamp(thread)!==loadedStamp || catalog.some(t=>t.status?.type==='active' && graph?.threadTips?.[t.id])))await load(thread,true,true);
    else if(!graph && catalog.length)showAll();
  }catch(error){
    if(desktopSelection && checkedSelection !== desktopSelection)followPending=true;
    if(!graph)empty(error.message);
  } finally{
    polling=false;
    if(followPending && desktopSelection !== selectionAtStart)queueMicrotask(poll);
  }
}
async function boot(){
  if(!token){empty('Open the graph through the History Graph plugin.');return}
  panel?.postMessage('ready');
  const {focus}=await syncIndex();
  observed=focus?.sequence || 0;
  thread=request.get('thread') || focus?.threadId || catalog[0]?.id;
  if(request.get('scope')==='all' || !thread)showAll();
  else try{await expand(thread,request.get('node'))}catch(e){showAll();fail(e)}
}
boot().catch(error=>empty(error.message)).finally(()=>{started=true;if(followPending)poll()});
setInterval(poll,panel?5000:12000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)poll()});
window.addEventListener('focus',poll);
