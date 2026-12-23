import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { homedir } from 'node:os';
import { readFile, mkdir, open, unlink, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
import { dataRoot, version } from './lib/runtime.mjs';

const args = process.argv.slice(2);
const demo = args.includes('--demo');
const data = dataRoot();
const base = demo ? 'demo-server' : 'server';
const marker = join(data, base + '.json');
const lock = marker + '.lock';
const logFile = join(data, base + '.log');
const pausedFile = join(data, 'autostart-paused');
const agentLabel = 'org.codexhistorygraph.server';
const agentFile = join(homedir(), 'Library', 'LaunchAgents', agentLabel + '.plist');
const exec = promisify(execFile);
const xml = value => String(value).replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;'
})[char]);
const identityFile = join(data, demo ? 'demo-identity.json' : 'server-identity.json');

// Preserve the port and token of a running pre-upgrade service.
async function rememberIdentity(live) {
  try {
    await writeFile(identityFile, JSON.stringify({ port: Number(live.url.port), token: live.url.hash.slice(1) }),
      { mode: 0o600, flag: 'wx' });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
}

async function existing() {
  try {
    const info = JSON.parse(await readFile(marker, 'utf8'));
    const url = new URL(info.url);
    if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !/^#[a-f0-9]{64}$/.test(url.hash)) return;
    const headers = { 'X-Graph-Token': url.hash.slice(1) };
    const result = await fetch(new URL('/api/status', url), {
      headers, redirect: 'error', signal: AbortSignal.timeout(1500)
    });
    if (result.ok) {
      const live = await result.json();
      if (live.demo === demo && live.pid === info.pid) return { url, headers, version: live.version };
    }
  } catch { /* No authenticated listener for this profile. */ }
}

async function stop(live) {
  const response = await fetch(new URL('/api/shutdown', live.url), {
    method: 'POST', headers: live.headers, redirect: 'error', signal: AbortSignal.timeout(3000)
  });
  if (!response.ok) throw Error('Could not stop the previous local service.');
  for (let i=0; i<60; i++) {
    if (!await stat(marker).catch(()=>null)) return;
    await wait(100);
  }
  throw Error('Previous service is still closing. Try again shortly.');
}

async function start() {
  const log = await open(logFile, 'a', 0o600);
  const script = fileURLToPath(new URL('./server.mjs', import.meta.url));
  const child = spawn(process.execPath, [script, ...(demo ? ['--demo'] : [])], {
    detached: true, stdio: ['ignore', log.fd, log.fd],
    env: { ...process.env, CODEX_GRAPH_DATA: data }
  });
  child.unref();
  await log.close();
  for (let i=0; i<80 && child.exitCode === null; i++) {
    await wait(100);
    const live = await existing();
    if (live?.version === version) return live;
  }
  throw Error('History Graph failed to start. Check ' + logFile);
}

async function ensureLive(shouldStop = false, respectPause = false) {
  await mkdir(data, { recursive: true, mode: 0o700 });
  let handle;
  for (let i=0; i<120; i++) {
    try { handle = await open(lock, 'wx', 0o600); break; }
    catch (e) {
      if (e.code !== 'EEXIST') throw e;
      const file = await stat(lock).catch(()=>null);
      if (file && Date.now() - file.mtimeMs > 60000) await unlink(lock).catch(()=>{});
      await wait(100);
    }
  }
  if (!handle) throw Error('Another launch is in progress. Try again shortly.');
  try {
    if (respectPause && await stat(pausedFile).catch(() => null)) return;
    let live = await existing();
    if (live) await rememberIdentity(live);
    if (live && (shouldStop || live.version !== version)) {
      await stop(live);
      live = undefined;
    }
    if (!shouldStop) live ??= await start();
    return live;
  } finally {
    await handle.close();
    await unlink(lock);
  }
}

async function installAutostart() {
  if (process.platform !== 'darwin' || demo) throw Error('Automatic startup requires macOS and a live service.');
  const launcher = fileURLToPath(import.meta.url);
  const variables = {
    PATH: process.env.PATH || '/usr/bin:/bin:/usr/local/bin',
    CODEX_GRAPH_DATA: data
  };
  for (const key of ['CODEX_HOME', 'CODEX_BIN', 'CODEX_GRAPH_PORT', 'CODEX_GRAPH_TRANSPORT']) {
    if (process.env[key]) variables[key] = process.env[key];
  }
  const environment = Object.entries(variables)
    .map(([key, value]) => `<key>${xml(key)}</key><string>${xml(value)}</string>`).join('');
  const contents = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${agentLabel}</string>
<key>ProgramArguments</key><array><string>${xml(process.execPath)}</string><string>${xml(launcher)}</string><string>--watch</string><string>--panel</string></array>
<key>EnvironmentVariables</key><dict>${environment}</dict>
<key>RunAtLoad</key><true/><key>KeepAlive</key><true/>
<key>StandardOutPath</key><string>${xml(join(data, 'autostart.log'))}</string>
<key>StandardErrorPath</key><string>${xml(join(data, 'autostart.log'))}</string>
</dict></plist>
`;
  await mkdir(data, { recursive: true, mode: 0o700 });
  await mkdir(join(homedir(), 'Library', 'LaunchAgents'), { recursive: true });
  await writeFile(agentFile, contents, { mode: 0o600 });
  const domain = 'gui/' + process.getuid();
  await exec('/bin/launchctl', ['bootout', domain + '/' + agentLabel]).catch(() => {});
  await unlink(pausedFile).catch(error => { if (error.code !== 'ENOENT') throw error; });
  await exec('/bin/launchctl', ['bootstrap', domain, agentFile]);
}

async function removeAutostart() {
  if (process.platform !== 'darwin' || demo) throw Error('Automatic startup requires macOS and a live service.');
  const domain = 'gui/' + process.getuid();
  await exec('/bin/launchctl', ['bootout', domain + '/' + agentLabel]).catch(() => {});
  await unlink(agentFile).catch(error => { if (error.code !== 'ENOENT') throw error; });
}

async function watch() {
  if (demo) throw Error('Automatic startup is unavailable in demo mode.');
  let panelStarted = false;
  for (;;) {
    try {
      const live = await ensureLive(false, true);
      if (live && args.includes('--panel') && !panelStarted) {
        const { presentPanel } = await import('./lib/panel.mjs');
        await presentPanel(data, {});
        panelStarted = true;
      }
    } catch (error) {
      console.error('History Graph automatic startup:', error.message);
    }
    await wait(5000);
  }
}

async function launch() {
  if (args.includes('--watch')) return watch();
  if (args.includes('--install-autostart')) return installAutostart();
  if (args.includes('--remove-autostart')) return removeAutostart();
  if (demo && args.includes('--float')) throw Error('The demo runs in a browser. Omit --float.');
  if (!demo) {
    await mkdir(data, { recursive: true, mode: 0o700 });
    if (args.includes('--stop')) await writeFile(pausedFile, '', { mode: 0o600 });
    else await unlink(pausedFile).catch(error => { if (error.code !== 'ENOENT') throw error; });
  }
  const live = await ensureLive(args.includes('--stop'));
  if (!live) return;
  const thread = args.find(arg => arg.startsWith('--thread='))?.slice(9) || process.env.CODEX_THREAD_ID;
  if (!demo && thread) live.url.searchParams.set('thread', thread);
  if (args.includes('--all')) live.url.searchParams.set('scope', 'all');
  if (args.includes('--float')) {
    const { presentPanel } = await import('./lib/panel.mjs');
    await presentPanel(data, { threadId: thread, scope: live.url.searchParams.get('scope') });
  } else console.log(live.url.href);
}
launch().catch(error => { console.error(error.message); process.exitCode=1; });
