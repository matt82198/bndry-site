import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { once } from 'node:events';
import { parse } from 'ultrahtml';
import { querySelector as find, querySelectorAll as all } from 'ultrahtml/selector';
import { validateContribution } from '../src/scripts/contributions.js';

const dist = new URL('../dist/', import.meta.url);
const studies = ['hmac-vs-ed25519', 'merkle-absence-proofs', 'jit-zero-bloat', 'ask-by-default-inversion'];
const options = {
  managedOnly: 'opt-managed-only', failBlock: 'opt-fail-block', includePlugins: 'opt-plugins',
  neverAuto: 'opt-never-auto', narrowAllow: 'opt-narrow-allow',
};
const author = { handle: '@reed42', title: 'Reproduction', note: 'Try the same input twice.' };

// Run the built scripts on the actual controls. Supply just the DOM events and properties
// the tools and the shared preview need, using Astro's HTML parser.
async function page(t, route, records = []) {
  const html = readFileSync(new URL(route + '/index.html', dist), 'utf8');
  const doc = parse(html);
  const root = find(doc, '[data-contributions]');
  assert.ok(root, 'Missing community feed on /' + route);
  const byId = id => find(doc, '#' + id);
  function attach(node) {
    const attrs = node.attributes ?? {};
    const events = new EventTarget();
    Object.assign(node, {
      ownerDocument: doc, id: attrs.id, checked: 'checked' in attrs, value: attrs.value ?? '',
      dataset: Object.fromEntries(Object.entries(attrs).filter(([k]) => k.startsWith('data-'))
        .map(([k, v]) => [k.slice(5), v])),
      querySelector: selector => find(node, selector), querySelectorAll: selector => all(node, selector),
      getAttribute: key => attrs[key], setAttribute: (key, value) => { attrs[key] = value; },
      classList: { toggle() {} }, focus() {}, scrollIntoView() {},
      addEventListener: events.addEventListener.bind(events),
      removeEventListener: events.removeEventListener.bind(events),
      dispatchEvent(event) {
        events.dispatchEvent(event);
        if (event.bubbles && node !== root) root.dispatchEvent(event);
      },
      click() { node.dispatchEvent(new Event('click')); },
      replaceChildren(...nodes) { node.children = nodes; },
    });
  }
  attach(doc);
  all(doc, '*').forEach(attach);
  doc.getElementById = byId;
  const form = find(root, 'form');
  form.elements = Object.fromEntries(all(form, '[name]').map(n => [n.attributes.name, n]));
  form.reset = () => { for (const input of Object.values(form.elements)) input.value = ''; };
  const dialog = find(root, 'dialog');
  dialog.showModal = () => { dialog.open = true; };
  dialog.close = () => { dialog.open = false; dialog.dispatchEvent(new Event('close')); };
  const template = find(root, 'template');
  template.content = { firstElementChild: { cloneNode() {
    const card = find(parse(html), '[data-contribution]');
    attach(card);
    all(card, '*').forEach(attach);
    return card;
  } } };
  const target = byId('study-target');
  if (target) target.value = find(target, 'option').value;
  const globals = { document: doc, window: new EventTarget(), location: new URL('http://localhost/' + route) };
  for (const [key, value] of Object.entries(globals)) {
    globalThis[key] = value;
    t.after(() => { delete globalThis[key]; });
  }
  t.mock.method(globalThis, 'fetch', async path => {
    const params = new URL(path, location).searchParams;
    return Response.json(records.filter(r => r.target === params.get('target') && r.kind === params.get('kind')));
  });
  for (const script of all(doc, 'script')) {
    const src = script.attributes.src;
    const url = src ? new URL(src.slice(1), dist) :
      'data:text/javascript,' + encodeURIComponent(script.children[0].value);
    await import(url + '#' + crypto.randomUUID());
  }
  await new Promise(resolve => setImmediate(resolve));
  function preview() {
    find(root, '[data-share]').click();
    for (const [key, value] of Object.entries(author)) form.elements[key].value = value;
    form.dispatchEvent(new Event('submit'));
    const snapshot = JSON.parse(find(root, '[data-review] pre').textContent);
    dialog.close();
    return snapshot;
  }
  return { doc, root, byId, preview, load: () => find(root, '[data-feed] [data-load]').click() };
}

test('each field note selects its own feed and previews the pressed scenario and receipt', async t => {
  const { root, doc, byId, preview } = await page(t, 'studies');
  const target = byId('study-target');
  assert.deepEqual(all(target, 'option').map(o => o.value), studies);
  for (const id of studies) {
    assert.ok(find(byId(id), 'a[href^="/channels?thread="]'));
    target.value = id;
    const ready = once(root, 'contributions:render');
    target.dispatchEvent(new Event('change'));
    await ready;
    assert.equal(root.dataset.target, id);
  }
  assert.equal(all(doc, '[data-scenario]').length, 4);
  assert.equal(all(doc, '[data-tamper]').length, 4);
  for (const [scenario, tamper, trace, receipt] of [
    ['shell-bypass', 'valid-ed25519', /rememberDenial/, /base_sha/],
    ['symlink-dot-escape', 'mutate-exit-code', /realTarget/, /INVALID_SIGNATURE/],
    ['interpreter-poisoning', 'unregistered-head-key', /INTERPRETER_BINS/, /base-tree keyring/],
    ['clean-exact-git', 'symmetric-hmac-forge', /git diff/, /hmac-sha256/],
  ]) {
    find(doc, `[data-scenario="${scenario}"]`).click();
    find(doc, `[data-tamper="${tamper}"]`).click();
    assert.match(byId('sim-trace').textContent, trace);
    assert.match(byId('sim-receipt-json').textContent, receipt);
    const observation = 'Trace for ' + scenario;
    byId('study-observation').value = observation;
    assert.deepEqual(preview(), { ...author, kind: 'replication', target: studies[3],
      payload: { scenario, tamper, observation } });
  }
});

