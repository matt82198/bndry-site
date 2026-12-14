import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import seed from '../src/data/threads.json' with { type: 'json' };
import * as composer from '../src/scripts/composer.js';
import * as svg from '../src/scripts/diagram.js';
import { openForum, storageKey } from '../src/scripts/forum.js';

const signing = seed.threads.find(t => t.id === 'ed25519-same-user-key');
const fields = { title: 'Trace?', body: 'Where is the delay?', kind: 'R&D' };
const graph = composer.parseGraph('[Client] -> [Queue] : submit');
const find = (app, id) => app.view().threads.find(t => t.id === id);
function memory() {
  const items = new Map();
  return { getItem: k => items.get(k) ?? null, setItem: (k, v) => items.set(k, v) };
}

test('all three historical templates parse and render at both widths', () => {
  assert.deepEqual(Object.keys(composer.TEMPLATES), ['merge-train', 'mcp-sandbox', 'rag-gate']);
  for (const template of Object.values(composer.TEMPLATES)) {
    const parsed = composer.parseGraph(template.edges);
    assert.equal(parsed.nodes.length, 5);
    const thread = { id: 'custom-preview', ...parsed, replies: [] };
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
  for (const [compact, prefix] of [[false, 'home'], [true, 'preview']]) {
    const html = svg.diagram(signing, compact, prefix);
    const local = [...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]);
    assert.equal(local.length, 4);
    for (const id of local) {
      assert.ok(id.startsWith(prefix + '-'));
      assert.ok(!ids.has(id));
      ids.add(id);
    }
    const refs = [...html.matchAll(/marker-end="url\(#([^)]+)\)"/g)].map(m => m[1]);
    assert.equal(refs.length, signing.edges.length);
    assert.ok(refs.some(id => id.endsWith('-risk')));
    for (const ref of refs) assert.ok(html.includes('<marker id="' + ref + '"'));
  }
});

