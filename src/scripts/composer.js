export const TEMPLATES = {
  'path-guard': {
    tag: 'Boundary',
    title: 'Where should the path check sit?',
    summary: 'The agent names a file, a resolver finds the real target, and a policy decides. I am unsure what should happen when the resolver cannot finish, and whether anything can reach the file without passing it.',
    edges: [
      '[Agent] -> [Path resolver] : raw path',
      '[Path resolver] -> [Policy check] : real path',
      '[Policy check] -> [Approval prompt] : ask',
      '[Approval prompt] -> [File system] : approved',
      '[Agent] --> [File system] : symlink'
    ].join('\n'),
  },
  'egress-proxy': {
    tag: 'Architecture',
    title: 'Tool sandbox behind an egress allowlist',
    summary: 'Untrusted containers call tools through a router and a proxy. Where can DNS rebinding or a direct call to a private address slip past the allowlist?',
    edges: [
      '[Agent container] -> [Tool router] : tool call',
      '[Tool router] -> [Egress proxy] : allowlist',
      '[Egress proxy] -> [Private gateway] : short token',
      '[Agent container] --> [Metadata address] : direct'
    ].join('\n'),
  },
  'lease-worker': {
    tag: 'Failure Mode',
    title: 'A job runs twice after a worker restart',
    summary: 'The broker redelivers after a lease expires while the worker has already committed. Which edge should carry the idempotency key?',
    edges: [
      '[Producer] -> [Job queue] : publish',
      '[Job queue] -> [Worker] : lease 30 s',
      '[Worker] -> [Database] : commit',
      '[Worker] -> [Job queue] : ack',
      '[Worker] -> [Dead letter] : after 3 tries'
    ].join('\n'),
  },
};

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
    const error = message => { throw new Error('Line ' + (i + 1) + ' \u2014 ' + message); };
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
