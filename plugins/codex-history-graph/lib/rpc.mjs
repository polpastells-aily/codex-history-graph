import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { EventEmitter } from 'node:events';

export class CodexRPC extends EventEmitter {
  constructor({ command = process.env.CODEX_BIN || 'codex', mode = process.env.CODEX_GRAPH_TRANSPORT || 'stdio' } = {}) {
    super(); this.command = command; this.mode = mode; this.pending = new Map(); this.serial = 0;
  }
  async connect() {
    if (this.ready) return this.ready;
    this.ready = this.open().catch(error => { this.ready = null; throw error; });
    return this.ready;
  }
  async open() {
    this.child = spawn(this.command, ['app-server', ...(this.mode === 'proxy' ? ['proxy'] : ['--stdio'])], { stdio: ['pipe', 'pipe', 'pipe'] });
    this.lastError = '';
    this.child.stderr.on('data', data => { this.lastError = (this.lastError + data.toString()).slice(-1800); });
    this.child.stdin.on('error', () => {});
    createInterface({ input: this.child.stdout }).on('line', line => {
      let message; try { message = JSON.parse(line); } catch { return; }
      if (message.method && message.id !== undefined) {
        // Never automatically approve execution or expose private reasoning.
        this.emit('request', { id: message.id, method: message.method, params: message.params });
      } else if (message.id !== undefined) {
        const pending = this.pending.get(message.id); if (!pending) return;
        clearTimeout(pending.timer); this.pending.delete(message.id);
        if (message.error) pending.reject(Object.assign(new Error(message.error.message), { rpcCode: message.error.code }));
        else pending.resolve(message.result);
      } else if (message.method) this.emit('notification', message);
    });
    const fail = error => {
      this.ready = null;
      for (const pending of this.pending.values()) { clearTimeout(pending.timer); pending.reject(error); }
      this.pending.clear(); this.emit('disconnected', error.message);
    };
    this.child.on('error', error => fail(new Error(`Could not start Codex. ${error.message}`)));
    this.child.on('exit', code => fail(new Error(`Codex connection closed (${code}). ${this.lastError.trim()}`)));
    const info = await this.request('initialize', { clientInfo: { name: 'codex_history_graph', title: 'History Graph', version: '0.5.1' }, capabilities: { experimentalApi: true, requestAttestation: false } });
    this.write({ method: 'initialized' }); this.info = info; return info;
  }
  write(message) {
    if (!this.child?.stdin.writable) throw new Error('Codex is disconnected');
    this.child.stdin.write(JSON.stringify(message) + '\n');
  }
  request(method, params = {}, timeout = 60000) {
    const id = ++this.serial;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`${method} timed out. The action may still be running. Refresh before retrying.`)); }, timeout);
      this.pending.set(id, { resolve, reject, timer });
      try { this.write({ id, method, params }); } catch (error) { clearTimeout(timer); this.pending.delete(id); reject(error); }
    });
  }
  respond(id, result) { this.write({ id, result }); }
  reject(id, message = 'Continue this interaction in Codex.') { this.write({ id, error: { code: -32601, message } }); }
  close() { this.child?.stdin.end(); this.child?.kill(); }
}
