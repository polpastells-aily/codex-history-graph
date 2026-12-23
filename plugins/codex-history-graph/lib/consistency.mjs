import { readdir, lstat, readFile, realpath } from 'node:fs/promises';
import { resolve, relative, join } from 'node:path';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const ignored = new Set(['.git', 'node_modules', '.data', '.venv', 'venv', '__pycache__', '.next', 'dist', 'plugin-dist', 'build', '.cache']);
const excluded = path => path.split(/[\\/]/).some(part => ignored.has(part));
export async function fingerprint(cwd, { maxFiles = 4000, maxBytes = 64 * 1024 * 1024, maxFileBytes = 2 * 1024 * 1024 } = {}) {
  const root = await realpath(cwd); let paths = []; const skipped = []; let git = false;
  try {
    const { stdout } = await exec('git', ['-C', root, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], { maxBuffer: 4 * 1024 * 1024, timeout: 5000 });
    paths = [...new Set(stdout.split('\0').filter(Boolean))]; git = true;
  } catch {
    const walk = async dir => {
      if (paths.length > maxFiles) return;
      let entries; try { entries = await readdir(dir, { withFileTypes: true }); } catch { skipped.push(relative(root, dir) || '.'); return; }
      for (const entry of entries) {
        if (ignored.has(entry.name)) continue;
        const full = join(dir, entry.name); const path = relative(root, full);
        if (entry.isDirectory()) await walk(full);
        else paths.push(path);
        if (paths.length > maxFiles) break;
      }
    };
    await walk(root);
  }
  paths = paths.filter(p => !excluded(p)).sort();
  const files = {}; let bytes = 0;
  if (paths.length > maxFiles) skipped.push(`Files beyond the ${maxFiles} file limit`);
  for (const path of paths.slice(0, maxFiles)) {
    const full = resolve(root, path);
    if (relative(root, full).startsWith('..')) { skipped.push(path); continue; }
    try {
      const stat = await lstat(full);
      if (!stat.isFile() || stat.size > maxFileBytes || bytes + stat.size > maxBytes) { skipped.push(path); continue; }
      // A tracked path may traverse a symlinked directory. Never follow it outside cwd.
      if (relative(root, await realpath(full)).startsWith('..')) { skipped.push(path); continue; }
      const content = await readFile(full); bytes += content.length;
      files[path] = createHash('sha256').update(content).digest('hex');
    } catch (error) { if (error.code === 'ENOENT') files[path] = null; else skipped.push(path); }
  }
  return { cwd: root, files, skipped, complete: !skipped.length, git, checkedAt: Date.now() };
}

export function compareFingerprints(previous, current) {
  if (!previous || previous.cwd !== current.cwd) return null;
  const excludedPaths = new Set([...previous.skipped, ...current.skipped]);
  return [...new Set([...Object.keys(previous.files), ...Object.keys(current.files)])].filter(p => !excludedPaths.has(p) && (previous.files[p] ?? null) !== (current.files[p] ?? null)).map(path => ({ path, kind: previous.files[path] == null ? 'added' : current.files[path] == null ? 'deleted' : 'modified' }));
}

export async function checkConsistency({ thread, turns, turnId, store, scan = fingerprint }) {
  const index = turns.findIndex(t => t.id === turnId);
  if (index < 0) throw new Error('This turn is missing. Refresh the graph.');
  const later = turns.slice(index + 1); const recorded = new Map(); let opaqueCommands = 0;
  for (const turn of later) for (const item of turn.items || []) {
    if (item.type === 'fileChange' && item.status === 'completed') for (const change of item.changes || []) recorded.set(change.path, { path: change.path, turnId: turn.id, kind: change.kind });
    if (['commandExecution', 'mcpToolCall', 'dynamicToolCall'].includes(item.type)) opaqueCommands++;
  }
  const latestTurnId = turns.at(-1)?.id;
  const result = { selectedTurnId: turnId, latestTurnId, laterTurns: later.length, recordedChanges: [...recorded.values()], opaqueCommands, checkedAt: Date.now(), cwd: thread.cwd, baselineKind: 'none' };
  if (!thread.cwd || thread.environments?.some(e => e.type === 'remote')) return { ...result, status: 'unknown', message: 'Could not verify the local files for this conversation.' };
  try {
    const current = await scan(thread.cwd);
    const stored = store.get(`snapshot:${thread.id}`);
    const baseline = stored?.turnId === latestTurnId && stored.cwd === current.cwd ? stored : null;
    const changes = compareFingerprints(baseline, current);
    if (!baseline) store.set(`snapshot:${thread.id}`, { ...current, turnId: latestTurnId, kind: 'observation' });
    const exact = baseline?.kind === 'turn-completed';
    const partial = !current.complete || (baseline && !baseline.complete);
    return { ...result, baselineKind: baseline?.kind || 'none', baselineAt: baseline?.checkedAt || null, changes: changes || [], scannedFiles: Object.keys(current.files).length, skipped: current.skipped,
      status: changes?.length || recorded.size ? 'changed' : !exact || partial || opaqueCommands ? 'unknown' : 'consistent',
      message: changes?.length ? `${changes.length} file changes since ${exact ? 'the end of the latest turn' : 'the last scan'}.` : !baseline ? 'Saved the first file fingerprint baseline. The state at the end of the latest turn is unknown.' : partial ? 'Some files were skipped. Overall consistency is unknown.' : exact ? 'Checked files match the end of the latest turn.' : 'Checked files match the last scan.'
    };
  } catch (error) { return { ...result, status: 'unknown', message: `File check failed.${error.message}` }; }
}
