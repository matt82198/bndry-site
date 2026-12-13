import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CATALOG_PATH = path.join(ROOT, 'src', 'data', 'catalog.json');
const DIST_DIR = path.join(ROOT, 'dist');

const EXPECTED_PACKAGES = [
  '@bndry/permissions',
  '@bndry/steering',
  '@bndry/maps',
  '@bndry/receipts',
  '@bndry/merkle-btree',
  '@bndry/code-review',
];

const EXPECTED_ROUTES = [
  { route: '/', file: path.join(DIST_DIR, 'index.html') },
  { route: '/hub', file: path.join(DIST_DIR, 'hub', 'index.html') },
  { route: '/primitives', file: path.join(DIST_DIR, 'primitives', 'index.html') },
  { route: '/studies', file: path.join(DIST_DIR, 'studies', 'index.html') },
  { route: '/pricing', file: path.join(DIST_DIR, 'pricing', 'index.html') },
];

function readDistHtml(routeFile) {
  assert.ok(fs.existsSync(routeFile), `Missing built route HTML: ${routeFile}`);
  const html = fs.readFileSync(routeFile, 'utf8');
  assert.ok(
    Buffer.byteLength(html, 'utf8') > 4000,
    `Expected ${routeFile} to exceed 4000 bytes, got ${Buffer.byteLength(html, 'utf8')}`
  );
  return html;
}

describe('bndry.dev registry catalog.json contract', () => {
  it('defines >= 6 verified packages with strict zero-dep, air-gapped, and latency budgets', () => {
    assert.ok(fs.existsSync(CATALOG_PATH), `Missing catalog at ${CATALOG_PATH}`);
    const catalog = JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf8'));
    assert.ok(Array.isArray(catalog.packages), 'catalog.packages must be an array');
    assert.ok(catalog.packages.length >= 6, `Expected >= 6 packages, got ${catalog.packages.length}`);

    const byName = new Map(catalog.packages.map((p) => [p.name, p]));
    for (const pkgName of EXPECTED_PACKAGES) {
      assert.ok(byName.has(pkgName), `Missing required package ${pkgName} in catalog.json`);
    }

    for (const pkg of catalog.packages) {
      for (const field of [
        'id',
        'name',
        'legacyAlias',
        'version',
        'plane',
        'license',
        'installCommand',
        'testCommand',
        'citation',
      ]) {
        assert.equal(typeof pkg[field], 'string', `${pkg.name || 'pkg'}.${field} must be string`);
        assert.ok(pkg[field].trim().length > 0, `${pkg.name || 'pkg'}.${field} must be non-empty`);
      }
      assert.equal(pkg.zeroDeps, true, `${pkg.name} must enforce zeroDeps === true`);
      assert.ok(Array.isArray(pkg.networkHosts), `${pkg.name}.networkHosts must be array`);
      assert.equal(pkg.networkHosts.length, 0, `${pkg.name}.networkHosts must be empty (air-gapped)`);
      assert.equal(typeof pkg.testsPassing, 'number', `${pkg.name}.testsPassing must be number`);
      assert.ok(pkg.testsPassing > 0, `${pkg.name}.testsPassing must be > 0`);
      if (pkg.isRuntimeHook) {
        assert.equal(typeof pkg.latencyMs, 'number', `${pkg.name}.latencyMs must be numeric`);
        assert.ok(
          pkg.latencyMs <= 5,
          `${pkg.name} violates < 5ms runtime hook budget (got ${pkg.latencyMs}ms)`
        );
      }
    }
  });
});

