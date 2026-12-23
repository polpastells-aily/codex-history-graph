import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, mkdir, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assertDAG, buildGraph, publicTurn } from '../plugins/codex-history-graph/lib/graph.mjs';
import { fingerprint, compareFingerprints, checkConsistency } from '../plugins/codex-history-graph/lib/consistency.mjs';
import { GraphService } from '../plugins/codex-history-graph/lib/service.mjs';
import { Store } from '../plugins/codex-history-graph/lib/store.mjs';
import { DemoRPC } from '../plugins/codex-history-graph/lib/demo.mjs';

test('DAG permits converging references but rejects self edges, cycles and missing endpoints', () => {
  const nodes = ['a', 'b', 'c', 'd'].map(id => ({ id }));
  const edges = [{ from: 'a', to: 'b' }, { from: 'a', to: 'c' }, { from: 'b', to: 'd' }, { from: 'c', to: 'd' }];
  assert.equal(assertDAG(nodes, edges), true);
  assert.throws(() => assertDAG(nodes, [...edges, { from: 'd', to: 'a' }]), /cycle/);
  assert.throws(() => assertDAG(nodes, [{ from: 'a', to: 'a' }]), /cycle/);
  assert.throws(() => assertDAG(nodes, [{ from: 'a', to: 'z' }]), /missing/);
});

test('forks share only a contiguous prefix and retain branch membership', () => {
  const rpc = new DemoRPC(); const graph = buildGraph(rpc.threads, rpc.histories);
  assert.equal(graph.nodes.length, 5);
  assert.deepEqual(graph.memberships['demo-main:turn-2'], ['demo-main', 'demo-branch']);
  assert.ok(graph.edges.some(e => e.from === 'demo-main:turn-2' && e.to === 'demo-branch:turn-5' && e.type === 'branch'));
  assert.equal(graph.threadTips['demo-branch'], 'demo-branch:turn-5');
});

test('unknown historical branch point stays disconnected instead of inventing lineage', () => {
  const graph = buildGraph([{ id: 'a' }, { id: 'b', forkedFromId: 'a' }], new Map([['a', [{ id: '1', items: [] }]], ['b', [{ id: '2', items: [] }]]]));
  assert.equal(graph.edges.length, 0); assert.equal(graph.warnings.length, 1);
});

test('public projection excludes reasoning and arbitrary hidden protocol fields', () => {
  const result = publicTurn({ id: '1', private: 'secret', items: [{ type: 'reasoning', content: ['secret chain'], summary: ['private summary'] }, { type: 'agentMessage', text: 'public answer', phase: 'final_answer', private: 'secret' }] });
  assert.equal(result.preview, 'public answer'); assert.doesNotMatch(JSON.stringify(result), /secret|private summary/);
});

test('file fingerprints detect edits, additions and deletions; skip links and oversized files', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'graph-files-')); t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(join(dir, 'a.txt'), 'old'); await writeFile(join(dir, 'gone.txt'), 'delete');
  const before = await fingerprint(dir);
  await writeFile(join(dir, 'a.txt'), 'new'); await rm(join(dir, 'gone.txt')); await writeFile(join(dir, 'new.txt'), 'added');
  const after = await fingerprint(dir); const changes = compareFingerprints(before, after);
  assert.deepEqual(changes.map(c => [c.path, c.kind]), [['a.txt', 'modified'], ['gone.txt', 'deleted'], ['new.txt', 'added']]);
  await symlink('/etc/hosts', join(dir, 'link')); await writeFile(join(dir, 'large'), 'x'.repeat(100));
  const limited = await fingerprint(dir, { maxFileBytes: 50 });
  assert.equal(limited.complete, false); assert.ok(limited.skipped.includes('link')); assert.ok(limited.skipped.includes('large')); assert.equal(limited.files.link, undefined);
});

test('old history never fabricates a completion snapshot; later file records remain visible', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'graph-check-')); t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(join(dir, 'app.js'), 'v2'); const store = new Store(':memory:'); t.after(() => store.close());
  const turns = [{ id: 't1', items: [] }, { id: 't2', items: [{ type: 'fileChange', status: 'completed', changes: [{ path: 'app.js' }] }] }];
  const first = await checkConsistency({ thread: { id: 'a', cwd: dir }, turns, turnId: 't2', store });
  assert.equal(first.status, 'unknown'); assert.equal(first.baselineKind, 'none');
  const again = await checkConsistency({ thread: { id: 'a', cwd: dir }, turns, turnId: 't2', store });
  assert.equal(again.status, 'unknown'); assert.equal(again.baselineKind, 'observation');
  const old = await checkConsistency({ thread: { id: 'a', cwd: dir }, turns, turnId: 't1', store });
  assert.equal(old.status, 'changed'); assert.equal(old.recordedChanges[0].path, 'app.js'); assert.equal(old.baselineKind, 'observation');
  await writeFile(join(dir, 'app.js'), 'external edit');
  const changed = await checkConsistency({ thread: { id: 'a', cwd: dir }, turns, turnId: 't2', store });
  assert.equal(changed.changes.length, 1); assert.equal(changed.status, 'changed');
});

