export const nodeKey = (threadId, turnId) => `${threadId}:${turnId}`;

export function publicTurn(turn) {
  const items = turn.items || [];
  const user = items.filter(i => i.type === 'userMessage').map(i => (i.content || []).map(c => c.type === 'text' ? c.text : c.type === 'image' || c.type === 'localImage' ? '[Image]' : c.type === 'skill' ? `[Skill: ${c.name}]` : '').join('\n')).join('\n');
  const messages = items.filter(i => i.type === 'agentMessage' && i.phase !== 'commentary');
  const preview = (messages.at(-1)?.text || '').trim().slice(0, 160);
  return { id: turn.id, status: turn.status, user: user.trim().slice(0, 500), preview };
}

export function assertDAG(nodes, edges) {
  const ids = new Set(nodes.map(n => n.id)); const next = new Map([...ids].map(id => [id, []])); const degrees = new Map([...ids].map(id => [id, 0]));
  const seen = new Set();
  for (const edge of edges) {
    if (!ids.has(edge.from) || !ids.has(edge.to)) throw new Error('Linked turn missing');
    const key = `${edge.from}\0${edge.to}`; if (seen.has(key)) continue; seen.add(key);
    next.get(edge.from).push(edge.to); degrees.set(edge.to, degrees.get(edge.to) + 1);
  }
  const queue = [...ids].filter(id => degrees.get(id) === 0); let count = 0;
  for (let i = 0; i < queue.length; i++) { const id = queue[i]; count++; for (const target of next.get(id)) { degrees.set(target, degrees.get(target) - 1); if (!degrees.get(target)) queue.push(target); } }
  if (count !== ids.size) throw new Error('This link would create a cycle.');
  return true;
}

function reaches(outgoing, start, target) {
  const pending = [start];
  const seen = new Set(pending);
  while (pending.length) {
    const id = pending.pop();
    if (id === target) return true;
    for (const next of outgoing.get(id) || []) {
      if (seen.has(next)) continue;
      seen.add(next);
      pending.push(next);
    }
  }
  return false;
}

export function buildGraph(threads, histories, branches = [], references = [], favorites = {}, projectTurn = publicTurn) {
  const byId = new Map(threads.map(t => [t.id, t])); const branchMap = new Map(branches.map(b => [b.childThreadId, b]));
  const maps = new Map(); const nodes = []; const edges = []; const warnings = []; const visiting = new Set();
  const visit = thread => {
    if (maps.has(thread.id)) return maps.get(thread.id);
    if (visiting.has(thread.id)) throw new Error('Conversation ancestry contains a cycle'); visiting.add(thread.id);
    const turns = histories.get(thread.id) || []; const branch = branchMap.get(thread.id);
    const parent = byId.get(thread.forkedFromId || branch?.parentThreadId);
    const parentMap = parent ? visit(parent) : new Map(); const parentTurns = parent ? histories.get(parent.id) || [] : [];
    const mapping = new Map(); let previous = null; let prefix = true; let shared = 0;
    for (let i = 0; i < turns.length; i++) {
      const turn = turns[i];
      // Identical stable IDs in the contiguous prefix establish shared history.
      const inherited = prefix && parentTurns[i]?.id === turn.id && parentMap.has(turn.id);
      if (inherited) { mapping.set(turn.id, parentMap.get(turn.id)); previous = parentMap.get(turn.id); shared++; continue; }
      prefix = false;

      const id = nodeKey(thread.id, turn.id); mapping.set(turn.id, id);
      nodes.push({ ...projectTurn(turn), id, turnId: turn.id, threadId: thread.id, threadName: thread.name || thread.preview || 'Untitled conversation', index: i + 1, favorite: !!favorites[id], isLatest: i === turns.length - 1 });
      if (previous) edges.push({ from: previous, to: id, type: previous.startsWith(thread.id + ':') ? 'sequence' : 'branch' });
      previous = id;
    }
    if (parent && turns.length && shared === turns.length) {
      const id='pending:'+thread.id;
      nodes.push({id,threadId:thread.id,threadName:thread.name || 'New branch',pending:true,
        user:'',preview:'',index:shared,status:'pending'});
      edges.push({from:previous,to:id,type:'branch'});
    }
    if (parent && !shared) warnings.push(`The fork point for “${thread.name || thread.id}” is unknown. Showing a separate path.`);
    maps.set(thread.id, mapping); visiting.delete(thread.id); return mapping;
  };
  for (const thread of threads) visit(thread);
  assertDAG(nodes, edges);
  if (references.length) {
    const valid = new Set(nodes.filter(n => !n.pending).map(n => n.id));
    const outgoing = new Map();
    const addEdge = ({ from, to }) => {
      if (!outgoing.has(from)) outgoing.set(from, new Set());
      outgoing.get(from).add(to);
    };
    for (const edge of edges) addEdge(edge);
    for (const edge of references) {
      if (!valid.has(edge.from) || !valid.has(edge.to)) continue;
      // A new edge can only introduce a cycle if its target can reach its source.
      if (reaches(outgoing, edge.to, edge.from)) {
        warnings.push('Ignored a saved link that would create a cycle.');
        continue;
      }
      edges.push({ ...edge, type: 'reference' });
      addEdge(edge);
    }
  }
  const memberships = {};
  const threadTips = Object.fromEntries(Array.from(maps.keys(), id => [id, undefined]));
  for (const [threadId, map] of maps) {
    for (const id of map.values()) {
      (memberships[id] ||= []).push(threadId);
      threadTips[threadId] = id;
    }
  }
  const pending={};
  for(const node of nodes)if(node.pending){
    memberships[node.id]=[node.threadId];pending[node.threadId]=node.id;
  }
  return { nodes, edges, warnings, memberships, pending, threadTips };
}
