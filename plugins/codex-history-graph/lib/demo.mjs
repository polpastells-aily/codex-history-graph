const user = text => ({ type: 'userMessage', content: [{ type: 'text', text }] });
const answer = text => ({ type: 'agentMessage', text, phase: 'final_answer' });
const turn = (id, q, a, extra = []) => ({ id, status: 'completed', items: [user(q), answer(a), ...extra], startedAt: 1796950800, completedAt: 1796950830 });

export class DemoRPC {
  constructor() {
    this.listeners = {}; this.info = { userAgent: 'Sample data · Disconnected from Codex' };
    this.threads = [
      { id: 'demo-main', name: 'Map conversation history', preview: 'Conversation DAG', cwd: '/demo/project', updatedAt: 1796950900, status: { type: 'idle' }, forkedFromId: null },
      { id: 'demo-branch', name: 'Branch · A lighter interface', preview: 'Simplify the interface', cwd: '/demo/project', updatedAt: 1796951000, status: { type: 'idle' }, forkedFromId: 'demo-main' }
    ];
    const a = turn('turn-1', 'Can you make a graph of Codex chat history?', 'Each turn is a node linked in chronological order. Fork from any completed turn.');
    const b = turn('turn-2', 'Use a DAG and keep file versions as they are.', 'Keep a directed acyclic graph. When revisiting a turn, compare later file-change records and current fingerprints.');
    this.histories = new Map([
      ['demo-main', [a, b, turn('turn-3', 'Add history management.', 'Add conversation renaming, archiving, and turn favorites.', [{ type: 'fileChange', status: 'completed', changes: [{ path: 'src/history.js', kind: { type: 'update' } }] }]), turn('turn-4', 'How can we keep the graph readable?', 'Focus on one conversation tree at a time. Support zooming and collapsing branches.')]],
      ['demo-branch', [a, b, turn('turn-5', 'Can we simplify the interface further?', 'Show nodes and edges. Put branch, favorite, and archive actions in the context menu.')]]
    ]);
  }
  on(event, fn) { (this.listeners[event] ||= []).push(fn); }
  emit(event, value) { for (const fn of this.listeners[event] || []) fn(value); }
  async connect() { return this.info; }
  async request(method, params = {}) {
    const thread = this.threads.find(t => t.id === params.threadId);
    if (method === 'thread/list') return { data: this.threads.filter(t => !!t.archived === !!params.archived), nextCursor: null };
    if (method === 'thread/read') { if (!thread) throw new Error('Conversation missing'); return { thread }; }
    if (method === 'thread/turns/list') return { data: this.histories.get(params.threadId) || [], nextCursor: null };
    if (method === 'thread/fork') {
      const source = this.histories.get(params.threadId); const index = source.findIndex(t => t.id === params.lastTurnId);
      if (index < 0) throw new Error('Fork point missing');
      const child = { ...thread, id: `demo-${crypto.randomUUID()}`, name: 'New branch', forkedFromId: thread.id };
      this.threads.push(child); this.histories.set(child.id, source.slice(0, index + 1)); return { thread: child };
    }
    if (method === 'thread/metadata/update') { thread.projectId=params.projectId;return {thread}; }
    if (method === 'thread/name/set') { thread.name = params.name; return {}; }
    if (method === 'thread/archive' || method === 'thread/unarchive') { thread.archived = method === 'thread/archive'; return {}; }
    throw new Error(`Demo mode does not support ${method}`);
  }
  close() {}
}
