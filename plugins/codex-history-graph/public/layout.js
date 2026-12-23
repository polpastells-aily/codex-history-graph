// Each row holds one turn. Side paths are read before the main continuation
// in narrow panels. Wide views can give branches their own columns.
export function layout(graph, collapsed, width) {
  const children = new Map(graph.nodes.map(n => [n.id, []]));
  const parents = new Map();
  const branchStarts = new Set();
  for (const e of graph.edges) {
    if (e.type === 'reference') continue;
    children.get(e.from).push(e);
    parents.set(e.to, e.from);
    if (e.type === 'branch') branchStarts.add(e.to);
  }
  const positions = new Map();
  const roots = graph.nodes.filter(n => !parents.has(n.id));
  for (const root of roots) branchStarts.add(root.id);
  const stack = roots.map(n => ({ id:n.id, level:0, depth:0 })).reverse();
  const owners = new Set(graph.nodes.map(n=>n.threadId));
  const active = graph.threads.filter(t=>owners.has(t.id));
  const columns = width >= 460 && active.length > 1 && active.length <= 4 && width >= active.length*160+44;
  const span = Math.min(224, Math.max(160, (width - 44) / active.length));
  const lanes = new Map(active.map((t,i) => [t.id,i]));
  const owner = new Map(graph.nodes.map(n => [n.id,n.threadId]));
  const step = columns ? 66 : 54;
  let maxX = 0, maxY = 0;
  while (stack.length) {
    const {id, level, depth} = stack.pop();
    const x = columns ? lanes.get(owner.get(id)) * span : level * 25;
    const y = 18 + (columns ? depth * step : positions.size * step);
    const w = columns ? span - 8 : Math.min(310,Math.max(110,width - x - 42));
    positions.set(id,{x,y,w});
    maxX = Math.max(maxX,x + w);
    maxY = Math.max(maxY,y);
    if (collapsed.has(id)) continue;
    const next = children.get(id);
    // Push the main continuation first so a side branch stays next to its fork.
    for (const edge of [...next].sort((a,b) => Number(a.type === 'branch') - Number(b.type === 'branch'))) {
      stack.push({id:edge.to, level:level + Number(edge.type === 'branch'), depth:depth+1});
    }
  }
  return {positions, children, parents, branchStarts, width:maxX, height:maxY + 34, columns};
}
export function edgePath(a,b,type,columns) {
  const x=a.x+14, y=a.y+17, u=b.x+14, v=b.y+17;
  if(type==='reference') {
    const side = Math.min(x,u) - 28;
    return 'M'+x+' '+y+' C'+side+' '+y+' '+side+' '+v+' '+u+' '+v;
  }
  if (x===u) return 'M'+x+' '+(y+5)+' V'+(v-5);
  if (!columns) return 'M'+x+' '+(y+5)+' V'+(v-34)+' C'+x+' '+(v-15)+' '+u+' '+(v-24)+' '+u+' '+(v-5);
  const mid = (y+v)/2;
  return 'M'+x+' '+(y+5)+' V'+(mid-14)+' Q'+x+' '+mid+' '+(x+14)+' '+mid+' H'+(u-14)+' Q'+u+' '+mid+' '+u+' '+(mid+14)+' V'+(v-5);
}

export function titleFor(node) {
  if(node.pending)return 'Awaiting follow-up · '+node.threadName.replace(/^(?:Branch|分支) · /,'');
  if(node.label) return node.label;
  const raw = (node.user || node.preview || '').replace(/[*#`]+/g,'').trim();
  const line = raw.split('\n').find(Boolean) || '';
  const text = line.replace(/^(?:please|could you|can you|would you) +/i,'').replace(/^(能不能|能否|可以|能)?(请帮我|请|麻烦你|帮我|我想要一个|我想要|我想|你帮我)(先)?/,'').trim();
  const parts = text.split(/[，。；！？]/).map(s=>s.trim()).filter(Boolean);
  const request = parts.find(t=>/^(只要|我希望|改成|做一版|实现|支持|把.+[改做变]成)/.test(t));
  const title = request || parts.find(t=>t.length>=6) || parts[0] || line;
  return title.replace(/^(你(?=总结|验证|分析)|默认是|把(?=.+[改做变]成))/,'').replace(/(吗|吧|：)$/,'') || title || 'Turn '+node.index;
}

export function findText(node, graph) {
  const lines = node.user.split(/\r?\n/).flatMap(s=>s.split(/(?:\*\*|`+|__|\]\()/)).map(s=>s.trim()).filter(Boolean);
  const others = graph.nodes.filter(n=>n.id!==node.id && graph.memberships?.[n.id]?.some(id=>graph.memberships[node.id]?.includes(id)));
  for(const line of lines) {
    const chars = [...line];
    for(let i=0;i<chars.length;i+=10) {
      const phrase = chars.slice(i,i+36).join('');
      if(phrase.length>=4 && !others.some(n=>n.user.includes(phrase))) return phrase;
    }
  }
  return [...(lines[0] || '')].slice(0,36).join('');
}
