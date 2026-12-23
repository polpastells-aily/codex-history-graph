import assert from 'node:assert/strict';
import test from 'node:test';
import { ForkWatcher } from '../plugins/codex-history-graph/lib/fork-watcher.mjs';

test('new forks open once, including delayed metadata and temporary failures', async () => {
  let time = 100000;
  const rows = [{ id: 'existing', createdAt: 100, forkedFromId: 'parent' }];
  const details = new Map(rows.map(row => [row.id, row]));
  const opened = [];
  let failures = 1;
  const service = {
    rpc: {
      async connect() {},
      async request(method, params) {
        assert.equal(method, 'thread/list');
        assert.equal(params.sortKey, 'created_at');
        const ordered = [...rows].sort((a, b) => b.createdAt - a.createdAt);
        const offset = params.cursor ? Number(params.cursor) : 0;
        return { data: ordered.slice(offset, offset + 2), nextCursor: offset + 2 < ordered.length ? String(offset + 2) : null };
      }
    },
    async read(id) {
      const row = details.get(id);
      if (!row) throw Error('Not ready');
      return row;
    }
  };
  const watcher = new ForkWatcher(service, async thread => {
    if (failures && thread.id === 'fork') {
      failures--;
      throw Error('Temporary panel failure');
    }
    opened.push(thread.id);
  }, { now: () => time });

  await watcher.scan();
  time += 1000;
  rows.push({ id: 'normal', createdAt: 101 }, { id: 'fork', createdAt: 101 }, { id: 'delayed', createdAt: 101 });
  details.set('normal', { id: 'normal' });
  details.set('fork', { id: 'fork', forkedFromId: 'parent' });
  details.set('delayed', { id: 'delayed' });
  const log = console.error;
  console.error = () => {};
  try {
    await watcher.scan();
    assert.deepEqual(opened, []);
    details.set('delayed', { id: 'delayed', forkedFromId: 'parent' });
    time += 5000;
    await watcher.scan();
    assert.deepEqual(opened.sort(), ['delayed', 'fork']);
    time += 20000;
    await watcher.scan();
    await watcher.scan();
    assert.deepEqual(opened.sort(), ['delayed', 'fork']);
    assert.equal(watcher.candidates.size, 0);
  } finally {
    console.error = log;
    watcher.stop();
  }
});

test('opening a known fork does not launch a floating window', async t => {
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { createApp } = await import('../plugins/codex-history-graph/server.mjs');
  const { DemoRPC } = await import('../plugins/codex-history-graph/lib/demo.mjs');
  const dir = await mkdtemp(join(tmpdir(), 'graph-existing-fork-'));
  const presented = [];
  const app = await createApp({
    dataDir: dir,
    rpc: new DemoRPC(),
    navigate: async () => ({}),
    watchForks: false,
    present: async (_dir, options) => presented.push(options)
  });
  t.after(async () => { await app.close(); await rm(dir, { recursive: true, force: true }); });
  await app.service.read('demo-branch');
  const response = await fetch(new URL('/api/open', app.url), {
    method: 'POST',
    headers: { 'X-Graph-Token': app.token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ threadId: 'demo-branch' })
  });
  assert.equal(response.status, 200);
  assert.deepEqual(presented, []);
});

test('a detected fork updates the graph focus without opening a floating window', async t => {
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { setTimeout: wait } = await import('node:timers/promises');
  const { createApp } = await import('../plugins/codex-history-graph/server.mjs');
  const { DemoRPC } = await import('../plugins/codex-history-graph/lib/demo.mjs');
  const dir = await mkdtemp(join(tmpdir(), 'graph-fork-focus-'));
  const rpc = new DemoRPC();
  const original = rpc.request.bind(rpc);
  rpc.request = async (method, params) => {
    if (method !== 'thread/list') return original(method, params);
    return { data: [...rpc.threads].sort((a, b) => b.createdAt - a.createdAt), nextCursor: null };
  };
  for (const thread of rpc.threads) thread.createdAt = Math.floor(Date.now() / 1000) - 60;
  let presentations = 0;
  const app = await createApp({
    dataDir: dir, rpc, watchForks: true,
    present: async () => { presentations++; }
  });
  t.after(async () => { await app.close(); await rm(dir, { recursive: true, force: true }); });
  while (app.watcher.running) await wait(5);
  assert.equal(app.watcher.initialized, true);
  rpc.threads.push({
    id: 'existing-parent:new-fork', name: 'New fork', createdAt: Math.floor(Date.now() / 1000),
    forkedFromId: 'demo-main'
  });
  await app.watcher.tick();
  const response = await fetch(new URL('/api/catalog', app.url), { headers: { 'X-Graph-Token': app.token } });
  const result = await response.json();
  assert.equal(result.focus.threadId, 'existing-parent:new-fork');
  assert.equal(result.focus.reason, 'fork');
  assert.equal(presentations, 0);
});
