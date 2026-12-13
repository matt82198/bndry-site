export function parseGraph(source) {
  const nodes = new Map();
  const edges = [];
  function node(label, risk) {
    if (!nodes.has(label)) {
      nodes.set(label, {
        id: 'n' + (nodes.size + 1), label, icon: 'box',
        sub: risk ? 'risk target' : 'system component',
      });
    }
    if (risk) nodes.get(label).sub = 'risk target';
    return nodes.get(label);
  }
  for (const [i, line] of source.split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    const match = line.trim().match(/^\[([^\]]+)\]\s*(-->|->)\s*\[([^\]]+)\](?:\s*:\s*(.*))?$/);
    const error = message => { throw new Error('Line ' + (i + 1) + ' — ' + message); };
    if (!match) error('Use [A] -> [B] : label');
    const [, a, arrow, b, label = ''] = match.map(part => part?.trim());
    if (!a || !b || a === b) error('Enter two distinct node names.');
    if (Math.max(a.length, b.length) > 22 || label.length > 18) {
      error('Use up to 22 characters per node and 18 per edge label.');
    }
    const dashed = arrow === '-->';
    const from = node(a, false).id;
    const to = node(b, dashed).id;
    if (nodes.size > 6) error('The diagram can contain up to six nodes.');
    edges.push({ from, to, label, dashed });
  }
  if (!edges.length) throw new Error('Add at least one connection.');
  return { nodes: [...nodes.values()], edges };
}

