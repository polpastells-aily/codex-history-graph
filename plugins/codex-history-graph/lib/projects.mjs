// Project membership can predate projectId. Match only whole path segments,
// preferring the deepest unambiguous root. Do not expose unrelated projects.
function pathKey(path) {
  if (!path) return '';
  const value = path.replaceAll('\\', '/').replace(/\/+$/, '') || '/';
  return /^(?:[a-z]:|\/\/)/i.test(value) ? value.toLowerCase() : value;
}

export function projectMatcher(projects) {
  const byId = new Map(), roots = new Map();
  for (const {id, name, roots: paths} of projects) {
    if (!id || !name?.trim()) continue;
    byId.set(id, {projectId: id, projectName: name.trim()});
    for (const {path} of paths || []) {
      const key = pathKey(path);
      if (key) roots.set(key, roots.has(key) && roots.get(key) !== id ? null : id);
    }
  }
  return (thread, exact=false) => {
    if (byId.has(thread.projectId)) return byId.get(thread.projectId);
    let key = pathKey(thread.cwd);
    while (key) {
      if (roots.has(key)) return byId.get(roots.get(key));
      if (exact) break;
      const slash = key.lastIndexOf('/');
      if (slash < 0 || key === '/') break;
      key = key.slice(0, slash) || '/';
    }
  };
}

export async function readProjects(rpc) {
  const projects = [], seen = new Set();
  let cursor = null;
  do {
    if (seen.has(cursor)) throw Error('Project pagination failed');
    seen.add(cursor);
    const page = await rpc.request('project/list', {cursor, limit: 100}, 5000);
    projects.push(...page.data);
    cursor = page.nextCursor;
  } while (cursor);
  return projectMatcher(projects);
}
