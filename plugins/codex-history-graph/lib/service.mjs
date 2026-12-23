import { eachLimited, resolveFamily, verifyFork, inheritProject } from './tree.mjs';
import { buildGraph, assertDAG, publicTurn } from './graph.mjs';
import { readProjects } from './projects.mjs';
import { checkConsistency } from './consistency.mjs';

export class GraphService {
  constructor(rpc, store, { demo = false } = {}) {
    this.rpc = rpc; this.store = store; this.demo = demo; this.known = new Map();
    this.parents = new Map(); this.summaries = new Map();
    this.archived = new Set(); this.locks = new Set();
    rpc.on('request', request => rpc.reject(request.id));
  }
  async list({ archived = false, cursor = null, searchTerm } = {}) {
    await this.rpc.connect();
    const result = await this.rpc.request('thread/list', { limit: 100, archived, cursor, searchTerm, currentAccountOnly: true, sortKey: 'updated_at' });
    for (const thread of result.data) {
      this.known.set(thread.id, thread);
      if (archived) this.archived.add(thread.id);
      else this.archived.delete(thread.id);
    }
    return { threads: result.data.map(t => ({ id: t.id, name: t.name || t.preview?.slice(0, 80) || 'Untitled conversation', cwd: t.cwd, createdAt: t.createdAt, projectId: t.projectId, updatedAt: t.updatedAt, status: t.status, forkedFromId: t.forkedFromId, archived })), nextCursor: result.nextCursor, demo: this.demo, connected: true };
  }
  async searchable(page, force = false) {
    // Keep project lookups out of the polling loop and read local edits after
    // pagination, so a cached catalog never hides a label change.
    if (!this.demo && (force || !this.projectsUntil || Date.now() >= this.projectsUntil)) {
      this.projectRequest ??= readProjects(this.rpc)
        .then(match => { this.matchProject = match; })
        .catch(() => { /* Older servers can still group by working directory. */ })
        .finally(() => { this.projectsUntil = Date.now() + 60000; this.projectRequest = null; });
      await this.projectRequest;
    }
    const threads = page.threads.map(t => ({...t, forkedFromId: t.forkedFromId || this.parents.get(t.id), ...this.matchProject?.(t)}));
    const visible = new Map(threads.map(t => [t.id, t]));
    for (const [id, label] of Object.entries(this.store.get('labels', {}))) {
      const separator = id.indexOf(':');
      if (separator < 1 || !label) continue;
      const owner = visible.get(id.slice(0, separator));
      if (owner) (owner.customNodes ??= []).push({id, label});
    }
    return {...page, threads};
  }
  async read(threadId) {
    await this.rpc.connect(); const { thread } = await this.rpc.request('thread/read', { threadId, includeTurns:false });
    if (thread.id!==threadId) throw Error('Conversation ID mismatch');
    this.parents.set(thread.id, thread.forkedFromId || null);
    this.known.set(thread.id, thread); return thread;
  }
  async turns(threadId, itemsView = 'full') {
    const turns = []; let cursor = null;
    for (let page = 0; page < 40; page++) {
      const result = await this.rpc.request('thread/turns/list', { threadId, cursor, limit: 100, sortDirection: 'asc', itemsView });
      turns.push(...result.data); cursor = result.nextCursor; if (!cursor) return turns;
    }
    throw new Error('This conversation exceeds 4,000 turns. Choose a shorter conversation.');
  }
  branches() { return this.store.list('branch:').map(row => row.value).filter(b=>b.verified!==false); }
  async graph(threadId,active,incremental=false) {
    const rows=active || [...this.known.values()].filter(t=>!this.archived.has(t.id));
    const threads=await resolveFamily(this,threadId,rows);
    const histories=new Map(), warnings=[];
    const nextCache=new Map();
    await eachLimited(threads,async t=>{
      const cache=this.summaries.get(t.id);
      const stable=t.status?.type!=='active' && t.updatedAt!=null;
      try {
        const turns=incremental && stable && cache?.updatedAt===t.updatedAt
          ? cache.turns : (await this.turns(t.id,'summary')).map(publicTurn);
        histories.set(t.id,turns);
        if(stable)nextCache.set(t.id,{updatedAt:t.updatedAt,turns});
      }catch(error){
        if(t.id===threadId)throw error;
        warnings.push('Some branches could not load. Refresh the graph.');
      }
    });
    this.summaries=nextCache;
    const graph = buildGraph(threads, histories, this.branches(), this.store.get('references', []), this.store.get('favorites', {}),turn=>turn);

    graph.warnings.push(...warnings);
    const labels = this.store.get('labels', {});
    for (const node of graph.nodes) node.label = labels[node.id] || '';
    return { ...graph, rootId:threads[0].id, selectedThreadId: threadId, threads: threads.map(t => ({
      id: t.id, name: t.name || t.preview?.slice(0, 60) || 'Untitled conversation', archived: this.archived.has(t.id)
    })) };
  }
  label(id, label) {
    const labels = this.store.get('labels', {});
    if (label) labels[id] = label;
    else delete labels[id];
    this.store.set('labels', labels);
    return {};
  }
  async archive(threadId, archived) {
    await this.read(threadId);
    await this.rpc.request(archived ? 'thread/archive' : 'thread/unarchive', {threadId});
    if (archived) this.archived.add(threadId);
    else this.archived.delete(threadId);
    return {};
  }
  async consistency(threadId, turnId) {
    const thread = await this.read(threadId); const turns = await this.turns(threadId);
    if (this.demo) return { status: 'unknown', laterTurns: Math.max(0, turns.length - turns.findIndex(t => t.id === turnId) - 1), recordedChanges: [{ path: 'src/history.js' }], changes: [], baselineKind: 'none', message: 'Demo check found a file-change record after this turn. Live mode checks the working directory.', cwd: thread.cwd, checkedAt: Date.now() };
    return checkConsistency({ thread, turns, turnId, store: this.store });
  }
  async withLock(threadId, fn) {
    if (this.locks.has(threadId)) throw new Error('An action is already running for this conversation.');
    this.locks.add(threadId); try { return await fn(); } finally { this.locks.delete(threadId); }
  }
  async fork({ threadId, turnId, name, requestId }) {
    if (!requestId || typeof requestId !== 'string' || requestId.length > 100) throw new Error('A valid request ID is required');
    return this.withLock(threadId, async () => {
      const saved = this.store.get(`operation:${requestId}`); if (saved) return saved;
      await this.rpc.connect();
      const turns = await this.turns(threadId, 'summary'); const turn = turns.find(t => t.id === turnId);
      if (!turn || turn.status !== 'completed') throw new Error('Only completed turns can be forked.');

      const result = await this.rpc.request('thread/fork', { threadId, lastTurnId: turnId, excludeTurns: true });
      const child = result.thread; this.known.set(child.id, child);
      const branch={requestId,childThreadId:child.id,parentThreadId:threadId,parentTurnId:turnId,createdAt:Date.now(),verified:false};
      this.store.set(`branch:${child.id}`,branch);
      const response = { threadId: child.id };
      // Persist immediately: a failed rename must not create a duplicate fork on retry.
      this.store.set(`operation:${requestId}`, response);
      const warnings=[];
      try {
        const detail=await verifyFork(this,branch);
        branch.verified=true;
        this.store.set(`branch:${child.id}`,branch);
        await inheritProject(this,detail);
      } catch(error){warnings.push(error.message)}
      response.verified=branch.verified;
      try {
        await this.rpc.request('thread/name/set', { threadId: child.id, name: name?.trim() || `Branch · ${publicTurn(turn).user.slice(0, 32) || 'Past turn'}` });
      } catch(error){warnings.push('Could not rename branch')}
      if(warnings.length)response.warning='Branch created. '+warnings.join('. ');
      this.store.set(`operation:${requestId}`, response); return response;
    });
  }
  async retryCheck(id) {
    const branch=this.store.get('branch:'+id);
    if(!branch || branch.verified!==false)throw Error('No branch needs verification');
    const child=await verifyFork(this,branch);
    this.store.set('branch:'+id,{...branch,verified:true});
    const result={threadId:id,verified:true};
    try { await inheritProject(this,child); } catch(error){ result.warning=error.message; }
    if(branch.requestId)this.store.set('operation:'+branch.requestId,result);
    return result;
  }
  async reference({ threadId, from, to, remove = false }) {
    const graph = await this.graph(threadId); const references = this.store.get('references', []);
    const next = references.filter(edge => edge.from !== from || edge.to !== to);
    if (!remove) { assertDAG(graph.nodes, [...graph.edges, { from, to }]); next.push({ from, to, type: 'reference' }); }
    this.store.set('references', next); return {};
  }
  favorite(id, enabled) { const favorites = this.store.get('favorites', {}); if (enabled) favorites[id] = true; else delete favorites[id]; this.store.set('favorites', favorites); return {}; }
}
