import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Pinboard} from '../plugins/codex-history-graph/lib/pins.mjs';
import {GraphService} from '../plugins/codex-history-graph/lib/service.mjs';
import {Store} from '../plugins/codex-history-graph/lib/store.mjs';
import {DemoRPC} from '../plugins/codex-history-graph/lib/demo.mjs';
import {createApp} from '../plugins/codex-history-graph/server.mjs';

const a='demo-main:turn-1',b='demo-main:turn-2',c='demo-branch:turn-5';
function fixture(t){
  const rpc=new DemoRPC(),store=new Store(':memory:');
  t.after(()=>store.close());
  const service=new GraphService(rpc,store,{demo:true}),board=new Pinboard(service);
  const update=input=>board.update(input,rpc.threads);
  return {board,rpc,store,service,update,add:id=>update({op:'add',id}),snapshot:()=>board.snapshot(rpc.threads)};
}

test('pins and favorites are independent, ordered and idempotent, only IDs are stored',async t=>{
  const {service,store,update,add,snapshot}=fixture(t);
  service.favorite(a,true);
  assert.deepEqual((await snapshot()).items,[]);
  await Promise.all([add(a),add(b),add(c)]);
  await add(a);
  assert.deepEqual(store.get('pins'),[a,b,c]);
  await update({op:'move',id:a,target:c});
  assert.deepEqual(store.get('pins'),[b,c,a]);
  await update({op:'move',id:c,target:b});
  assert.deepEqual(store.get('pins'),[c,b,a]);
  assert.deepEqual(store.get('favorites'),{[a]:true});
  await update({op:'remove',id:a});
  assert.deepEqual(store.get('favorites'),{[a]:true});
  service.favorite(c,true);service.favorite(c,false);
  assert.deepEqual((await snapshot()).items.map(n=>n.id),[c,b]);
  service.label(c,'我的标题');
  assert.equal((await snapshot()).items[0].label,'我的标题');
  service.label(c,'');
  assert.equal((await snapshot()).items[0].label,'');
});

test('hidden or out-of-scope pins never fetch summaries, visible pins batch by thread and cache',async t=>{
  const {store,service,board,rpc,snapshot,update}=fixture(t);
  store.set('pins',[a,b,c,'elsewhere:1']);
  const calls=[],turns=service.turns.bind(service);
  service.turns=(id,...args)=>{calls.push(id);return turns(id,...args)};
  await update({op:'hide',hidden:true});
  assert.deepEqual((await snapshot()).items,[{id:a},{id:b},{id:c}]);
  assert.equal(calls.length,0);
  await update({op:'hide',hidden:false});
  const scope=[rpc.threads[0]];
  assert.deepEqual((await board.snapshot(scope)).items.map(n=>n.id),[a,b]);
  assert.deepEqual(calls,['demo-main']);
  await snapshot();await snapshot();
  assert.deepEqual(calls,['demo-main','demo-branch']);
  rpc.threads[0].updatedAt++;
  await snapshot();
  assert.deepEqual(calls,['demo-main','demo-branch','demo-main']);
  await assert.rejects(update({op:'move',id:b,target:'elsewhere:1'}));
  assert.deepEqual(store.get('pins'),[a,b,c,'elsewhere:1']);
});

test('reject unknown turns and placeholders, degrade gracefully on missing data',async t=>{
  const {store,add,rpc,snapshot,update}=fixture(t);
  await assert.rejects(add('pending:demo-branch'));
  await assert.rejects(add('demo-main:missing'));
  await assert.rejects(add('other:turn-1'));
  await assert.rejects(update({op:'hide',hidden:'false'}));
  store.set('pins',[a,c]);
  rpc.histories.delete('demo-main');
  const {items}=await snapshot();
  assert.ok(items[0].unavailable);
  assert.match(items[1].user,/interface/);
  await update({op:'remove',id:a});
  assert.deepEqual(store.get('pins'),[c]);
});

test('HTTP pin, rename, archive, restore, hide and restart preserve order and account visibility',async t=>{
  const dataDir=await mkdtemp(join(tmpdir(),'graph-pins-'));
  const open=()=>createApp({demo:true,port:0,dataDir});
  let app=await open();
  t.after(async()=>{await app.close();await rm(dataDir,{recursive:true,force:true})});
  async function call(path,data){
    const res=await fetch(new URL('/api/'+path,app.url),{method:data?'POST':'GET',headers:{'X-Graph-Token':app.token},body:JSON.stringify(data)});
    assert.equal(res.status,200);return res.json();
  }
  assert.equal((await fetch(new URL('/pins.js',app.url))).status,200);
  assert.deepEqual((await call('catalog')).pins.items,[]);
  await call('pin',{op:'add',id:a});await call('pin',{op:'add',id:c});
  await call('pin',{op:'move',id:c,target:a});
  await call('label',{id:c,label:'简洁设计'});
  await call('archive',{threadId:'demo-branch',archived:true});
  assert.deepEqual((await call('catalog')).pins.items.map(n=>n.id),[a]);
  await call('archive',{threadId:'demo-branch',archived:false});
  await call('pin',{op:'hide',hidden:true});
  await app.close();app=await open();
  assert.equal((await call('catalog')).pins.hidden,true);
  const state=await call('pin',{op:'hide',hidden:false});
  assert.deepEqual(state.items.map(n=>n.id),[c,a]);
  assert.equal(state.items[0].label,'简洁设计');
  assert.equal(state.items[0].index,3);
  assert.ok(state.items[0].preview);
});
