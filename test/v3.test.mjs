import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn, execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createInterface} from 'node:readline';
import {once} from 'node:events';
import {Catalog} from '../plugins/codex-history-graph/lib/catalog.mjs';
import {overview,overviewLayout,groupPath} from '../plugins/codex-history-graph/public/overview.js';

test('index scans all pages, deduplicates rows, merges concurrent reads and detects missing sessions',async()=>{
  const calls=[];
  let tail=[{id:'b'},{id:'c'}];
  const service={archived:new Set(),async list({cursor}={}){
    calls.push(cursor);
    return cursor?{threads:tail}:{threads:[{id:'a'},{id:'b'}],nextCursor:'page2'};
  }};
  const index=new Catalog(service);
  const [a,b]=await Promise.all([index.get(),index.get()]);
  assert.equal(a,b);assert.deepEqual(a.threads.map(t=>t.id),['a','b','c']);
  assert.deepEqual(calls,[undefined,'page2']);
  tail=[{id:'new'}];index.at=0;
  await index.get();assert.equal(calls.length,3);
  assert.deepEqual((await index.get(true)).threads.map(t=>t.id),['a','b','new']);
  assert.ok(service.archived.has('c'));
});
test('catalog detects repeated cursors',async()=>{
  const index=new Catalog({list:async()=>({threads:[],nextCursor:'same'})});
  await assert.rejects(index.get(),/pagination/);
});
test('27 sessions form 3 separate project groups with no false lineage or overlapping labels',()=>{
  const rows=Array.from({length:27},(_,i)=>({id:String(i),cwd:'/dir/'+(i%3),name:'会话 '+i}));
  const graph=overview(rows);
  assert.equal(graph.nodes.length,30);
  assert.ok(graph.edges.every(e=>e.type==='group'&&e.from.startsWith('dir:')));
  for(const w of [235,320,675,1280]){
    const tree=overviewLayout(graph,new Set(),w);
    assert.equal(tree.positions.size,30);
    const nodes=[...tree.positions.values()];
    for(const [i,a] of nodes.entries()){
      assert.ok(a.x+a.w<=w);
      for(const b of nodes.slice(i+1))assert.ok(Math.abs(a.y-b.y)>=34 || a.x+a.w<=b.x || b.x+b.w<=a.x);
    }
    for(const edge of graph.edges)assert.doesNotMatch(groupPath(tree.positions.get(edge.from),tree.positions.get(edge.to)),/undefined|NaN/);
    assert.equal(overviewLayout(graph,new Set(['dir:/dir/0']),w).positions.size,21);
  }
});
test('MCP startup exposes no docked graph tools or resources',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'graph-mcp-'));
  const env={...process.env,CODEX_GRAPH_DATA:dir,CODEX_BIN:'/usr/bin/false'};
  const cwd=new URL('../plugins/codex-history-graph/',import.meta.url);
  const child=spawn(process.execPath,['mcp.mjs'],{cwd,env,stdio:['pipe','pipe','inherit']});
  t.after(async()=>{
    child.kill();
    await promisify(execFile)(process.execPath,['launch.mjs','--stop'],{cwd,env}).catch(()=>{});
    await rm(dir,{recursive:true,force:true});
  });
  const lines=createInterface({input:child.stdout});
  let id=0;
  async function call(method,params={}){
    const reply=once(lines,'line',{signal:AbortSignal.timeout(4000)});
    child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:++id,method,params})+'\n');
    const {result}=JSON.parse((await reply)[0]);return result;
  }
  assert.equal((await call('initialize',{protocolVersion:'2025-11-25'})).serverInfo.version,'0.5.1');
  assert.deepEqual(await call('tools/list'), {tools:[]});
  assert.deepEqual(await call('resources/list'), {resources:[]});
});
