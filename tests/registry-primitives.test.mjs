import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { createContributionsHandler } from '../server/contributions.mjs';
import { list, submit, validateContribution } from '../src/scripts/contributions.js';

const page = route => readFileSync(new URL('../dist/' + route + '/index.html', import.meta.url), 'utf8');
const author = { handle: 'juniper', title: 'Reproduction', note: 'Try the same input twice.' };
const pack = { slug: 'local-only', before: 'Allowed', after: 'Asked', latencyMs: 4.999, hosts: [] };

test('registry accepts an empty host list and a runtime strictly below 5 ms', () => {
  const validate = payload => validateContribution({ ...author, kind: 'pack', target: 'plane-2', payload });
  assert.deepEqual(validate(pack).payload, pack);
  assert.throws(() => validate({ ...pack, hosts: ['example.org'] }), /Hosts/);
  assert.throws(() => validate({ ...pack, latencyMs: 5 }), /less than 5/);
  assert.equal(validate({ ...pack, latencyMs: 0 }).payload.latencyMs, 0);
});

test('registry filters newly rendered proposals without counting them as verified', () => {
  const html = page('hub');
  function element(attrs = {}) {
    return Object.assign(new EventTarget(), {
      style: {}, classList: { toggle() {} },
      getAttribute: name => attrs[name],
      setAttribute: (name, value) => { attrs[name] = value; },
    });
  }
  const buttons = ['all', 'plane-1', 'plane-2', 'plane-3'].map(plane => element({ 'data-filter-plane': plane }));
  const catalog = [...html.matchAll(/<article\b[^>]*data-pkg-id[^>]*>/g)].map(([tag]) =>
    element(Object.fromEntries([...tag.matchAll(/(data-[\w-]+)="([^"]*)"/g)].map(([, k, v]) => [k, v]))));
  assert.equal(catalog.length, 6);
  const proposals = [];
  const ids = { 'hub-search': element(), 'hub-count': element(), 'proposal-count': element() };
  const community = element();
  const document = {
    getElementById: id => ids[id],
    querySelector: selector => selector === '[data-contributions]' ? community : null,
    querySelectorAll: selector => ({
      '[data-pkg-id]': catalog, '[data-filter-plane]': buttons, '[data-contribution]': [...proposals],
    })[selector],
  };
  // Each querySelectorAll returns a snapshot, including only cards rendered so far.
  for (const [, js] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) runInNewContext(js, { document });
  buttons[2].dispatchEvent(new Event('click'));
  assert.deepEqual(buttons.map(b => b.getAttribute('aria-pressed')), ['false', 'false', 'true', 'false']);
  ids['hub-search'].value = '  REALPATH ';
  ids['hub-search'].dispatchEvent(new Event('input'));
  assert.equal(ids['hub-count'].textContent, 'Showing 1 of 6 verified packages');
  const add = (plane, textContent) => Object.assign(element({ 'data-plane': plane }), { textContent });
  proposals.push(add('plane-1', 'Realpath'), add('plane-2', 'realpath'), add('plane-2', 'other'));
  community.dispatchEvent(new Event('contributions:render'));
  assert.deepEqual(proposals.map(p => p.hidden), [true, false, true]);
  assert.equal(ids['proposal-count'].textContent, '1 unverified proposal');
  assert.equal(ids['hub-count'].textContent, 'Showing 1 of 6 verified packages');
  buttons[0].dispatchEvent(new Event('click'));
  assert.deepEqual(proposals.map(p => p.hidden), [false, false, true]);
  proposals.push(add('plane-3', 'Another example'));
  community.dispatchEvent(new Event('registry:updated'));
  assert.equal(proposals.at(-1).hidden, true);
  assert.equal(ids['proposal-count'].textContent, '2 unverified proposals');
  ids['hub-search'].value = '';
  ids['hub-search'].dispatchEvent(new Event('input'));
  assert.equal(ids['hub-count'].textContent, 'Showing 6 of 6 verified packages');
  assert.equal(ids['proposal-count'].textContent, '4 unverified proposals');
  assert.ok(proposals.every(p => !p.hidden));
});

const proof = () => import('../src/scripts/proof-example.js');
const root = '76de9963506b1703f4e29e7e1e8d429a5ba40ddaa7bae7fa9e80598ed192326f';

test('a known inclusion reproduces the framed SHA-256 leaf and root from the six keys', async () => {
  const { replayProof } = await proof();
  const result = await replayProof({ query: 'src/auth/login.ts', expected: 'inclusion' });
  assert.equal(result.root.root, root);
  assert.equal(result.root.leaf_count, 6);
  assert.equal(result.trace.leaf_index, 3);
  assert.equal(result.trace.leaf_digest, '97250cf11fd3f75aa2afe634e9bd7b563cbba979c69eb5f051829137a43fdd30');
  assert.equal(result.observed, 'inclusion');
  assert.equal(result.matches, true);
  assert.equal('verified' in result.trace, false);
});

test('absence uses immediate neighbors, including a null witness at either boundary', async () => {
  const { replayProof } = await proof();
  for (const [query, left, right] of [
    ['src/a.ts', 'plugins/permissions/hooks/register.js', 'src/auth/login.ts'],
    ['.abc', null, '.claude/CLAUDE.md'],
    ['zzz', 'tools/verify_receipt.py', null],
  ]) {
    const result = await replayProof({ query, expected: 'absence' });
    assert.equal(result.observed, 'absence');
    assert.equal(result.matches, true);
    assert.equal(result.trace.predecessor_witness?.key ?? null, left);
    assert.equal(result.trace.successor_witness?.key ?? null, right);
    assert.equal(result.root.root, root);
    assert.equal('verified' in result.trace, false);
  }
});

test('a second visitor replays an incorrect expectation against the bundled manifest', async t => {
  const handler = createContributionsHandler({ database: ':memory:' });
  const server = createServer(handler).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.close(); handler.close(); });
  const send = globalThis.fetch;
  function profile() {
    t.mock.restoreAll();
    t.mock.method(globalThis, 'fetch', (url, options) => {
      assert.equal(options.credentials, 'omit');
      return send(new URL(url, 'http://127.0.0.1:' + server.address().port), options);
    });
  }
  profile();
  const payload = { query: 'src/a.ts', expected: 'inclusion' };
  await submit({ ...author, kind: 'vector', target: 'mbt:v2', payload });
  profile();
  const [record] = await list('vector', 'mbt:v2');
  assert.equal(record.handle, '@juniper');
  assert.deepEqual(record.payload, payload);
  const { replayProof } = await proof();
  const result = await replayProof(record.payload);
  assert.equal(result.observed, 'absence');
  assert.equal(result.matches, false);
  assert.equal(result.trace.target_key, payload.query);
});
