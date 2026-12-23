// Observe newly created conversations through the local app-server catalog.
// A separate app-server does not receive the desktop's fork notifications.
export class ForkWatcher {
  constructor(service, onFork, { interval = 5000, now = Date.now } = {}) {
    this.service = service;
    this.onFork = onFork;
    this.interval = interval;
    this.now = now;
    this.cutoff = Math.floor(now() / 1000);
    this.seen = new Map();
    this.candidates = new Map();
    this.initialized = false;
    this.closed = false;
  }

  start() {
    if (this.timer) return;
    this.tick();
    this.timer = setInterval(() => this.tick(), this.interval);
    this.timer.unref();
  }

  stop() {
    this.closed = true;
    clearInterval(this.timer);
  }

  async tick() {
    if (this.closed || this.running) return;
    this.running = true;
    try {
      await this.scan();
    } catch (error) {
      console.error('History Graph fork watcher:', error.message);
    } finally {
      this.running = false;
    }
  }

  async scan() {
    await this.service.rpc.connect();
    const found = [];
    const cursors = new Set();
    let cursor = null;
    do {
      const result = await this.service.rpc.request('thread/list', {
        limit: 100, archived: false, cursor, currentAccountOnly: true,
        sortKey: 'created_at', sortDirection: 'desc'
      });
      let older = false;
      for (const thread of result.data) {
        if (typeof thread.createdAt !== 'number') continue;
        if (thread.createdAt < this.cutoff) { older = true; break; }
        found.push(thread);
      }
      cursor = older ? null : result.nextCursor;
      if (cursor && cursors.has(cursor)) throw Error('Conversation pagination failed');
      if (cursor) cursors.add(cursor);
    } while (cursor);

    if (this.closed) return;
    if (!this.initialized) {
      for (const thread of found) this.seen.set(thread.id, thread.createdAt);
      this.initialized = true;
      return;
    }
    for (const thread of found) {
      if (!this.seen.has(thread.id) && !this.candidates.has(thread.id)) {
        this.candidates.set(thread.id, { firstSeen: this.now(), createdAt: thread.createdAt });
      }
    }
    for (const [id, candidate] of this.candidates) {
      if (this.closed) return;
      try {
        const thread = await this.service.read(id);
        if (this.closed) return;
        if (thread.forkedFromId) {
          await this.onFork(thread);
          this.seen.set(id, candidate.createdAt);
          this.candidates.delete(id);
        } else if (this.now() - candidate.firstSeen >= 20000) {
          // A just-created thread can appear before its fork metadata is available.
          this.seen.set(id, candidate.createdAt);
          this.candidates.delete(id);
        }
      } catch (error) {
        console.error('History Graph fork watcher:', error.message);
      }
    }
    if (found.length) {
      this.cutoff = found.reduce((latest, thread) => Math.max(latest, thread.createdAt), this.cutoff);
      for (const [id, createdAt] of this.seen) {
        if (createdAt < this.cutoff) this.seen.delete(id);
      }
    }
  }
}
