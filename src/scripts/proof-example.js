const MANIFEST = [
  { key: '.claude/CLAUDE.md', value_hash: '2a9f4b18e7c30d6a54f218c9b0e4a1d7f63b8c2e9014d7a5b3c6e8f1024a9d31' },
  { key: 'README.md', value_hash: '6c1e8d42a5b9f037e2d14c8a7b90f3e61d2a4c8b9e0f1a2b3c4d5e6f708192a3' },
  { key: 'plugins/permissions/hooks/register.js', value_hash: '680c3bd6d5094535c22e09d86466e32537dfa7de9a12b4c5d6e7f8091a2b3c4d' },
  { key: 'src/auth/login.ts', value_hash: '9d4e7f12a3b5c6d8e9f0123456789abcdef0123456789abcdef0123456789abc' },
  { key: 'tests/test_verify_receipt.py', value_hash: '4b8c2a1e9f0d7c6b5a4e3d2c1b0a9f8e7d6c5b4a3f2e1d0c9b8a7f6e5d4c3b2a' },
  { key: 'tools/verify_receipt.py', value_hash: 'f1e2d3c4b5a69788796a5b4c3d2e1f00112233445566778899aabbccddeeff00' }
].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));

const enc = new TextEncoder();

function u64be(n) {
  const buf = new Uint8Array(8);
  let v = BigInt(n);
  for (let i = 7; i >= 0; i--) {
    buf[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  return buf;
}

function concatBytes(parts) {
  const total = parts.reduce((acc, p) => acc + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

function frameParts(parts) {
  const chunks = [u64be(parts.length)];
  for (const p of parts) {
    chunks.push(u64be(p.length), p);
  }
  return concatBytes(chunks);
}

async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

async function hashLeaf(key, valueHash) {
  const prefix = enc.encode('mbt:v2:leaf\x00');
  return sha256Hex(concatBytes([prefix, frameParts([enc.encode(key), enc.encode(valueHash)])]));
}

async function hashInternal(childHashes) {
  const prefix = enc.encode('mbt:v2:internal\x00');
  return sha256Hex(concatBytes([prefix, frameParts(childHashes.map((h) => enc.encode(h)))]));
}

async function hashRoot(nodeHash, fanout = 30, minSize = 7, maxSize = 53) {
  const prefix = enc.encode('mbt:v2:root\x00');
  return sha256Hex(concatBytes([
    prefix,
    frameParts([u64be(fanout), u64be(minSize), u64be(maxSize), enc.encode(nodeHash)])
  ]));
}

async function buildManifest() {
  const leaves = [];
  for (const item of MANIFEST) {
    const leafHash = await hashLeaf(item.key, item.value_hash);
    leaves.push({ ...item, leafHash });
  }
  const internalHash = await hashInternal(leaves.map((l) => l.leafHash));
  const rootHash = await hashRoot(internalHash);

  const root = { domain_version: 'mbt:v2', fanout: 30, min_size: 7, max_size: 53,
    leaf_count: leaves.length, root: rootHash };
  const manifest = leaves.map((l, idx) => `[${idx}] ${l.key}\n    leaf=${l.leafHash.slice(0, 32)}...`).join('\n');
  return { leaves, root, manifest };
}

// Only the query and expectation come from a visitor. Compute the fixed tree once.
let tree;
export async function replayProof({ query, expected }) {
  const { leaves, root, manifest } = await (tree ??= buildManifest());
  const exactIdx = leaves.findIndex(l => l.key === query);
  const observed = exactIdx >= 0 ? 'inclusion' : 'absence';
  let trace;
  if (exactIdx >= 0) {
    const hit = leaves[exactIdx];
    trace = {
      operation: 'prove',
      key: hit.key,
      value_hash: hit.value_hash,
      leaf_index: exactIdx,
      leaf_digest: hit.leafHash,
      sibling_count: leaves.length - 1,
    };
  } else {
    let insertIdx = leaves.findIndex(l => l.key > query);
    if (insertIdx === -1) insertIdx = leaves.length;
    const pred = leaves[insertIdx - 1];
    const succ = leaves[insertIdx];
    trace = {
      operation: 'prove_absence',
      target_key: query,
      ordering_invariant: `${pred ? pred.key : '-INF'} < ${query} < ${succ ? succ.key : '+INF'}`,
      predecessor_witness: pred ? { key: pred.key, leaf_index: insertIdx - 1, leaf_digest: pred.leafHash } : null,
      successor_witness: succ ? { key: succ.key, leaf_index: insertIdx, leaf_digest: succ.leafHash } : null,
    };
  }
  return { root, manifest, trace, observed, matches: observed === expected };
}
