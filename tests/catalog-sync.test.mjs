import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sync, catalogRequest } from '../scripts/sync-catalog.mjs';

const name = '@bndry.dev/example';
const version = '0.2.0';
const revision = 'a'.repeat(40);
const pending = { id: 'pending', status: 'in review', prNumber: 3 };
const catalog = { marketplace: 'matt82198/bndry', packages: [
  { id: 'example', version: '0.1.0', status: 'in review', prNumber: 7, testsPassing: 8, role: 'Guard', hooks: ['tool.check'] },
  pending,
] };

function fixture({ latest = version, status = 200, malformed, privatePkg, duplicate } = {}) {
  return async url => {
    if (url === 'https://api.github.com/repos/matt82198/bndry/commits/main') return Response.json({ sha: revision });
    if (url === 'https://registry.npmjs.org/@bndry.dev%2fexample') {
      assert.ok(!privatePkg, 'private packages must not reach npm');
      const dist = { tarball: 'https://registry.npmjs.org/@bndry.dev/example/-/example.tgz' };
      return Response.json(malformed ? {} : {
        name, 'dist-tags': { latest }, versions: { [latest]: { name, version: latest, dist } },
      }, { status });
    }
    assert.ok(url.startsWith('https://raw.githubusercontent.com/matt82198/bndry/' + revision + '/'), url);
    const entry = { name: 'example', source: './plugins/example', description: 'Example' };
    if (url.endsWith('/marketplace.json')) return Response.json({ name: 'bndry', plugins: duplicate ? [entry, entry] : [entry] });
    if (url.endsWith('/plugin.json')) return Response.json({ name: 'example', version, network: { hosts: [] } });
    assert.ok(url.endsWith('/plugins/example/package.json'));
    return Response.json({ name, version, license: 'MIT', private: privatePkg });
  };
}

test('the CI token is restricted to GitHub API calls at the pinned revision', () => {
  const raw = 'https://raw.githubusercontent.com/matt82198/bndry/' + revision + '/plugins/maps/README.md';
  const capture = (url, init) => ({ url, init });
  const file = catalogRequest(raw, {}, 'fixture', capture);
  assert.equal(file.url, 'https://api.github.com/repos/matt82198/bndry/contents/plugins/maps/README.md?ref=' + revision);
  assert.equal(file.init.redirect, 'error');
  assert.equal(file.init.headers.accept, 'application/vnd.github.raw+json');
  assert.equal(file.init.headers.authorization, 'Bearer fixture');
  assert.deepEqual(catalogRequest(raw, {}, undefined, capture), { url: raw, init: {} });
  for (const url of ['https://registry.npmjs.org/foo', 'https://api.github.com.example.org/']) {
    assert.deepEqual(catalogRequest(url, {}, 'fixture', capture), { url, init: {} });
  }
});

test('transient upstream outages retry the same pinned file, with a three-attempt limit', async () => {
  for (const outages of [1, 3]) {
    const urls = [];
    const read = async url => {
      if (url.endsWith('/marketplace.json') && urls.push(url) <= outages) return new Response('', { status: 503 });
      return fixture()(url);
    };
    if (outages === 1) await sync(catalog, read);
    else await assert.rejects(sync(catalog, read), /HTTP 503/);
    assert.equal(urls.length, Math.min(outages + 1, 3));
    assert.equal(new Set(urls).size, 1);
  }
});

test('promotion keeps order and curated labels, drops old measurements and PR links, and is idempotent', async () => {
  const next = await sync(catalog, fixture());
  const [plugin, other] = next.packages;
  assert.deepEqual(other, pending);
  assert.equal(plugin.role, 'Guard');
  assert.deepEqual(plugin.hooks, ['tool.check']);
  assert.equal(plugin.prNumber, undefined);
  assert.equal(plugin.testsPassing, undefined);
  assert.equal(plugin.status, 'on npm');
  assert.match(plugin.npmCommand, /^npm install --save-dev @bndry\.dev\/example$/);
  assert.deepEqual(await sync(next, fixture()), next);
});

test('new marketplace entry is installable while npm is missing or behind', async () => {
  for (const opts of [{ status: 404 }, { latest: '0.1.0' }, { privatePkg: true }]) {
    const initial = { ...catalog, packages: [] };
    const { packages: [plugin] } = await sync(initial, fixture(opts));
    assert.equal(plugin.status, 'merged');
    assert.match(plugin.installCommand, /install example@bndry/);
    assert.equal(plugin.npmCommand, undefined);
  }
});

test('a stale npm button disappears when the default version changes', async () => {
  const published = await sync(catalog, fixture());
  const next = await sync(published, fixture({ latest: '0.3.0' }));
  assert.equal(next.packages[0].npmCommand, undefined);
  assert.equal(next.packages[0].status, 'merged');
});

test('upstream errors and partial or duplicate catalogs cannot overwrite the last good data', async () => {
  const before = structuredClone(catalog);
  for (const opts of [{ status: 429 }, { status: 503 }, { malformed: true }, { duplicate: true }])
    await assert.rejects(sync(catalog, fixture(opts)), /HTTP|metadata|duplicate/);
  const missing = { id: 'missing', status: 'merged' };
  await assert.rejects(sync({ ...catalog, packages: [missing] }, fixture()), /Missing marketplace/);
  assert.deepEqual(catalog, before);
});
