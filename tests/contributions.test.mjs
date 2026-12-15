import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const vector = {
  kind: 'vector', target: 'mbt:v2', handle: 'River_77', title: 'Untouched path',
  note: '<img src=x onerror=alert(1)>', payload: { query: '.git/hooks/pre-push', expected: 'absence' },
};
const pack = { ...vector, kind: 'pack', target: 'plane-1',
  payload: { slug: 'check-path', before: 'allowed', after: 'blocked', latencyMs: 4.99, hosts: [] } };
const replication = { ...vector, kind: 'replication', target: 'hmac-vs-ed25519',
  payload: { scenario: 'clean-exact-git', tamper: 'mutate-exit-code', observation: 'Rejected' } };
const preset = { ...vector, kind: 'preset', target: 'managed-settings',
  payload: { managedOnly: true, failBlock: true, includePlugins: false, neverAuto: false, narrowAllow: true } };

async function service(t, database = ':memory:') {
  const { createContributionsHandler } = await import('../server/contributions.mjs');
  const handler = createContributionsHandler({ database });
  const server = createServer(handler).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const endpoint = origin + '/api/contributions';
  async function close() {
    if (!server.listening) return;
    await new Promise(resolve => server.close(resolve));
    handler.close();
  }
  t.after(close);
  const post = (input, headers) => fetch(endpoint, { method: 'POST',
    headers: { 'Content-Type': 'application/json', origin, ...headers }, body: JSON.stringify(input) });
  return { origin, endpoint, post, close };
}

function profile(t, origin) {
  const nativeFetch = globalThis.fetch;
  const requests = [];
  t.mock.method(globalThis, 'fetch', (path, options) => {
    requests.push({ path, ...options });
    assert.equal(options.credentials, 'omit');
    return nativeFetch(new URL(path, origin), options);
  });
  return requests;
}

test('an attributed example survives a restart and is reusable by another profile', async t => {
  mkdirSync('.astro', { recursive: true });
  const dir = mkdtempSync(join('.astro', 'contributions-'));
  const database = join(dir, 'test.sqlite');
  let active;
  try {
    active = await service(t, database);
    const { submit, list } = await import('../src/scripts/contributions.js');
    const sent = profile(t, active.origin);
    const saved = await submit(vector);
    assert.ok(saved.id);
    assert.equal(new Date(saved.createdAt).toISOString(), saved.createdAt);
    assert.deepEqual(saved, { ...vector, handle: '@river_77', id: saved.id, createdAt: saved.createdAt });
    assert.deepEqual(JSON.parse(sent[0].body), { ...vector, handle: saved.handle });
    await active.close();
    t.mock.restoreAll();
    active = await service(t, database);
    profile(t, active.origin);
    assert.deepEqual(await list('vector', 'mbt:v2'), [saved]);
    assert.deepEqual(await submit({ ...vector, payload: { expected: 'absence', query: vector.payload.query } }), saved);
    assert.deepEqual(await list('vector', 'mbt:v2'), [saved]);
  } finally {
    await active?.close();
    rmSync(dir, { recursive: true });
  }
});

test('each tool round-trips only its own target, newest first', async t => {
  const api = await service(t);
  const { submit, list } = await import('../src/scripts/contributions.js');
  profile(t, api.origin);
  for (const entry of [pack, vector, replication, preset]) {
    const record = await submit(entry);
    assert.deepEqual(record.payload, entry.payload);
    assert.deepEqual(await list(entry.kind, entry.target), [record]);
  }
  assert.deepEqual(await list('pack', 'plane-2'), []);
  assert.deepEqual(await list('replication', 'jit-zero-bloat'), []);
  await submit({ ...pack, title: 'Another example' });
  assert.deepEqual((await list('pack', pack.target)).map(r => r.title), ['Another example', pack.title]);
});

