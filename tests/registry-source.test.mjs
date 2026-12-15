import test from 'node:test';
import assert from 'node:assert/strict';
import { filterPackages } from '../src/scripts/registry-filter.js';

function makePkg(id, extra = {}) {
  return {
    id,
    name: `pkg-${id}`,
    role: 'guard',
    version: '1.0.0',
    license: 'MIT',
    author: '@tester',
    summary: `Summary for ${id}`,
    hooks: [],
    installCommand: `bndry add ${id}`,
    repoUrl: `https://example.com/${id}`,
    ...extra,
  };
}

test('packageCard labels only explicit official/community sources and marks missing/unknown as unknown', async () => {
  const grid = { innerHTML: '' };
  const empty = { hidden: false };
  const count = { textContent: '' };

  const packages = [
    makePkg('official-pkg', { source: 'official' }),
    makePkg('community-pkg', { source: 'community' }),
    makePkg('undef-pkg', { source: undefined }),
    makePkg('null-pkg', { source: null }),
    makePkg('empty-pkg', { source: '' }),
    makePkg('untrusted-pkg', { source: 'untrusted' }),
  ];

  const prevDocument = globalThis.document;
  const prevWindow = globalThis.window;
  const prevLocalStorage = globalThis.localStorage;
  const prevFetch = globalThis.fetch;

  globalThis.localStorage = {
    getItem() { return null; },
    setItem() {},
    removeItem() {},
  };
  globalThis.window = {
    addEventListener() {},
    dispatchEvent() {},
  };
  globalThis.document = {
    querySelector(selector) {
      if (selector === '#registry-grid') return grid;
      if (selector === '#registry-empty') return empty;
      if (selector === '#registry-count') return count;
      return null;
    },
    querySelectorAll() {
      return [];
    },
  };
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    async json() {
      return { packages, feedback: [] };
    },
  });

  try {
    await import('../src/scripts/registry.js');
    await new Promise(resolve => setTimeout(resolve, 20));

    const cards = new Map();
    for (const match of grid.innerHTML.matchAll(/<article\b[^>]*data-pkg-id="([^"]+)"[\s\S]*?<\/article>/g)) {
      cards.set(match[1], match[0]);
    }

    assert.equal(cards.size, packages.length, 'expected all packages to render as cards');

    const officialCard = cards.get('official-pkg');
    assert.ok(officialCard.includes('data-source="official"'), 'official card should have data-source="official"');
    assert.ok(officialCard.includes('>Official<'), 'official card should have >Official< label');

    const communityCard = cards.get('community-pkg');
    assert.ok(communityCard.includes('data-source="community"'), 'community card should have data-source="community"');
    assert.ok(communityCard.includes('>Community<'), 'community card should have >Community< label');

    for (const id of ['undef-pkg', 'null-pkg', 'empty-pkg', 'untrusted-pkg']) {
      const card = cards.get(id);
      assert.ok(card, `expected card for ${id}`);
      assert.ok(card.includes('data-source="unknown"'), `${id} should have data-source="unknown"`);
      assert.ok(card.includes('>Unknown<'), `${id} should have >Unknown< label`);
      assert.ok(!card.includes('data-source="official"'), `${id} must never have data-source="official"`);
      assert.ok(!card.includes('>Official<'), `${id} must never have >Official< label`);
    }
  } finally {
    globalThis.document = prevDocument;
    globalThis.window = prevWindow;
    globalThis.localStorage = prevLocalStorage;
    globalThis.fetch = prevFetch;
  }
});

test('filterPackages({ source: "official" }) returns only packages with explicit source: "official"', () => {
  const pkgs = [
    makePkg('official-pkg', { source: 'official' }),
    makePkg('community-pkg', { source: 'community' }),
    makePkg('missing-pkg'),
    makePkg('undef-pkg', { source: undefined }),
    makePkg('null-pkg', { source: null }),
    makePkg('empty-pkg', { source: '' }),
    makePkg('untrusted-pkg', { source: 'untrusted' }),
  ];

  const filtered = filterPackages(pkgs, { source: 'official' });
  assert.deepEqual(
    filtered.map(p => p.id),
    ['official-pkg'],
  );
});
