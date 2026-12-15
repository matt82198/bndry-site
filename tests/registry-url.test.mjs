import test from 'node:test';
import assert from 'node:assert/strict';

test('registry packageCard allow-lists only https repoUrl schemes', async () => {
  const packages = [
    {
      id: 'pkg-https',
      name: 'Valid HTTPS Package',
      role: 'plugin',
      version: '1.0.0',
      license: 'MIT',
      summary: 'Valid https repo URL',
      installCommand: 'npm i valid-https',
      repoUrl: 'https://github.com/matt82198/bndry',
      source: 'community',
      author: '@tester',
    },
    {
      id: 'pkg-js',
      name: 'JS Scheme',
      role: 'plugin',
      version: '1.0.0',
      license: 'MIT',
      summary: 'javascript scheme',
      installCommand: 'npm i js-scheme',
      repoUrl: 'javascript:alert(1)',
      source: 'community',
    },
    {
      id: 'pkg-js-upper',
      name: 'JS Uppercase Whitespace',
      role: 'plugin',
      version: '1.0.0',
      license: 'MIT',
      summary: 'uppercase javascript with spaces',
      installCommand: 'npm i js-upper',
      repoUrl: '  JAVASCRIPT:alert(1)',
      source: 'community',
    },
    {
      id: 'pkg-js-tab',
      name: 'JS Tab',
      role: 'plugin',
      version: '1.0.0',
      license: 'MIT',
      summary: 'tab in javascript scheme',
      installCommand: 'npm i js-tab',
      repoUrl: 'java\tscript:alert(1)',
      source: 'community',
    },
    {
      id: 'pkg-data',
      name: 'Data Scheme',
      role: 'plugin',
      version: '1.0.0',
      license: 'MIT',
      summary: 'data scheme',
      installCommand: 'npm i data-scheme',
      repoUrl: 'data:text/html,<script>alert(1)</script>',
      source: 'community',
    },
    {
      id: 'pkg-http',
      name: 'HTTP Scheme',
      role: 'plugin',
      version: '1.0.0',
      license: 'MIT',
      summary: 'http scheme',
      installCommand: 'npm i http-scheme',
      repoUrl: 'http://example.com/repo',
      source: 'community',
    },
    {
      id: 'pkg-proto-rel',
      name: 'Protocol Relative',
      role: 'plugin',
      version: '1.0.0',
      license: 'MIT',
      summary: 'protocol-relative URL',
      installCommand: 'npm i proto-rel',
      repoUrl: '//evil.example/repo',
      source: 'community',
    },
    {
      id: 'pkg-rel',
      name: 'Relative Path',
      role: 'plugin',
      version: '1.0.0',
      license: 'MIT',
      summary: 'relative path URL',
      installCommand: 'npm i rel-path',
      repoUrl: '/relative/path',
      source: 'community',
    },
    {
      id: 'pkg-empty',
      name: 'Empty URL',
      role: 'plugin',
      version: '1.0.0',
      license: 'MIT',
      summary: 'empty string URL',
      installCommand: 'npm i empty-url',
      repoUrl: '',
      source: 'community',
    },
    {
      id: 'pkg-null',
      name: 'Null URL',
      role: 'plugin',
      version: '1.0.0',
      license: 'MIT',
      summary: 'null URL',
      installCommand: 'npm i null-url',
      repoUrl: null,
      source: 'community',
    },
  ];

  let resolveRendered;
  const rendered = new Promise(resolve => {
    resolveRendered = resolve;
  });

  let gridHtml = '';
  const grid = {
    get innerHTML() {
      return gridHtml;
    },
    set innerHTML(value) {
      gridHtml = value;
      resolveRendered(value);
    },
  };
  const empty = { hidden: false };
  const count = { textContent: '' };
  const feedbackList = { innerHTML: '' };
  const statusEl = { textContent: '' };

  const elements = new Map([
    ['#registry-grid', grid],
    ['#registry-empty', empty],
    ['#registry-count', count],
    ['#feedback-list', feedbackList],
    ['#registry-status', statusEl],
  ]);

  const origDocument = globalThis.document;
  const origWindow = globalThis.window;
  const origLocalStorage = globalThis.localStorage;
  const origFetch = globalThis.fetch;

  const storage = new Map();
  globalThis.localStorage = {
    getItem: key => (storage.has(key) ? storage.get(key) : null),
    setItem: (key, value) => storage.set(key, String(value)),
    removeItem: key => storage.delete(key),
  };
  globalThis.document = {
    activeElement: null,
    querySelector: selector => elements.get(selector) ?? null,
    querySelectorAll: () => [],
  };
  globalThis.window = {
    addEventListener: () => {},
    dispatchEvent: () => {},
    location: { hash: '', pathname: '/', search: '', reload: () => {} },
    history: { replaceState: () => {} },
  };
  globalThis.fetch = async url => {
    if (url === '/api/registry') {
      return {
        ok: true,
        status: 200,
        json: async () => ({ packages, feedback: [] }),
      };
    }
    throw new Error(`Unexpected fetch: ${url}`);
  };

  try {
    await import('../src/scripts/registry.js');
    const html = await rendered;

    assert.ok(
      html.includes('<a class="btn sm" href="https://github.com/matt82198/bndry" rel="noopener noreferrer">Source ↗</a>'),
      'valid https repoUrl must render Source link',
    );
    assert.ok(html.includes('href="https://github.com/matt82198/bndry"'));
    assert.equal(/javascript:/i.test(html), false, 'must not contain javascript: scheme');
    assert.equal(/java\tscript:/i.test(html), false, 'must not contain tab-obfuscated javascript: scheme');
    assert.equal(/data:/i.test(html), false, 'must not contain data: scheme');
    assert.equal(html.includes('http://'), false, 'must not contain http:// scheme');
    assert.equal(html.includes('//evil.example'), false, 'must not contain protocol-relative URL');
    assert.equal(html.includes('/relative/path'), false, 'must not contain relative path URL');

    const hrefMatches = html.match(/href=/gi) ?? [];
    assert.equal(hrefMatches.length, 1, `expected exactly 1 href=, got ${hrefMatches.length}`);
  } finally {
    globalThis.document = origDocument;
    globalThis.window = origWindow;
    globalThis.localStorage = origLocalStorage;
    globalThis.fetch = origFetch;
  }
});