test('invalid fields, private metadata and malformed tool values fail before fetch and at the API', async t => {
  const { post, endpoint } = await service(t);
  const { submit, list } = await import('../src/scripts/contributions.js');
  const invalid = [
    null, { ...vector, kind: 'thread' }, { ...vector, target: 'private' },
    { ...vector, invites: [] }, { ...vector, handle: 'mail@example.com' }, { ...vector, title: ' ' },
    { ...vector, title: 'v'.repeat(161) }, { ...vector, note: 'v'.repeat(2001) },
    { ...vector, payload: { ...vector.payload, query: 3 } },
    { ...vector, payload: { ...vector.payload, expected: 'maybe' } },
    { ...vector, payload: { ...vector.payload, channelId: 'secret' } },
    { ...pack, target: 'all' }, ...[5, -1, '2', null].map(latencyMs => ({ ...pack, payload: { ...pack.payload, latencyMs } })),
    { ...pack, payload: { ...pack.payload, hosts: ['example.org'] } },
    { ...pack, payload: { ...pack.payload, before: '' } }, { ...pack, payload: { ...pack.payload, slug: '../x' } },
    { ...replication, payload: { ...replication.payload, scenario: 'unknown' } },
    { ...replication, payload: { ...replication.payload, tamper: 'unknown' } },
    { ...preset, payload: { ...preset.payload, unknown: true } },
    { ...preset, payload: { ...preset.payload, failBlock: 1 } }, { ...preset, payload: {} },
  ];
  const fetchSpy = t.mock.method(globalThis, 'fetch', () => { throw Error('Unexpected fetch'); });
  for (const data of invalid) await assert.rejects(submit(data));
  await assert.rejects(list('vector', 'private'));
  assert.equal(fetchSpy.mock.callCount(), 0);
  t.mock.restoreAll();
  for (const data of invalid) assert.equal((await post(data)).status, 400, JSON.stringify(data));
  assert.equal((await fetch(endpoint + '?kind=pack&target=all')).status, 400);
  assert.equal((await post({ ...vector, note: 'x'.repeat(40000) })).status, 413);
  assert.equal((await post(vector, { origin: 'https://other.example' })).status, 403);
  assert.equal((await post(vector, { 'content-type': 'text/plain' })).status, 415);
  assert.deepEqual(await (await fetch(endpoint + '?kind=vector&target=mbt:v2')).json(), []);
});

test('retries do not duplicate records or exhaust the write budget, changing handle cannot bypass it', async t => {
  const { post } = await service(t);
  const first = await post(vector);
  assert.equal(first.status, 201);
  const record = await first.json();
  for (let i = 0; i < 12; i++) assert.deepEqual(await (await post(vector)).json(), record);
  for (let i = 1; i < 10; i++) assert.equal((await post({ ...vector, handle: 'p' + i })).status, 201);
  const limited = await post(pack, { 'x-forwarded-for': '10.0.0.4' });
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get('retry-after')) > 0);
});

test('unavailable SQLite and a static fallback never acknowledge a local save', async t => {
  const api = await service(t, process.cwd());
  assert.equal((await api.post(vector)).status, 503);
  const { submit, list } = await import('../src/scripts/contributions.js');
  profile(t, api.origin);
  await assert.rejects(submit(vector));
  await assert.rejects(list('vector', 'mbt:v2'));
  t.mock.restoreAll();
  t.mock.method(globalThis, 'fetch', async () => Response.json({ ...vector }));
  await assert.rejects(submit(vector));
});

