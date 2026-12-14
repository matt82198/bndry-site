export const TEMPLATES = {
  'merge-train': {
    channel: 'show-your-harness',
    title: 'Multi-Agent Merge Train with Per-Item Outcome Reconciliation',
    tag: 'RFC · MERGE',
    summary: '6 parallel coding lanes push feature branches to a serialized merge queue verified by base-pinned receipts. Looking for failure modes on partial wave aborts or cross-repo ship collisions.',
    edges: [
      '[Wave Scheduler] -> [6 Worker Lanes] : disjoint claims',
      '[6 Worker Lanes] -> [Pre-Push Receipt] : ed25519 matrix',
      '[Pre-Push Receipt] -> [Cross-Family Seat] : pinned SHA',
      '[Cross-Family Seat] -> [Merge Queue] : approved',
      '[6 Worker Lanes] --> [Merge Queue] : direct push risk'
    ].join('\n'),
  },
  'mcp-sandbox': {
    channel: 'arch-critique',
    title: 'MCP Tool Sandbox behind Host Netns + Squid Egress Allowlist',
    tag: 'SECURITY RFC',
    summary: 'Untrusted agent containers call MCP tools through a strict egress allowlist and short-lived capability token. Where can DNS rebinding or direct-IP calls slip past?',
    edges: [
      '[Agent Container] -> [MCP Router] : tool JSON',
      '[MCP Router] -> [Squid Proxy] : host allowlist',
      '[Squid Proxy] -> [Private Gateway] : cap token',
      '[Agent Container] --> [169.254.169.254] : IMDS bypass?'
    ].join('\n'),
  },
  'rag-gate': {
    channel: 'hook-bypasses',
    title: 'RAG Retriever + Prompt-Injection Quarantine Boundary',
    tag: 'INJECTION CRITIQUE',
    summary: 'Separating untrusted retrieved documents from tool-calling privileges so indirect prompt injection in markdown chunks cannot trigger Bash or Edit calls.',
    edges: [
      '[User Query] -> [Vector Store] : top-k fetch',
      '[Vector Store] -> [Quarantine LLM] : untrusted text',
      '[Quarantine LLM] -> [tool.check Guard] : structured plan',
      '[tool.check Guard] -> [Execution Sandbox] : ask-by-default'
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

