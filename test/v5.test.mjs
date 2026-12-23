import test from 'node:test';
import assert from 'node:assert/strict';
import {GraphService} from '../plugins/codex-history-graph/lib/service.mjs';
import {Store} from '../plugins/codex-history-graph/lib/store.mjs';
import {DemoRPC} from '../plugins/codex-history-graph/lib/demo.mjs';
import {previewRepairs,applyRepairs} from '../plugins/codex-history-graph/lib/tree.mjs';
import {layout,titleFor} from '../plugins/codex-history-graph/public/layout.js';

function fixture(t){
  const rpc=new DemoRPC(),store=new Store(':memory:');
  t.after(()=>store.close());
  const service=new GraphService(rpc,store,{demo:true});
  const fork=(requestId='one',threadId='demo-main',turnId='turn-2')=>service.fork({threadId,turnId,requestId});
  return {rpc,store,service,fork};
}
test('a fork remains selectable before a follow-up and grows without duplicating the inherited path',async t=>{
  const {rpc,service,fork}=fixture(t);
  await service.list();
  const child=await fork();
  assert.ok(child.verified);
  const graph=await service.graph(child.threadId);
  assert.equal(graph.rootId,'demo-main');
  const pending=graph.nodes.filter(n=>n.pending);
  assert.equal(pending.length,1);
  assert.match(titleFor(pending[0]),/Awaiting follow-up/);
  assert.deepEqual(graph.memberships[pending[0].id],[child.threadId]);
  assert.ok(graph.edges.some(e=>e.to===pending[0].id && e.from==='demo-main:turn-2'));
  assert.ok(layout(graph,new Set(),470).branchStarts.has(pending[0].id));
  const first=rpc.histories.get(child.threadId);
  first.push({id:'next',status:'completed',items:[]});
  rpc.threads.find(t=>t.id===child.threadId).updatedAt++;
  const next=await service.graph('demo-branch',undefined,true);
  assert.equal(next.nodes.filter(n=>n.pending).length,0);
  assert.equal(next.nodes.length,6);
  assert.equal(next.memberships['demo-main:turn-1'].length,3);
  assert.equal(next.threadTips[child.threadId],child.threadId+':next');
  assert.equal(next.threadTips['demo-branch'],'demo-branch:turn-5');
  assert.equal(next.threadTips['demo-main'],'demo-main:turn-4');
});
test('list omissions, deep forks, 26 siblings, stable ordering and incremental reads',async t=>{
  const {rpc,service,fork,store}=fixture(t);
  const deep=await fork('deep','demo-branch','turn-5');
  for(let i=0;i<26;i++)await fork('sibling'+i);
  for(const {key} of store.list('branch:'))store.delete(key);
  service.parents.clear();
  const rows=rpc.threads.map(t=>({...t,forkedFromId:null}));
  const first=await service.graph('demo-main',rows);
  assert.equal(first.threads.length,29);
  assert.equal(first.nodes.length,32);
  assert.ok(first.edges.some(e=>e.from==='demo-branch:turn-5'&&e.to===first.pending[deep.threadId]));
  const reads=[], request=rpc.request.bind(rpc);
  rpc.request=async(method,p)=>{if(method==='thread/turns/list')reads.push(p.threadId);return request(method,p)};
  rows[0].updatedAt++;
  const second=await service.graph(deep.threadId,rows.reverse(),true);
  assert.deepEqual(reads,['demo-main']);
  assert.deepEqual(second.nodes,first.nodes);
  for(const width of [285,470,920]){
    const tree=layout(second,new Set(),width);
    assert.equal(tree.positions.size,32);
    assert.equal(new Set([...tree.positions.values()].map(p=>p.y)).size,32);
    assert.equal(layout(second,new Set(['demo-main:turn-2']),width).positions.size,2);
  }
});
test('retry verification on the same ID after transient history mismatch, no duplicate fork',async t=>{
  const {rpc,service,fork}=fixture(t);
  const request=rpc.request.bind(rpc);
  rpc.request=async(method,p)=>{
    if(method==='thread/turns/list' && p.threadId!=='demo-main')return {data:[]};
    return request(method,p);
  };
  const result=await fork();
  assert.equal(result.verified,false);
  assert.match(result.warning,/Inherited turns/);
  assert.equal((await fork()).threadId,result.threadId);
  assert.equal(rpc.threads.length,3);
  rpc.request=request;
  assert.ok((await service.retryCheck(result.threadId)).verified);
  assert.equal(service.branches().length,1);
  assert.equal((await fork()).verified,true);
});
test('confirmed repair rechecks assigned and archived children and rejects stale plans',async t=>{
  const {rpc,service}=fixture(t);
  rpc.threads[0].projectId='project';
  const preview=()=>previewRepairs(service,rpc.threads);
  const plan=await preview();
  assert.equal(plan.items.length,1);
  assert.equal(rpc.threads[1].projectId,undefined);
  await assert.rejects(applyRepairs(service,rpc.threads,'bogus'),/preview/i);
  rpc.threads[1].projectId='other';
  assert.equal((await applyRepairs(service,rpc.threads,plan.token,["demo-branch"])).updated,0);
  assert.equal(rpc.threads[1].projectId,'other');
  rpc.threads[1].projectId=null;
  const again=await preview();
  assert.equal((await applyRepairs(service,[rpc.threads[0]],again.token,["demo-branch"])).updated,0);
  const fresh=await preview();
  assert.equal((await applyRepairs(service,rpc.threads,fresh.token,["demo-branch"])).updated,1);
  await assert.rejects(applyRepairs(service,rpc.threads,fresh.token,["demo-branch"]),/preview/i);
  assert.equal((await preview()).items.length,0);
});
test('fork assigns the explicit project when the server omits it, never overwrites a different project',async t=>{
  const {rpc,fork}=fixture(t);
  rpc.threads[0].projectId='parent';
  const request=rpc.request.bind(rpc);
  let existing=null;
  rpc.request=async(method,p)=>{
    const result=await request(method,p);
    if(method==='thread/fork')result.thread.projectId=existing;
    return result;
  };
  assert.equal((await fork()).verified,true);
  assert.equal(rpc.threads.at(-1).projectId,'parent');
  existing='other';
  assert.match((await fork('two')).warning,/already belongs to another project/);
  assert.equal(rpc.threads.at(-1).projectId,'other');
});

test('only checked repair candidates are changed',async t=>{
  const {rpc,service,fork}=fixture(t);
  const child=await fork();
  rpc.threads[0].projectId='sample';
  const {token,items}=await previewRepairs(service,rpc.threads);
  assert.equal(items.length,2);
  await assert.rejects(applyRepairs(service,rpc.threads,token,[]),/Select branches/);
  await assert.rejects(applyRepairs(service,rpc.threads,token,['demo-main']),/Select branches/);
  assert.equal((await applyRepairs(service,rpc.threads,token,[child.threadId])).updated,1);
  assert.equal(rpc.threads[1].projectId,undefined);
  assert.equal((await service.read(child.threadId)).projectId,'sample');
});