// Exercise the component controller with the real dialogs helper, including its reset on close.
function dialogFixture() {
  const doc = {};
  function element() {
    const children = new Map();
    return Object.assign(new EventTarget(), {
      dataset: {}, ownerDocument: doc,
      querySelector(key) {
        if (!children.has(key)) children.set(key, element());
        return children.get(key);
      },
      focus() { doc.activeElement = this; },
      click() { this.dispatchEvent(new Event('click')); },
      setAttribute(key, value) { this[key] = value; },
      replaceChildren(...nodes) { this.children = nodes; },
    });
  }
  const root = element();
  root.dataset = { kind: vector.kind, target: vector.target };
  const find = key => root.querySelector(key);
  const dialog = find('dialog');
  const form = find('form');
  form.elements = { handle: element(), title: element(), note: element() };
  form.reset = () => {
    if (!form.dispatchEvent(new Event('reset', { cancelable: true }))) return;
    for (const input of Object.values(form.elements)) input.value = '';
  };
  dialog.querySelector = find;
  doc.querySelectorAll = key => key === 'dialog' ? [dialog] : [];
  dialog.showModal = () => { dialog.open = true; form.elements.handle.focus(); };
  dialog.close = () => { dialog.open = false; dialog.dispatchEvent(new Event('close')); };
  find('[data-example]').content = { firstElementChild: { cloneNode: element } };
  return { root, find, form, dialog, doc };
}

test('preview, failed publish, Escape, retry and load reuse the reviewed snapshot as literal text', async t => {
  const { wireContributions } = await import('../src/scripts/contributions.js');
  const { root, find, form, dialog, doc } = dialogFixture();
  const share = find('[data-share]');
  const writes = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (!options.body) return Response.json([]);
    writes.push(JSON.parse(options.body));
    if (writes.length === 1) return new Response(null, { status: 503 });
    return Response.json({ ...writes[0], id: 'one', createdAt: new Date().toISOString() });
  });
  const tool = { ...vector.payload };
  const ready = once(root, 'contributions:render');
  const controller = wireContributions(root, () => tool);
  assert.equal(wireContributions(root, () => null), controller);
  await ready;
  share.click();
  assert.equal(doc.activeElement, form.elements.handle);
  for (const [key, input] of Object.entries(form.elements)) input.value = vector[key];
  form.reset(); // Delayed reset from the previous close must not erase new typing.
  assert.equal(form.elements.handle.value, vector.handle);
  form.dispatchEvent(new Event('submit'));
  const preview = JSON.parse(find('[data-review]').querySelector('pre').textContent);
  assert.deepEqual(preview, { ...vector, handle: '@river_77' });
  assert.equal(writes.length, 0);
  tool.query = 'different';
  form.dispatchEvent(new Event('submit'));
  await new Promise(resolve => setImmediate(resolve));
  assert.match(find('output').textContent, /retry/i);
  assert.equal(find('[data-feed]').children.length, 0);
  dialog.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' }));
  assert.equal(dialog.open, false);
  assert.equal(doc.activeElement, share);
  share.click();
  assert.equal(find('[data-fields]').disabled, true, 'hidden required fields must not block Retry');
  const published = once(root, 'contributions:render');
  form.dispatchEvent(new Event('submit'));
  const [event] = await published;
  assert.deepEqual(writes, [preview, preview]);
  const [card] = find('[data-feed]').children;
  assert.equal(card.querySelector('[data-note]').textContent, vector.note);
  const load = once(card, 'contribution:load');
  card.querySelector('[data-load]').click();
  const [action] = await load;
  assert.equal(action.bubbles, true);
  assert.deepEqual(action.detail, event.detail[0]);
  assert.deepEqual(action.detail.payload, vector.payload);
});

test('switching planes ignores a stale feed response and rejects unknown targets', async t => {
  const { wireContributions } = await import('../src/scripts/contributions.js');
  const { root, find } = dialogFixture();
  root.dataset = { kind: pack.kind, target: pack.target };
  const slow = Promise.withResolvers();
  const row = { ...pack, id: 'first', createdAt: new Date().toISOString() };
  t.mock.method(globalThis, 'fetch', async url => url.includes('plane-1')
    ? slow.promise : Response.json([{ ...row, id: 'second', target: 'plane-2' }]));
  const controller = wireContributions(root, () => pack.payload);
  await controller.setTarget('plane-2');
  slow.resolve(Response.json([row]));
  await new Promise(resolve => setImmediate(resolve));
  assert.throws(() => controller.setTarget('all'));
  assert.equal(find('[data-current-target]').textContent, 'plane-2');
  assert.deepEqual(find('[data-feed]').children.map(card => card.dataset.recordId), ['second']);
});
