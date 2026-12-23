import {Pinboard} from './lib/pins.mjs';
import {previewRepairs,applyRepairs} from './lib/tree.mjs';
import http from 'node:http';
import {dataRoot, version} from './lib/runtime.mjs';
import { Catalog } from './lib/catalog.mjs';
import { presentPanel } from './lib/panel.mjs';
import { ForkWatcher } from './lib/fork-watcher.mjs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

export async function openThread(id) {
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)) throw new Error('Invalid local conversation ID');
  if (process.platform !== 'darwin') throw new Error('Use the conversation link to open it in Codex');
  await promisify(execFile)('/usr/bin/open', ['codex://threads/' + id], { timeout: 5000 });
}
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile, mkdir, writeFile, unlink, rename } from 'node:fs/promises';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CodexRPC } from './lib/rpc.mjs';
import { DemoRPC } from './lib/demo.mjs';
import { Store } from './lib/store.mjs';
import { GraphService } from './lib/service.mjs';

const ROOT = dirname(fileURLToPath(import.meta.url));
export async function createApp({ demo = false, port = 0, dataDir = dataRoot(), onShutdown,
  rpc: suppliedRPC, navigate = openThread, present = presentPanel,
  watchForks = !demo && process.platform === 'darwin',
  persistIdentity = false } = {}) {
  const identityFile = join(dataDir, demo ? 'demo-identity.json' : 'server-identity.json');
  const readyFile = join(dataDir, demo ? 'demo-server.json' : 'server.json');
  let identity;
  if (persistIdentity) {
    try {
      identity = JSON.parse(await readFile(identityFile, 'utf8'));
      if (!Number.isInteger(identity.port) || identity.port < 1 || identity.port > 65535 ||
          !/^[a-f0-9]{64}$/.test(identity.token)) throw Error('Invalid saved server identity');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      // A service from before stable identities may have left a live or stale marker.
      try {
        const old = JSON.parse(await readFile(readyFile, 'utf8'));
        const url = new URL(old.url);
        if (old.demo === demo && url.protocol === 'http:' && url.hostname === '127.0.0.1' &&
            Number(url.port) > 0 && /^#[a-f0-9]{64}$/.test(url.hash)) {
          identity = { port: Number(url.port), token: url.hash.slice(1) };
        }
      } catch { /* No usable pre-upgrade marker. */ }
    }
  }
  if (identity && !port) port = identity.port;
  const rpc = suppliedRPC || (demo ? new DemoRPC() : new CodexRPC());
  const store = new Store(join(dataDir, demo ? 'demo.sqlite' : 'history.sqlite'));
  const service = new GraphService(rpc, store, { demo });
  const catalog = new Catalog(service);
  const pins = new Pinboard(service);
  const watcher = watchForks ? new ForkWatcher(service, async thread => {
    catalog.invalidate();
    publish(thread.id, undefined, 'fork');
  }) : null;
  let focus=null,sequence=0;
  function publish(threadId,node,reason='navigation'){
    if(!service.known.has(threadId)) throw Error('Load this conversation first');
    if(node!==undefined)textValue(node,'Turn ID',500);
    focus={threadId,node,reason,sequence:++sequence};
  }
  const token = identity?.token || randomBytes(32).toString('hex');
  const equalToken = value => typeof value === 'string' && Buffer.byteLength(value) === token.length && timingSafeEqual(Buffer.from(value), Buffer.from(token));
  const json = (res, status, value) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(value)); };
  const body = async req => { let text = ''; for await (const chunk of req) { text += chunk; if (text.length > 1024 * 1024) throw new Error('Request too large'); } return text ? JSON.parse(text) : {}; };
  const textValue = (value, label, max = 200) => { if (typeof value !== 'string' || !value.trim() || value.length > max) throw new Error(`${label} is invalid`); return value; };
  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'no-referrer');
    const host = req.headers.host;
    if (host !== `127.0.0.1:${server.address().port}` && host !== `localhost:${server.address().port}`) return json(res, 403, { error: 'Host rejected' });
    if (req.headers.origin && ![`http://127.0.0.1:${server.address().port}`, `http://localhost:${server.address().port}`].includes(req.headers.origin)) return json(res, 403, { error: 'Cross-site request rejected' });
    const url = new URL(req.url, `http://${host}`);
    try {
      if (url.pathname.startsWith('/api/')) {
        if (!equalToken(req.headers['x-graph-token'])) return json(res, 401, { error: 'Reopen the graph from the plugin' });
        if (req.method === 'GET' && url.pathname === '/api/status') return json(res, 200, { demo, version, pid: process.pid, connected: !!rpc.info });
        if (req.method === 'GET' && url.pathname === '/api/catalog') {
          const force=url.searchParams.has('force');
          const index=await service.searchable(await catalog.get(force),force);
          return json(res,200,{...index,focus,pins:await pins.snapshot(index.threads)});
        }
        if (req.method === 'GET' && url.pathname === '/api/threads') {
          const page=await service.list({ archived: url.searchParams.get('archived') === 'true', cursor: url.searchParams.get('cursor') });
          return json(res,200,await service.searchable(page));
        }
        if (req.method === 'GET' && url.pathname === '/api/graph') {
          const {threads}=await catalog.get();
          return json(res,200,await service.graph(textValue(url.searchParams.get('threadId'),'Conversation ID'),threads,url.searchParams.has('incremental')));
        }
        if (req.method === 'GET' && url.pathname === '/api/repairs') {
          const {threads}=await catalog.get(true);
          return json(res,200,await previewRepairs(service,threads));
        }
        if (req.method === 'GET' && url.pathname === '/api/consistency') return json(res, 200, await service.consistency(textValue(url.searchParams.get('threadId'), 'Conversation ID'), textValue(url.searchParams.get('turnId'), 'Turn ID')));

        if (req.method === 'POST') {
          const input = await body(req);
          switch (url.pathname) {
            case '/api/shutdown':
              if (!onShutdown) return json(res,404,{error:'Unavailable'});
              res.once('finish',onShutdown);
              return json(res,200,{closing:true});
            case '/api/float':
              if(demo)throw Error('The floating window is unavailable in demo mode');
              if(input.threadId && !service.known.has(input.threadId))throw Error('Load the conversation first');
              if(input.node!==undefined)textValue(input.node,'Turn',500);
              return json(res,200,await present(dataDir,{threadId:input.threadId,node:input.node,scope:input.scope==='all'?'all':'thread'}));
            case '/api/fork':
              textValue(input.threadId, 'Conversation ID'); textValue(input.turnId, 'Turn ID');
              if (input.prompt !== undefined) throw new Error('Continue the conversation in Codex');
              if (input.name) textValue(input.name, 'Name');
              {const result=await service.fork(input);catalog.invalidate();return json(res,200,result)}
            case '/api/repair': {
              const {threads}=await catalog.get(true);
              const result=await applyRepairs(service,threads,textValue(input.token,'Confirmation token'),input.ids);
              catalog.invalidate();
              return json(res,200,result);
            }
            case '/api/verify':
              return json(res,200,await service.retryCheck(textValue(input.threadId,'Conversation ID')));
            case '/api/open': {
              const id = textValue(input.threadId, 'Conversation ID');
              if (!service.known.has(id)) throw new Error('Load this conversation first');
              const receipt=demo?null:await navigate(id);
              publish(id,input.node);
              return json(res, 200, { demo, threadId: id, confirmed:receipt?.activeThreadId===id });
            }
            case '/api/label':
              if (typeof input.label !== 'string' || input.label.length > 100) throw new Error('Title too long');
              return json(res, 200, service.label(textValue(input.id, 'Turn ID', 500), input.label.trim()));
            case '/api/rename':
              catalog.invalidate();
              await service.read(textValue(input.threadId, 'Conversation ID')); return json(res, 200, await rpc.request('thread/name/set', { threadId: input.threadId, name: textValue(input.name, 'Name') }));
            case '/api/archive':
              catalog.invalidate();
              if (typeof input.archived !== 'boolean') throw new Error('Invalid archive action');
              return json(res, 200, await service.archive(textValue(input.threadId, 'Conversation ID'), input.archived));
            case '/api/pin': {
              const {threads}=await catalog.get();
              await pins.update(input,threads);
              return json(res,200,await pins.snapshot(threads));
            }
            case '/api/favorite': return json(res, 200, service.favorite(textValue(input.id, 'Turn ID', 500), !!input.enabled));
            case '/api/reference': return json(res, 200, await service.reference(input));

          }
        }
        return json(res, 404, { error: 'API endpoint missing' });
      }
      const files = { '/pins.js': ['pins.js', 'text/javascript; charset=utf-8'], '/': ['index.html', 'text/html; charset=utf-8'], '/app.js': ['app.js', 'text/javascript; charset=utf-8'], '/overview.js': ['overview.js', 'text/javascript; charset=utf-8'], '/layout.js': ['layout.js', 'text/javascript; charset=utf-8'], '/style.css': ['style.css', 'text/css; charset=utf-8'] };
      if (req.method !== 'GET' || !files[url.pathname]) return json(res, 404, { error: 'Page missing' });
      res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
      const [name, type] = files[url.pathname]; res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' }); res.end(await readFile(join(ROOT, 'public', name)));
    } catch (error) { json(res, 400, { error: error.message }); }
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
  const url = `http://127.0.0.1:${server.address().port}/#${token}`;
  await mkdir(dataDir, { recursive: true, mode: 0o700 });
  if (persistIdentity) {
    const scratch = identityFile + '.' + process.pid;
    await writeFile(scratch, JSON.stringify({ port: server.address().port, token }), { mode: 0o600 });
    await rename(scratch, identityFile);
  }
  await writeFile(readyFile, JSON.stringify({ url, pid: process.pid, demo }), { mode: 0o600 });
  watcher?.start();
  return { server, service, rpc, store, watcher, url, token, async close() { watcher?.stop(); rpc.close(); await new Promise(r => server.close(r)); store.close(); await unlink(readyFile).catch(() => {}); } };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const demo = process.argv.includes('--demo'); const port = Number(process.env.CODEX_GRAPH_PORT || 0);
  const app = await createApp({ demo, port, persistIdentity: true, onShutdown: () => close() });
  console.log(`History Graph ${demo ? '· Demo mode' : '· Local Codex'} · Started`);
  let closing = false;
  const close = async () => { if (closing) return; closing = true; await app.close(); process.exit(0); };
  process.on('SIGINT', close); process.on('SIGTERM', close);
}
