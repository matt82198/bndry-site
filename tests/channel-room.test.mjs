import test from 'node:test';
import assert from 'node:assert/strict';
import seed from '../src/data/threads.json' with { type: 'json' };
import { openForum } from '../src/scripts/forum.js';
import { answers, channelList } from '../src/scripts/discussion.js';

const signing = seed.threads.find(t => t.id === 'ed25519-same-user-key');
const url = '/channels?thread=' + signing.id;
const pinned = url + '&node=home-key';

test('the active room has its own count and links even when empty', () => {
  const view = openForum(seed, storage()).view();
  const empty = { id: 'empty', name: 'empty', visibility: 'public' };
  const html = channelList([...view.channels, empty], view.threads, empty);
  assert.match(html, /<a [^>]*data-channel="empty"[^>]*aria-current="location"/);
  assert.match(html, /data-channel-count="empty">0</);
  assert.match(html, /data-channel-count="arch-critique">2</);
  assert.doesNotMatch(html, /migration-team/);
});

test('pin, verdict, code and reaction counts are rendered as literal content', () => {
  const [first] = signing.replies;
  const html = answers([{ ...first, body: '<img>', code: '</code><script>', avatar: '<svg>' }], signing.nodes);
  assert.match(html, /data-jump-node="home-key"/);
  assert.match(html, /P1-BYPASS/);
  assert.match(html, /&lt;svg&gt;/);
  assert.doesNotMatch(html, /<img>|<script>|<svg>/);
  assert.deepEqual([...html.matchAll(/data-react="(\w+)"[^>]*aria-pressed="false"[^>]*>[^<]*?(\d+)<\/button>/g)]
    .map(m => m.slice(1)), [['fire', '19'], ['target', '14'], ['test', '7']]);
});

