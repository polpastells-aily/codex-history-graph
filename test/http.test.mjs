import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp, openThread } from '../plugins/codex-history-graph/server.mjs';

test('HTTP flow: local authorization, real DAG endpoints, rename, archive, fork without sending a message', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'graph-http-')); const app = await createApp({ demo: true, port: 0, dataDir: dir });
  t.after(async () => { await app.close(); await rm(dir, { recursive: true, force: true }); });
  const base = app.url.split('/#')[0]; const headers = { 'X-Graph-Token': app.token, 'Content-Type': 'application/json' };
  const request = async (path, data) => { const res = await fetch(base + '/api/' + path, { headers, method: data === undefined ? 'GET' : 'POST', body: data === undefined ? undefined : JSON.stringify(data) }); return { status: res.status, value: await res.json() }; };
  assert.equal((await fetch(base + '/api/threads')).status, 401);
  assert.equal((await fetch(base + '/api/threads', { headers: { ...headers, Origin: 'https://untrusted.example' } })).status, 403);
  await assert.rejects(openThread('invalid/?q=x'),/Invalid/);
  assert.equal((await request('open',{threadId:'unloaded'})).status,400);
  assert.equal((await request('float',{})).status,400);
  const index = await request('catalog');
  assert.equal(index.value.threads.length,2);assert.equal(index.value.focus,null);
  const list = await request('threads'); assert.equal(list.value.threads.length, 2);
  assert.equal((await request('open',{threadId:'demo-main'})).value.demo,true);
  assert.equal((await request('catalog')).value.focus.threadId,'demo-main');
  assert.equal((await request('label',{id:'demo-main:turn-1',label:'导航入口'})).status,200);
  const titles=async path=>(await request(path)).value.threads.flatMap(t=>t.customNodes||[]);
  assert.deepEqual(await titles('catalog'),[{id:'demo-main:turn-1',label:'导航入口'}]);
  await request('label',{id:'demo-main:turn-1',label:''});
  assert.deepEqual(await titles('catalog'),[]);
  await request('label',{id:'demo-main:turn-1',label:'导航入口'});
  await request('label',{id:'demo-branch:turn-5',label:'流程图'});
  await request('archive',{threadId:'demo-branch',archived:true});
  assert.deepEqual(await titles('threads?archived=true'),[{id:'demo-branch:turn-5',label:'流程图'}]);
  assert.deepEqual(await titles('catalog'),[{id:'demo-main:turn-1',label:'导航入口'}]);
  await request('archive',{threadId:'demo-branch',archived:false});
  const graph = await request('graph?threadId=demo-main'); assert.equal(graph.value.nodes.length, 5); assert.equal(graph.value.nodes[0].label,"导航入口");
  assert.equal((await request('reference', { threadId: 'demo-main', from: 'demo-main:turn-4', to: 'demo-main:turn-1' })).status, 400);
  const params = { threadId: 'demo-main', turnId: 'turn-2', requestId: 'http-fork' };
  assert.equal((await request('fork', {...params,prompt:'should never send'})).status,400);
  assert.equal((await request('send',{threadId:'demo-main',prompt:'test'})).status,404);
  const fork = await request('fork',params); assert.equal(fork.status,200);
  assert.equal(fork.value.verified,true);
  const childId = fork.value.threadId;
  assert.equal((await request('catalog')).value.threads.length,3);
  assert.equal((await request('rename', { threadId: childId, name: '测试分支' })).status, 200);
  const childGraph = await request('graph?threadId=' + childId); assert.equal(childGraph.value.threadTips[childId], 'demo-main:turn-2');
  assert.equal((await request('archive', { threadId: childId, archived: true })).status, 200);
  assert.equal((await request('catalog')).value.threads.some(t=>t.id===childId),false);
  assert.equal((await request('threads?archived=true')).value.threads[0].name, '测试分支');
  assert.equal((await request('archive', { threadId: childId, archived: false })).status, 200);
  assert.ok((await request('catalog')).value.threads.some(t=>t.id===childId));
});

test('HTTP repair requires a preview token and selected IDs, navigation can be unconfirmed',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'graph-tree-http-'));
  const app=await createApp({demo:true,port:0,dataDir:dir});
  t.after(async()=>{await app.close();await rm(dir,{recursive:true,force:true})});
  app.rpc.threads[0].projectId='sample';
  const request=async(path,payload)=>{
    const response=await fetch(new URL('/api/'+path,app.url),{
      headers:{'X-Graph-Token':app.token},method:payload?'POST':'GET',body:JSON.stringify(payload)
    });
    return response.json();
  };
  const {items,token}=await request('repairs');
  assert.equal(items.length,1);
  assert.equal((await request('open',{threadId:'demo-branch'})).confirmed,false);
  assert.ok((await request('repair',{token})).error);
  assert.equal((await request('repair',{token,ids:['demo-branch']})).updated,1);
  assert.equal((await request('repairs')).items.length,0);
});
