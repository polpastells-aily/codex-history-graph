import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const run = promisify(execFile);
const launcher = fileURLToPath(new URL('../plugins/codex-history-graph/launch.mjs', import.meta.url));

test('restored sidebar URL and its stored token survive a service restart', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'history-restart-'));
  const env = { ...process.env, CODEX_GRAPH_DATA: dir };
  delete env.CODEX_GRAPH_PORT;
  const launch = async (...args) => run(process.execPath, [launcher, '--demo', ...args], { env });
  t.after(async () => {
    await launch('--stop').catch(() => {});
    await rm(dir, { recursive: true, force: true });
  });
  const first = new URL((await launch()).stdout.trim());
  const oldToken = first.hash.slice(1);
  const restored = new URL(first);
  restored.hash = '';
  await launch('--stop');
  await launch();
  const page = await fetch(restored);
  assert.equal(page.status, 200);
  const status = await fetch(new URL('/api/status', restored), { headers: { 'X-Graph-Token': oldToken } });
  assert.equal(status.status, 200);
});

test('automatic startup restores the same endpoint after a crash and respects stop', { timeout: 25000 }, async t => {
  const { spawn } = await import('node:child_process');
  const { readFile } = await import('node:fs/promises');
  const { setTimeout: wait } = await import('node:timers/promises');
  const dir = await mkdtemp(join(tmpdir(), 'history-supervisor-'));
  const env = { ...process.env, CODEX_GRAPH_DATA: dir, CODEX_BIN: '/usr/bin/false' };
  delete env.CODEX_GRAPH_PORT;
  const launch = (...args) => run(process.execPath, [launcher, ...args], { env });
  const { open } = await import('node:fs/promises');
  const log = await open(join(dir, 'supervisor.log'), 'a');
  const child = spawn(process.execPath, [launcher, '--watch'], { env, stdio: ['ignore', log.fd, log.fd] });
  await log.close();
  t.after(async () => {
    child.kill();
    await launch('--stop').catch(() => {});
    await rm(dir, { recursive: true, force: true });
  });
  const marker = join(dir, 'server.json');
  async function active(except) {
    for (let i = 0; i < 100; i++) {
      try {
        const info = JSON.parse(await readFile(marker, 'utf8'));
        if (info.pid !== except) {
          const url = new URL(info.url);
          const response = await fetch(new URL('/api/status', url), { headers: { 'X-Graph-Token': url.hash.slice(1) } });
          if (response.ok) return info;
        }
      } catch {}
      await wait(100);
    }
    const logs = await Promise.all(['server.log', 'supervisor.log'].map(name =>
      readFile(join(dir, name), 'utf8').catch(() => '')));
    throw Error('Server did not start: ' + logs.map(log => log.slice(-600)).join(' | '));
  }
  const first = await active();
  await wait(400);
  process.kill(first.pid, 'SIGKILL');
  const second = await active(first.pid);
  assert.equal(second.url, first.url);
  await launch('--stop');
  await wait(5500);
  await assert.rejects(fetch(new URL(first.url)));
});