function storage() {
  const data = new Map();
  return { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
}

// Run the browser entry point with isolated storage, native-style events and
// just the DOM operations used by the room. Re-import to simulate a reload.
let visit = 0;
async function room(path, localStorage = storage()) {
  const elements = new Map();
  const observers = new Map();
  const location = new URL(path, 'https://example.test');
  location.assign = location.replace = next => { location.href = new URL(next, location).href; };
  class Control {
    constructor(id, dataset = {}) {
      this.id = id;
      this.dataset = dataset;
      this.style = {};
      this.value = '';
      this.listeners = {};
      this.children = [];
      this.clientWidth = 650;
    }
    addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
    fire(type, target = this, key) {
      for (const fn of this.listeners[type] ?? []) fn({ target, key, preventDefault() {} });
    }
    set innerHTML(html) {
      this.html = html;
      this.children = [...html.matchAll(/data-(node-id|filter-node)="([^"]*)"/g)]
        .map(([, key, value]) => new Control('', { [key === 'node-id' ? 'nodeId' : 'filterNode']: value }));
    }
    get innerHTML() { return this.html; }
    querySelectorAll() { return this.children; }
    querySelector(key) { return get(this.id + ' ' + key); }
    closest(key) { return key === 'dialog' ? null : this; }
    setAttribute(k, v) { this[k] = v; }
    replaceChildren(...items) { this.children = items; }
    add(item) { this.children.push(item); }
    focus() { document.activeElement = this; }
    scrollTo() {}
    reset() {}
    close() { this.open = false; this.fire('close'); }
    showModal() { this.open = true; }
  }
  function get(key) {
    if (key === '#directory') return null;
    if (!elements.has(key)) elements.set(key, new Control(key.replace(/^#/, '')));
    return elements.get(key);
  }
  const canvas = get('#diagram-svg');
  canvas.parentElement = get('.viewport');
  get('[data-open="reset-local"]').dataset.open = 'reset-local';
  const doc = {
    querySelector: get,
    querySelectorAll: selector => ({
      '[data-open]': [get('[data-open="reset-local"]')],
      dialog: [get('#reset-local')],
    })[selector] ?? [],
  };
  Object.assign(globalThis, {
    document: doc, window: new Control(), location, localStorage,
    history: { replaceState: (_, __, next) => location.replace(next) },
    Option: class { constructor(label, value) { this.label = label; this.value = value; } },
    ResizeObserver: class {
      constructor(fn) { this.fn = fn; }
      observe(el) { observers.set(el, this.fn); }
    },
    FormData: class extends Map { constructor(form) { super(Object.entries(form.fields ?? {})); } },
  });
  await import('../src/scripts/workspace.js?visit=' + ++visit);
  return { get, canvas, resize: () => observers.get(canvas.parentElement)(), location };
}

test('posting and reloading the copied pin URL shows only that node, then All nodes clears it', async () => {
  const db = storage();
  const { get, location } = await room(pinned, db);
  assert.equal(get('#reply-pin-node').value, 'home-key');
  assert.equal(get('#thread-count-label').textContent, '1/3');
  const form = get('#thread-reply-form');
  form.fields = { body: 'Try rotating it.', pin: get('#reply-pin-node').value, verdict: 'ARCH-FIX', code: '<sample>' };
  form.fire('submit');
  const link = get('#copy-link').dataset.copy;
  assert.equal(link, location.origin + pinned);
  const { get: reload } = await room(link, db);
  const list = reload('#thread-replies-list');
  assert.match(list.innerHTML, /Try rotating it\./);
  assert.match(list.innerHTML, /&lt;sample&gt;/);
  assert.doesNotMatch(list.innerHTML, /r-102/);
  const filter = reload('#node-select');
  filter.value = '';
  filter.fire('change');
  assert.equal(reload('#reply-pin-node').value, '');
  assert.equal(reload('#copy-link').dataset.copy, location.origin + url);
  assert.match(list.innerHTML, /r-102/);
});

test('invalid node clears, keyboard selection and focus survive narrow redraw', async () => {
  const { get, canvas, resize, location } = await room(url + '&node=missing');
  assert.equal(get('#copy-link').dataset.copy, location.origin + url);
  const key = () => canvas.children.find(n => n.dataset.nodeId === 'home-key');
  key().focus();
  canvas.fire('keydown', key(), 'Enter');
  assert.equal(get('#node-select').value, 'home-key');
  canvas.parentElement.clientWidth = 320;
  resize();
  assert.match(canvas.viewBox, /^0 0 540 /);
  assert.equal(document.activeElement, key());
  assert.equal(key()['aria-pressed'], 'true');
  canvas.fire('keydown', key(), ' ');
  assert.equal(get('#reply-pin-node').value, '');
});

test('plain topics hide diagram and pin fields and still accept answers', async () => {
  const { get } = await room('/channels?thread=clock');
  for (const key of ['.drawing', '#node-select', '#reply-pin-node']) assert.equal(get(key).hidden, true);
  const form = get('#thread-reply-form');
  form.fields = { body: 'Use a monotonic clock.' };
  form.fire('submit');
  assert.match(get('#thread-replies-list').innerHTML, /Use a monotonic clock/);
  assert.doesNotMatch(get('#thread-replies-list').innerHTML, /data-jump-node/);
});

test('reset cancellation preserves the selected topic, confirmation returns to the same empty room', async () => {
  const db = storage();
  const app = openForum(seed, db);
  const c = app.createChannel({ name: 'empty', description: 'Examples', visibility: 'public' });
  const t = app.ask(c.id, { title: 'Timing', body: 'When?', kind: 'Theory' });
  const { get, location } = await room('/channels?thread=' + t.id, db);
  const open = get('[data-open="reset-local"]');
  open.fire('click');
  const dialog = get('#reset-local');
  assert.equal(dialog.open, true);
  dialog.querySelector('[data-cancel]').fire('click');
  assert.equal(dialog.open, false);
  assert.equal(openForum(seed, db).view().threads[0].id, t.id);
  open.fire('click');
  get('#reset-local form').fire('submit');
  assert.equal(location.search, '?channel=empty');
  const empty = await room(location.href, db);
  assert.equal(empty.get('#question').hidden, true);
  assert.equal(empty.get('#no-questions').hidden, false);
  assert.match(empty.get('#channel-links').innerHTML, /data-channel-count="empty">0</);
});

test('clicks, legend, pin menu and reply jump all select the same node', async () => {
  const { get, canvas, location } = await room(url);
  const question = get('#question');
  const pin = get('#reply-pin-node');
  const legend = get('#node-filter-bar').children;
  const target = (items, key, id) => items.find(item => item.dataset[key] === id);
  function selected(id) {
    assert.equal(pin.value, id);
    assert.equal(get('#node-select').value, id);
    assert.equal(target(legend, 'filterNode', id)['aria-pressed'], 'true');
    assert.equal(location.searchParams.get('node'), id || null);
    assert.equal(get('#copy-link').dataset.copy, location.href);
  }
  question.fire('click', target(canvas.children, 'nodeId', 'guard'));
  selected('guard');
  question.fire('click', target(legend, 'filterNode', 'worktree'));
  selected('worktree');
  assert.match(get('#thread-replies-list').innerHTML, /No answers/);
  pin.value = 'home-key';
  pin.fire('change');
  selected('home-key');
  question.fire('click', target(legend, 'filterNode', ''));
  selected('');
  const jump = get('jump');
  jump.dataset.jumpNode = 'ci-verify';
  question.fire('click', jump);
  selected('ci-verify');
  assert.equal(document.activeElement.dataset.nodeId, 'ci-verify');
});

test('reset keeps the selected seed diagram and node after removing a local answer', async () => {
  const db = storage();
  const app = openForum(seed, db);
  app.answer(signing.id, 'temporary note', 'home-key');
  const { get, location } = await room(pinned, db);
  assert.match(get('#thread-replies-list').innerHTML, /temporary note/);
  assert.match(get('#reset-title').textContent, /#arch-critique/);
  get('#reset-local form').fire('submit');
  assert.equal(location.pathname + location.search, pinned);
  const after = await room(location.href, db);
  assert.equal(after.get('#reply-pin-node').value, 'home-key');
  assert.doesNotMatch(after.get('#thread-replies-list').innerHTML, /temporary note/);
});