test('an invalid selection cannot partially replace the active replication or preset', async t => {
  const sim = await page(t, 'studies');
  sim.byId('study-observation').value = 'Original';
  const original = sim.preview();
  for (const bad of [{ scenario: 'unknown' }, { tamper: 'unknown' }]) {
    const payload = { scenario: 'clean-exact-git', tamper: 'mutate-exit-code', observation: 'New', ...bad };
    sim.root.dispatchEvent(new CustomEvent('contribution:load', { detail: { ...original, payload } }));
    assert.deepEqual(sim.preview(), original);
  }
  const lab = await page(t, 'pricing');
  const before = lab.preview();
  for (const bad of [{ extra: true }, { neverAuto: 'false' }]) {
    const payload = { ...before.payload, failBlock: false, ...bad };
    lab.root.dispatchEvent(new CustomEvent('contribution:load', { detail: { ...before, payload } }));
    assert.deepEqual(lab.preview(), before);
  }
});

test('another reader can reload a field note and reproduce both verdicts', async t => {
  const reader = await page(t, 'studies');
  reader.byId('study-observation').value = 'A changed exit code invalidates the receipt.';
  find(reader.doc, '[data-scenario="clean-exact-git"]').click();
  find(reader.doc, '[data-tamper="mutate-exit-code"]').click();
  const entry = reader.preview();
  assert.deepEqual(entry, { ...author, kind: 'replication', target: studies[0], payload: {
    scenario: 'clean-exact-git', tamper: 'mutate-exit-code', observation: reader.byId('study-observation').value,
  } });
  assert.throws(() => validateContribution({ ...entry, payload: { ...entry.payload, scenario: 'unknown' } }));
  const next = await page(t, 'studies', [{ ...entry, id: 'saved', createdAt: new Date().toISOString() }]);
  next.load();
  assert.equal(next.byId('sim-decision-pill').textContent, 'PASS (NEXT)');
  assert.equal(next.byId('sim-verdict-pill').textContent, 'EXIT 1 · INVALID');
  assert.match(next.byId('sim-trace').textContent, /git diff/);
  assert.match(next.byId('sim-receipt-json').textContent, /INVALID_SIGNATURE/);
  for (const key of ['scenario', 'tamper']) {
    assert.deepEqual(all(next.doc, `[data-${key}][aria-pressed="true"]`).map(b => b.dataset[key]), [entry.payload[key]]);
  }
  assert.deepEqual(next.preview(), entry);
});

test('all 32 presets round-trip through the checkboxes, preview, JSON and copy button', async t => {
  const { root, preview, byId } = await page(t, 'pricing');
  for (let i = 0; i < 32; i++) {
    const payload = Object.fromEntries(Object.keys(options).map((key, bit) => [key, !!(i & (1 << bit))]));
    const entry = { ...author, kind: 'preset', target: 'managed-settings', payload };
    root.dispatchEvent(new CustomEvent('contribution:load', { detail: entry }));
    for (const [key, id] of Object.entries(options)) assert.equal(byId(id).checked, payload[key]);
    const json = byId('cfg-output').textContent;
    assert.equal(byId('cfg-copy-btn').getAttribute('data-copy'), json);
    const config = JSON.parse(json);
    assert.equal(config.allowManagedHooksOnly, payload.managedOnly);
    assert.equal(config.hooks.defaultPolicy.onFailure, payload.failBlock ? 'block' : 'ask');
    assert.equal(Object.keys(config.enabledPlugins ?? {}).length, payload.includePlugins ? 3 : 0);
    assert.equal(config.permissions.ask.length, payload.neverAuto ? 5 : 0);
    assert.equal(config.permissions.deny.length, payload.neverAuto ? 5 : 0);
    assert.deepEqual(config.permissions.allow, payload.narrowAllow
      ? ['Bash(git status)', 'Bash(git diff)', 'Bash(npm test)'] : []);
    assert.deepEqual(preview(), entry);
    assert.throws(() => validateContribution({ ...entry, payload: { ...payload, extra: false } }));
  }
});

test('a loaded preset can be edited and shared as a new example without changing the original', async t => {
  const payload = Object.fromEntries(Object.keys(options).map(key => [key, false]));
  const saved = { ...author, handle: '@visitor', kind: 'preset', target: 'managed-settings', payload,
    id: 'original', createdAt: new Date().toISOString() };
  const { load, byId, preview } = await page(t, 'pricing', [saved]);
  load();
  const checkbox = byId('opt-plugins');
  assert.equal(checkbox.checked, false);
  checkbox.checked = true;
  checkbox.dispatchEvent(new Event('change'));
  const json = byId('cfg-output').textContent;
  assert.equal(JSON.parse(json).enabledPlugins['maps@hook-guidance'], true);
  assert.equal(byId('cfg-copy-btn').getAttribute('data-copy'), json);
  assert.deepEqual(preview(), { ...author, kind: 'preset', target: 'managed-settings',
    payload: { ...payload, includePlugins: true } });
  load();
  assert.equal(checkbox.checked, false);
});
