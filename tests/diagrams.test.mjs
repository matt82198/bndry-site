import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import seed from '../src/data/threads.json' with { type: 'json' };
import * as composer from '../src/scripts/composer.js';
import * as svg from '../src/scripts/diagram.js';

const path = seed.threads.find(t => t.id === 'path-resolution-boundary');

test('all three starter templates parse and render at both widths', () => {
  assert.deepEqual(Object.keys(composer.TEMPLATES), ['path-guard', 'egress-proxy', 'lease-worker']);
  for (const template of Object.values(composer.TEMPLATES)) {
    const parsed = composer.parseGraph(template.edges);
    assert.equal(parsed.nodes.length, 5);
    const thread = { id: 'thread-preview', ...parsed, replies: [] };
    const wide = svg.diagram(thread);
    const narrow = svg.diagram(thread, true);
    assert.notEqual(wide, narrow);
    for (const html of [wide, narrow]) {
      assert.equal(html.match(/data-node-id=/g).length, parsed.nodes.length);
      assert.equal(html.match(/marker-end=/g).length, parsed.edges.length);
    }
  }
});

test('parser rejects empty, malformed, oversized and seven-node input', () => {
  for (const input of ['', 'A -> B', '[A] -> [A]', '[ ] -> [B]', '[A] -> [B] : 1234567890123456789']) {
    assert.throws(() => composer.parseGraph(input));
  }
  assert.throws(() => composer.parseGraph('[A] -> [B]\n[C] -> [D]\n[E] -> [F]\n[F] -> [G]'), /six nodes/);
});

test('SVG ids are isolated per drawing and every edge references its own marker', () => {
  const ids = new Set();
  for (const [compact, prefix] of [[false, 'room'], [true, 'preview']]) {
    const html = svg.diagram(path, compact, prefix);
    const local = [...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]);
    assert.equal(local.length, 4);
    for (const id of local) {
      assert.ok(id.startsWith(prefix + '-'));
      assert.ok(!ids.has(id));
      ids.add(id);
    }
    const refs = [...html.matchAll(/marker-end="url\(#([^)]+)\)"/g)].map(m => m[1]);
    assert.equal(refs.length, path.edges.length);
    assert.ok(refs.some(id => id.endsWith('-risk')), 'the untrusted crossing uses the risk marker');
    for (const ref of refs) assert.ok(html.includes('<marker id="' + ref + '"'));
  }
});

test('node and edge labels stay literal in SVG and Mermaid', () => {
  const thread = { id: 'thread-a', replies: [], ...composer.parseGraph('[<img>&"] --> [B] : |<svg>') };
  const html = svg.diagram(thread);
  assert.ok(html.includes('&lt;img&gt;&amp;&quot;'));
  assert.ok(html.includes('|&lt;svg&gt;'));
  const source = svg.mermaid(thread);
  assert.match(source, /#60;img#62;#38;#34;/);
  assert.ok(source.includes('-.->|"#124;#60;svg#62;"|'));
});

test('featured IDs stay public and skip missing diagrams even when data changes order', () => {
  assert.deepEqual(svg.featuredThreads(seed).map(t => t.id),
    ['path-resolution-boundary', 'egress-allowlist', 'shell-after-edit-denial']);
  const changed = seed.threads.toReversed().map(t => t.id === path.id ? { ...t, channel: 'incident-rehearsal' }
    : t.id === 'egress-allowlist' ? { ...t, nodes: [] } : t);
  assert.deepEqual(svg.featuredThreads({ ...seed, threads: changed }).map(t => t.id), ['shell-after-edit-denial']);
});

test('selecting a node shows only its replies and links to that pin, including for empty filters', () => {
  const resolver = svg.previewSelection(path, 'resolver');
  assert.equal(resolver.href, '/channels?thread=path-resolution-boundary&node=resolver');
  assert.deepEqual(resolver.replies.map(r => r.id), ['path-r1']);
  assert.equal(resolver.replies[0].verdict, 'BOUNDARY-FIX');
  const empty = svg.previewSelection(path, 'agent');
  assert.equal(empty.replies.length, 0);
  assert.equal(empty.href, '/channels?thread=path-resolution-boundary&node=agent');
  assert.deepEqual(svg.previewSelection(path, 'missing').replies, path.replies);
});

test('the compiled Discussions page opens a public channel with a live diagram and thread links', () => {
  const discussions = readFileSync(new URL('../dist/channels/index.html', import.meta.url), 'utf8');
  assert.match(discussions, /<a [^>]*href="\/channels\?thread=path-resolution-boundary"[^>]*data-thread-id="path-resolution-boundary"/);
  assert.match(discussions, /<svg [^>]*id="diagram-svg"[^>]*>[\s\S]*?data-node-id="resolver"/);
  assert.doesNotMatch(discussions, /data-thread-id="rollback-rehearsal-notes"/, 'private rooms never appear in the built page');
});

test('every seeded reply points at a real node, and every thread uses a known tag', async () => {
  const { THREAD_TAGS, VERDICTS } = await import('../src/scripts/rules.js');
  for (const thread of seed.threads) {
    assert.ok(THREAD_TAGS.includes(thread.tag), thread.id);
    assert.ok(seed.channels.some(c => c.id === thread.channel), thread.id);
    for (const reply of thread.replies) {
      if (reply.pinNodeId) assert.ok(thread.nodes.some(n => n.id === reply.pinNodeId), reply.id);
      if (reply.verdict) assert.ok(Object.hasOwn(VERDICTS, reply.verdict), reply.id);
    }
  }
});