describe('bndry.dev 5-page compiled Astro output contract', () => {
  it('builds all 5 routes with substantive HTML output (> 4000 bytes each)', () => {
    for (const { file } of EXPECTED_ROUTES) {
      readDistHtml(file);
    }
  });

  it('home page (/) exposes interactive Two-Plane trace simulator, tamper controls, and verified metrics', () => {
    const html = readDistHtml(EXPECTED_ROUTES[0].file);
    for (const scenario of ['shell-bypass', 'symlink-dot-escape', 'interpreter-poisoning', 'clean-exact-git']) {
      assert.ok(
        html.includes(`data-scenario="${scenario}"`),
        `Missing data-scenario="${scenario}" control on /`
      );
    }
    for (const tamper of ['valid-ed25519', 'mutate-exit-code', 'unregistered-head-key', 'symmetric-hmac-forge']) {
      assert.ok(
        html.includes(`data-tamper="${tamper}"`),
        `Missing data-tamper="${tamper}" control on /`
      );
    }
    for (const token of ['-54%', '20,916 B', '9,544 B', 'onFailure', 'allowManagedHooksOnly']) {
      assert.ok(html.includes(token), `Missing verified metric/control token "${token}" on /`);
    }
  });

  it('hub page (/hub) renders all 6 package cards, plane filters, search input, and rule-pack gate', () => {
    const html = readDistHtml(EXPECTED_ROUTES[1].file);
    const catalog = JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf8'));
    for (const pkg of catalog.packages) {
      assert.ok(
        html.includes(`data-pkg-id="${pkg.id}"`),
        `Missing rendered card data-pkg-id="${pkg.id}" on /hub`
      );
    }
    for (const plane of ['all', 'plane-1', 'plane-2', 'plane-3']) {
      assert.ok(
        html.includes(`data-filter-plane="${plane}"`),
        `Missing plane filter button data-filter-plane="${plane}" on /hub`
      );
    }
    assert.ok(html.includes('id="hub-search"'), 'Missing #hub-search input on /hub');
    assert.ok(html.includes('claude plugin validate'), 'Missing claude plugin validate gate on /hub');
    assert.ok(html.includes('claude plugin test'), 'Missing claude plugin test gate on /hub');
  });

  it('primitives page (/primitives) renders interactive mbt:v2 explorer and verified trust specs', () => {
    const html = readDistHtml(EXPECTED_ROUTES[2].file);
    for (const token of [
      'id="merkle-key-select"',
      'ed25519',
      'verify-receipt.yml',
      'mbt:v2:boundary',
      'prove_absence',
      'verify_absence',
      '.append.lock',
      'tools/event_store/store.py',
    ]) {
      assert.ok(html.includes(token), `Missing primitive artifact "${token}" on /primitives`);
    }
  });

  it('studies page (/studies) renders all 4 numbered studies and verified threat/benchmark details', () => {
    const html = readDistHtml(EXPECTED_ROUTES[3].file);
    for (const anchor of [
      'id="hmac-vs-ed25519"',
      'id="merkle-absence-proofs"',
      'id="jit-zero-bloat"',
      'id="ask-by-default-inversion"',
    ]) {
      assert.ok(html.includes(anchor), `Missing study section ${anchor} on /studies`);
    }
    for (const token of ['WRITE_DAC', 'in-toto', 'RFC 8785', 'NeighborWitness', '20,916 B']) {
      assert.ok(html.includes(token), `Missing technical study detail "${token}" on /studies`);
    }
  });

  it('pricing page (/pricing) renders MIT $0 split, Team/Enterprise tiers, and managed-settings.json generator', () => {
    const html = readDistHtml(EXPECTED_ROUTES[4].file);
    for (const token of [
      '$0',
      'MIT',
      'Team',
      'Enterprise',
      'managed-settings.json',
      'id="cfg-output"',
      'allowManagedHooksOnly',
    ]) {
      assert.ok(html.includes(token), `Missing pricing/generator element "${token}" on /pricing`);
    }
  });

  it('resolves every internal href="/..." route in dist/ and leaks zero personal host paths', () => {
    const forbidden = [/C:\/Users/i, /C:\\Users/i, /\bMattt\b/];
    const hrefRe = /href="(\/[^"#?]*)/g;

    for (const { route, file } of EXPECTED_ROUTES) {
      const html = readDistHtml(file);
      for (const re of forbidden) {
        assert.ok(!re.test(html), `Forbidden personal path pattern ${re} leaked in ${route}`);
      }

      let match;
      while ((match = hrefRe.exec(html)) !== null) {
        const href = match[1];
        if (href === '/') {
          assert.ok(fs.existsSync(path.join(DIST_DIR, 'index.html')), 'Missing root dist/index.html');
          continue;
        }
        const rel = href.replace(/^\/+/, '').replace(/\/+$/, '');
        const directFile = path.join(DIST_DIR, rel);
        const dirIndex = path.join(DIST_DIR, rel, 'index.html');
        assert.ok(
          fs.existsSync(directFile) || fs.existsSync(dirIndex),
          `Broken internal link href="${href}" found on ${route}`
        );
      }
    }
  });
});