test('node and edge labels stay literal in SVG and Mermaid', () => {
  const thread = { id: 'custom-a', replies: [], ...composer.parseGraph('[<img>&"] --> [B] : |<svg>') };
  const html = svg.diagram(thread);
  assert.ok(html.includes('&lt;img&gt;&amp;&quot;'));
  assert.ok(html.includes('|&lt;svg&gt;'));
  const source = svg.mermaid(thread);
  assert.match(source, /#60;img#62;#38;#34;/);
  assert.ok(source.includes('-.->|"#124;#60;svg#62;"|'));
});

test('featured IDs stay public and skip missing diagrams even when data changes order', () => {
  assert.deepEqual(svg.featuredThreads(seed).map(t => t.id),
    [signing.id, 'mcp-egress-sandbox', 'shell-bypass-inversion']);
  const changed = seed.threads.toReversed().map(t => t.id === signing.id ? { ...t, channel: 'render-lab' }
    : t.id === 'mcp-egress-sandbox' ? { ...t, nodes: [] } : t);
  assert.deepEqual(svg.featuredThreads({ ...seed, threads: changed }).map(t => t.id), ['shell-bypass-inversion']);
});

test('signing key selects only its critique and links to that pin, including for empty filters', () => {
  const key = svg.previewSelection(signing, 'home-key');
  assert.equal(key.href, '/channels?thread=ed25519-same-user-key&node=home-key');
  assert.deepEqual(key.replies.map(r => r.id), ['r-101']);
  assert.equal(key.replies[0].verdict, 'P1-BYPASS');
  assert.equal(key.replies[0].avatar, 'MS');
  assert.equal(key.replies[0].role, 'security arch');
  assert.equal(signing.nodes.find(n => n.id === 'home-key').tone, 'crimson');
  const empty = svg.previewSelection(signing, 'worktree');
  assert.equal(empty.replies.length, 0);
  assert.equal(empty.href, '/channels?thread=ed25519-same-user-key&node=worktree');
  assert.deepEqual(svg.previewSelection(signing, 'missing').replies, signing.replies);
});

test('compiled directory contains an active public diagram and normal question links', () => {
  const home = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
  assert.match(home, /<a [^>]*data-home-thread="double-delivery"[^>]*href="\/channels\?thread=double-delivery"/);
  assert.match(home, /<svg [^>]*id="home-diagram-svg"[^>]*>[\s\S]*?data-node-id="home-key"/);
  assert.doesNotMatch(home, /data-home-thread="(?:frames|cutover)"/);
});

test('only a graph gets a pinned READY welcome and only a human answer closes either question', () => {
  const storage = memory();
  const app = openForum(seed, storage);
  const plain = app.ask('systems', fields);
  const topic = app.ask('systems', fields, graph);
  assert.deepEqual(plain.replies, []);
  assert.equal(plain.status, 'Open');
  const saved = find(openForum(seed, storage), topic.id);
  assert.equal(saved.status, 'Open');
  assert.equal(saved.replies.length, 1);
  assert.equal(saved.replies[0].author, '@acr-bot');
  assert.equal(saved.replies[0].verdict, 'READY');
  assert.equal(saved.replies[0].pinNodeId, 'n1');
  assert.throws(() => app.answer(topic.id, 'test', 'bad'));
  assert.throws(() => app.answer(topic.id, 'test', 'n1', { verdict: 'READY' }));
  app.answer(topic.id, 'Use a timer', 'n2', { verdict: 'BENCHMARK', code: 'time()' });
  app.answer(plain.id, 'Measure it.');
  const reload = openForum(seed, storage);
  assert.equal(find(reload, plain.id).status, 'Answered');
  const answered = find(reload, topic.id);
  assert.equal(answered.status, 'Answered');
  assert.equal(answered.replies[1].pinLabel, 'Queue');
  assert.equal(answered.replies[1].verdictTone, 'cyan');
  assert.equal(answered.replies[1].code, 'time()');
});

test('per-user reactions undo across reload over immutable seed counts', () => {
  const storage = memory();
  let app = openForum(seed, storage);
  const first = () => find(app, signing.id).replies[0];
  const toggle = () => app.toggleReaction(signing.id, 'r-101', 'fire');
  toggle();
  app = openForum(seed, storage);
  assert.equal(first().reacted.fire, true);
  assert.deepEqual(first().reactions, { fire: 20, target: 14, test: 7 });
  app.switchUser('@leo');
  assert.equal(first().reacted.fire, false);
  toggle();
  assert.equal(first().reactions.fire, 21);
  app.switchUser('@mira');
  toggle();
  app = openForum(seed, storage);
  assert.equal(first().reacted.fire, false);
  assert.equal(first().reactions.fire, 20);
  assert.equal(signing.replies[0].reactions.fire, 19);
  assert.throws(() => app.toggleReaction(signing.id, 'r-101', 'unknown'));
  assert.throws(() => app.toggleReaction(signing.id, 'r-201', 'fire'));
});

test('old v1 and separate v2 replies without IDs keep stable reaction targets', () => {
  for (const legacy of [true, false]) {
    const storage = memory();
    const topic = { ...signing, id: 'custom-old', replies: [] };
    const reply = { author: '@leo', body: 'Legacy answer' };
    if (legacy) {
      storage.setItem('bndry_v2_custom_threads', JSON.stringify([topic]));
      storage.setItem('bndry_v2_replies', JSON.stringify({ [topic.id]: [reply] }));
    } else {
      storage.setItem(storageKey, JSON.stringify({ currentUser: '@mira', channels: [], invites: [],
        threads: [topic], answers: [{ ...reply, thread: topic.id }] }));
    }
    const app = openForum(seed, storage);
    const { id } = find(app, topic.id).replies[0];
    assert.ok(id);
    app.toggleReaction(topic.id, id, 'test');
    const saved = find(openForum(seed, storage), topic.id).replies[0];
    assert.equal(saved.id, id);
    assert.equal(saved.body, reply.body);
    assert.equal(saved.reactions.test, 1);
  }
});

test('private channels reject question, answer, reaction and reset writes by nonmembers', () => {
  const storage = memory();
  const app = openForum(seed, storage);
  const topic = app.ask('render-lab', fields, graph);
  app.switchUser('@leo');
  const before = storage.getItem(storageKey);
  assert.throws(() => app.ask('render-lab', fields, graph), /Channel unavailable/);
  assert.throws(() => app.answer(topic.id, 'wrong room'), /Question unavailable/);
  assert.throws(() => app.toggleReaction(topic.id, topic.replies[0].id, 'fire'), /Question unavailable/);
  assert.throws(() => app.resetLocal('render-lab'), /Channel unavailable/);
  assert.equal(storage.getItem(storageKey), before);
});

test('a stale tab cannot reset a private room after another tab switches users', () => {
  const storage = memory();
  const earlier = openForum(seed, storage);
  const topic = earlier.ask('render-lab', fields, graph);
  const current = openForum(seed, storage);
  current.switchUser('@leo');
  assert.throws(() => earlier.resetLocal('render-lab'), /reload/i);
  assert.throws(() => earlier.answer(topic.id, 'stale'), /reload/i);
  assert.equal(openForum(seed, storage).view().currentUser, '@leo');
  current.switchUser('@mira');
  assert.equal(find(current, topic.id).replies.length, 1);
});

test('reset returns a seed question to its original status, counts and pins', () => {
  const storage = memory();
  const app = openForum(seed, storage);
  const id = 'mcp-egress-sandbox';
  const before = find(app, id);
  app.answer(id, 'Check the gateway.', 'gateway');
  app.toggleReaction(id, 'r-201', 'target');
  assert.equal(find(app, id).status, 'Answered');
  app.resetLocal(before.channel);
  assert.deepEqual(find(openForum(seed, storage), id), before);
});

test('reset is scoped to one author and room, preserving shared conversations and unrelated storage', () => {
  const storage = memory();
  storage.setItem('bndry_v2_replies', '{}');
  storage.setItem('public-contributions', 'unrelated');
  const app = openForum(seed, storage);
  app.invite('render-lab', '@leo');
  const shared = app.ask('render-lab', fields, graph);
  const solo = app.ask('render-lab', fields, graph);
  const elsewhere = app.ask('systems', fields);
  app.answer(shared.id, 'mine');
  app.answer(elsewhere.id, 'stay');
  app.toggleReaction(signing.id, 'r-101', 'fire');
  app.switchUser('@leo');
  const other = app.answer(shared.id, 'theirs');
  app.toggleReaction(shared.id, other.id, 'fire');
  app.switchUser('@mira');
  app.toggleReaction(shared.id, other.id, 'fire');
  app.resetLocal('render-lab');
  const reload = openForum(seed, storage);
  assert.equal(find(reload, solo.id), undefined);
  assert.equal(find(reload, elsewhere.id).replies[0].body, 'stay');
  assert.equal(find(reload, signing.id).replies[0].reactions.fire, 20);
  const kept = find(reload, shared.id);
  assert.deepEqual(kept.replies.map(r => r.author), ['@acr-bot', '@leo']);
  assert.equal(kept.replies[1].reactions.fire, 1);
  assert.equal(kept.replies[1].reacted.fire, false);
  reload.switchUser('@leo');
  assert.equal(find(reload, shared.id).replies[1].reacted.fire, true);
  assert.equal(storage.getItem('bndry_v2_replies'), '{}');
  assert.equal(storage.getItem('public-contributions'), 'unrelated');
});

test('failed reset and reaction writes leave the view and saved snapshot intact', () => {
  const storage = memory();
  const app = openForum(seed, storage);
  app.ask(signing.channel, fields, graph);
  app.toggleReaction(signing.id, 'r-101', 'target');
  const before = app.view();
  storage.setItem = () => { throw Error('full'); };
  assert.throws(() => app.resetLocal(signing.channel), /Could not save/);
  assert.throws(() => app.toggleReaction(signing.id, 'r-101', 'target'), /Could not save/);
  assert.deepEqual(app.view(), before);
  assert.deepEqual(openForum(seed, storage).view(), before);
});