test('fork sends exact boundary, excludes later turns, and persists idempotency across rename failure', async t => {
  const rpc = new DemoRPC(); const store = new Store(':memory:'); t.after(() => store.close()); const service = new GraphService(rpc, store, { demo: true });
  await service.list(); const params = { threadId: 'demo-main', turnId: 'turn-2', requestId: 'op-1' };
  const original = rpc.request.bind(rpc); let calls = 0;
  rpc.request = async (method, input) => { if (method === 'thread/fork') { calls++; assert.equal(input.lastTurnId, 'turn-2'); } assert.notEqual(method, 'turn/start'); if (method === 'thread/name/set') throw new Error('network unavailable'); return original(method, input); };
  const first = await service.fork(params); assert.match(first.warning, /Branch created/);
  assert.deepEqual(rpc.histories.get(first.threadId).map(t => t.id), ['turn-1', 'turn-2']);
  const again = await service.fork(params); assert.equal(again.threadId, first.threadId); assert.equal(calls, 1);
  assert.equal(store.get(`branch:${first.threadId}`).parentTurnId, 'turn-2');
});

test('service rejects cycle on write and persists valid reference and favorite', async t => {
  const rpc = new DemoRPC(), store = new Store(':memory:'); t.after(() => store.close()); const service = new GraphService(rpc, store, { demo: true }); await service.list();
  await assert.rejects(service.reference({ threadId: 'demo-main', from: 'demo-main:turn-4', to: 'demo-main:turn-1' }), /cycle/);
  await service.reference({ threadId: 'demo-main', from: 'demo-main:turn-3', to: 'demo-branch:turn-5' });
  service.favorite('demo-main:turn-2', true); const graph = await service.graph('demo-main');
  assert.equal(graph.edges.filter(e => e.type === 'reference').length, 1); assert.equal(graph.nodes.find(n => n.turnId === 'turn-2').favorite, true);
});

import { layout, edgePath, titleFor, findText } from '../plugins/codex-history-graph/public/layout.js';

test('phone and desktop layouts have no collisions, references do not affect folding', () => {
  const rpc=new DemoRPC();
  const graph={...buildGraph(rpc.threads,rpc.histories),threads:rpc.threads};
  graph.edges.push({from:'demo-main:turn-3',to:'demo-branch:turn-5',type:'reference'});
  for (const width of [285, 440, 480, 760]) {
    const tree=layout(graph,new Set(),width);
    assert.deepEqual([...tree.branchStarts], ['demo-branch:turn-5', 'demo-main:turn-1']);
    const pts=[...tree.positions.values()];
    assert.equal(pts.length,graph.nodes.length);
    for(const [i,a] of pts.entries()) {
      assert.ok(a.x+a.w<=width);
      for(const b of pts.slice(i+1))assert.ok(Math.abs(a.y-b.y)>=34 || a.x+a.w<=b.x || b.x+b.w<=a.x);
    }
    for(const e of graph.edges)assert.doesNotMatch(edgePath(tree.positions.get(e.from),tree.positions.get(e.to),e.type,tree.columns),/undefined|NaN/);
    assert.equal(layout(graph,new Set(['demo-main:turn-2']),width).positions.size,2);
  }
});
test('node labels and find snippets stay distinct from original questions', () => {
  const n={id:'a',user:'我想要一个 **轻量的对话图谱**'};
  const graph={nodes:[n,{id:'b',user:'我想要一个 智能助手'}],memberships:{a:['main'],b:['main']}};
  assert.equal(findText(n,graph),'轻量的对话图谱');
  assert.equal(titleFor(n),'轻量的对话图谱');
  assert.equal(titleFor({...n,label:'手动标题'}),'手动标题');
  assert.equal(titleFor({user:'不好，页面太复杂了，只要节点和图'}),'只要节点和图');
});
test('local labels survive reopening and never rename a chat', async t => {
  const dir=await mkdtemp(join(tmpdir(),'graph-label-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const rpc=new DemoRPC(), file=join(dir,'local.sqlite');
  const store=new Store(file);
  new GraphService(rpc,store).label('demo-main:turn-1','本地标题');
  store.close();
  const reopened=new Store(file);t.after(()=>reopened.close());
  const graph=await new GraphService(rpc,reopened).graph('demo-main');
  assert.equal(graph.nodes[0].label,'本地标题');
  assert.equal(graph.threads[0].name,'Map conversation history');
});
