import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { filterFeedback, filterPackages } from '../src/scripts/registry-filter.js';
import { tipKey, wireTip } from '../src/scripts/tip.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CATALOG_PATH = path.join(ROOT, 'src', 'data', 'catalog.json');
const GLOBAL_CSS_PATH = path.join(ROOT, 'src', 'styles', 'global.css');
const DIST_DIR = path.join(ROOT, 'dist');

const ORIGINAL_PACKAGES = [
  '@bndry.dev/permissions',
  '@bndry.dev/hook-guidance',
  '@bndry.dev/maps',
  '@bndry.dev/review-workflow',
  '@bndry.dev/file-leases',
  '@bndry.dev/claim-binding',
  '@bndry.dev/receipt-gate',
  '@bndry.dev/trust-boundary',
  '@bndry.dev/secret-scanner',
  '@bndry.dev/output-cap',
  '@bndry.dev/gate-inventory',
  '@bndry.dev/test-isolation',
];
const VALID_STATUSES = new Set(['in review', 'merged', 'on npm']);
const ROUTES = [
  { route: '/', file: path.join(DIST_DIR, 'index.html') },
  { route: '/channels', file: path.join(DIST_DIR, 'channels', 'index.html') },
  { route: '/registry', file: path.join(DIST_DIR, 'registry', 'index.html') },
];
const REMOVED_ROUTES = ['primitives', 'studies', 'pricing', 'hub', 'guardrails'];

// Copy that belonged to the old question-and-answer site or to the portfolio it grew out of.
const FORBIDDEN_COPY = [
  'Ask question', 'Post question', 'Ask a question', 'Your answer', 'Post answer', 'Current user',
  '@acr-bot', '@mira</option>', '@leo</option>',
  '@matt82198/aesop', 'AESOP_RECEIPT', 'claude-scripts', 'aesop-code-review', 'PolyForm', 'merkle_btree',
  'Field Note', 'Study 01', 'Crypto Lab', 'Config lab', '$0', '100% Free',
  '$29', '/ seat / mo', 'SOC 2', '@bndry/',
];

function readDistHtml(file) {
  assert.ok(fs.existsSync(file), `Missing built route HTML: ${file}`);
  const html = fs.readFileSync(file, 'utf8');
  assert.ok(Buffer.byteLength(html, 'utf8') > 3000, `Expected ${file} to exceed 3000 bytes`);
  return html;
}

describe('registry catalog contract', () => {
  const catalog = JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf8'));

  it('lists all official @bndry.dev packages, all MIT, dependency-free, offline, and with valid status', () => {
    assert.equal(catalog.marketplace, 'matt82198/bndry');
    const names = catalog.packages.map(p => p.name);
    assert.deepEqual(names.slice(0, ORIGINAL_PACKAGES.length), ORIGINAL_PACKAGES);
    assert.equal(new Set(names).size, names.length);
    for (const pkg of catalog.packages) {
      assert.equal(pkg.license, 'MIT', pkg.name);
      assert.equal(pkg.zeroDeps, true, pkg.name);
      assert.deepEqual(pkg.networkHosts, [], pkg.name);
      assert.ok(VALID_STATUSES.has(pkg.status), `${pkg.name} valid status`);
      assert.equal(pkg.name, '@bndry.dev/' + pkg.id);
      assert.ok(Array.isArray(pkg.hooks));
      if (ORIGINAL_PACKAGES.includes(pkg.name)) assert.ok(pkg.hooks.length > 0, `${pkg.name} hook points`);
      assert.ok(pkg.repoUrl.startsWith('https://github.com/matt82198/bndry/'), `${pkg.name} repoUrl`);
      if (pkg.testsPassing !== undefined)
        assert.ok(Number.isInteger(pkg.testsPassing) && pkg.testsPassing > 0, `${pkg.name} measured test count`);
      const id = pkg.name.replace('@bndry.dev/', '');
      if (['file-leases', 'secret-scanner', 'gate-inventory', 'output-cap'].includes(id))
        assert.notEqual(pkg.status, 'in review', pkg.name);
      if (pkg.status === 'merged' || pkg.status === 'on npm') {
        assert.equal(pkg.installCommand,
          `claude plugin marketplace add matt82198/bndry && claude plugin install ${id}@bndry --scope user`);
      } else {
        assert.equal(pkg.installCommand, undefined, `${pkg.name} must not expose installCommand while in review`);
      }
      if (pkg.status === 'on npm') {
        assert.equal(pkg.npmCommand, `npm install --save-dev ${pkg.name}`);
      } else {
        assert.equal(pkg.npmCommand, undefined, `${pkg.name} must not expose npmCommand before publishing`);
      }
      if (pkg.status === 'in review') {
        assert.ok(Number.isInteger(pkg.prNumber) && pkg.prNumber > 0, `${pkg.name} prNumber`);
        assert.equal(pkg.repoUrl, `https://github.com/matt82198/bndry/pull/${pkg.prNumber}`);
      }
    }
  });
});

describe('CSS layout contract', () => {
  it('keeps blowout-proof grid tracks and no break-all commands', () => {
    const css = fs.readFileSync(GLOBAL_CSS_PATH, 'utf8');
    assert.ok(css.includes('minmax(0, 1fr)'));
    assert.ok(css.includes('min-width: 0'));
    assert.ok(!css.includes('word-break: break-all'));
  });
});

describe('compiled site', () => {
  it('builds Permissions at home and /registry, plus Discussions, and nothing from the old portfolio', () => {
    for (const { file } of ROUTES) readDistHtml(file);
    for (const name of REMOVED_ROUTES) assert.ok(!fs.existsSync(path.join(DIST_DIR, name)), `${name} must not be built`);
  });

  it('has a three-link primary navigation with exactly one current page', () => {
    for (const { route, file } of ROUTES) {
      const html = readDistHtml(file);
      const nav = html.match(/<nav\b[^>]*aria-label="Primary"[^>]*>([\s\S]*?)<\/nav>/)[1];
      assert.deepEqual([...nav.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>([^<]*)<\/a>/g)].map(m => [m[1], m[2]]),
        [['/', 'Permissions'], ['/registry', 'Registry'], ['/channels', 'Discussions']], route);
      const current = [...nav.matchAll(/<a\b[^>]*aria-current="[^"]+"[^>]*>([^<]+)<\/a>/g)];
      assert.deepEqual(current.map(m => m[1]), [route === '/channels' ? 'Discussions' : route === '/' ? 'Permissions' : 'Registry'], route);
    }
  });

  it('leads with one permissions install and keeps the catalog at /registry', () => {
    const main = file => readDistHtml(file).match(/<main>[\s\S]*?<\/main>/)[0];
    const home = main(ROUTES[0].file);
    assert.match(home, /Claude was denied an edit/);
    assert.match(home, /Clear-Content/);
    for (const file of ['llms.txt', 'robots.txt']) {
      assert.ok(fs.readFileSync(path.join(DIST_DIR, file), 'utf8').trim());
    }
    assert.equal(home.match(/data-copy=/g).length, 1);
    assert.match(home, /claude plugin install permissions@bndry --scope user/);
    assert.ok(!home.includes('id="ws-thread-list"'));
    assert.notEqual(home, main(ROUTES[2].file));
  });

  it('opens Discussions with links to all public threads, with a dismissible tip', () => {
    const html = readDistHtml(ROUTES[1].file);
    for (const marker of ['id="ws-thread-list"', 'data-thread-id="path-resolution-boundary"', 'id="thread-title"',
      'id="diagram-svg"', 'data-node-id=', 'id="thread-reply-form"', 'Post reply', 'New thread', 'id="usage-tip"',
      'id="dismiss-tip"', 'id="composer-edges"', 'id="copy-mermaid-btn"']) {
      assert.ok(html.includes(marker), `/channels is missing ${marker}`);
    }
    const seed = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/threads.json')));
    const list = html.match(/<nav id="ws-thread-list"[^>]*>([\s\S]*?)<\/nav>/)[1];
    for (const t of seed.threads) {
      const visible = seed.channels.find(c => c.id === t.channel).visibility === 'public';
      assert.equal(list.includes('href="/channels?thread=' + t.id + '"'), visible, t.title);
    }
    assert.match(html, /<article id="thread" hidden/);
    assert.ok(!html.includes('id="switch-thread"'));
    assert.match(html, /<h2>Threads<\/h2>/);
    assert.ok(html.includes(tipKey), 'the page hides a dismissed tip with the same storage key the script writes');
  });

  it('includes a single passwordless identity dialog and a feature/bug dialog on every route', () => {
    for (const { route, file } of ROUTES) {
      const html = readDistHtml(file);
      assert.equal([...html.matchAll(/<dialog[^>]*id="identity"/g)].length, 1, `${route} single #identity dialog`);
      const dialog = html.match(/<dialog[^>]*id="identity"[^>]*>([\s\S]*?)<\/dialog>/)[1];
      for (const field of ['name="username"', 'name="email"', 'name="recovery"']) assert.ok(dialog.includes(field), field);
      assert.ok(!/type="password"/i.test(html));
      assert.ok(html.includes('id="identity-trigger"'));
      assert.doesNotMatch(html, /name="phone"|type="tel"/);
      assert.match(dialog, /Continue with GitHub/);
      assert.equal([...html.matchAll(/<dialog[^>]*id="feedback"/g)].length, 1, `${route} single #feedback dialog`);
      assert.ok(html.includes('id="feedback-trigger"'), `${route} feedback trigger`);
    }
  });

  it('carries no question-and-answer wording and no portfolio drift on any page', () => {
    for (const { route, file } of ROUTES) {
      const html = readDistHtml(file);
      for (const needle of FORBIDDEN_COPY) assert.ok(!html.includes(needle), `${route} still says "${needle}"`);
    }
  });

  it('renders /registry as a filterable marketplace with copy-only install buttons and zero install code blocks', () => {
    const html = readDistHtml(ROUTES[2].file);
    const catalog = JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf8'));
    const onNpmCount = catalog.packages.filter(p => p.status === 'on npm').length;
    const mergedCount = catalog.packages.filter(p => p.status === 'merged').length;
    const inReviewCount = catalog.packages.filter(p => p.status === 'in review').length;
    const installableCount = onNpmCount + mergedCount;
    assert.equal(onNpmCount + mergedCount + inReviewCount, catalog.packages.length);
    for (const { name } of catalog.packages) assert.ok(html.includes(name), name);
    assert.equal([...html.matchAll(/data-pkg-id="/g)].length, catalog.packages.length);
    assert.ok(!html.includes('class="cmd-row"'), 'registry cards must not render inline cmd-row code blocks');
    assert.ok(!/<code[^>]*>[^<]*claude plugin/i.test(html), 'install commands must be copy buttons, not code blocks');
    assert.ok(!/<pre\b/i.test(html), 'registry page must not render container-breaking pre blocks');
    assert.ok(!html.includes('data-copy="undefined"'), 'cards must not render undefined copy payloads');
    assert.equal([...html.matchAll(/>Copy install command<\/button>/g)].length, installableCount);
    assert.equal([...html.matchAll(/>Copy npm install<\/button>/g)].length, onNpmCount);
    assert.equal([...html.matchAll(/data-status="on npm"/g)].length, onNpmCount * 2);
    assert.equal([...html.matchAll(/data-status="merged"/g)].length, mergedCount * 2);
    assert.equal([...html.matchAll(/data-status="in review"/g)].length, inReviewCount * 2);
    for (const marker of ['id="registry-search"', 'data-filter-role="Guard"', 'data-release="upcoming"',
      'id="feedback-board"', 'allowManagedHooksOnly', 'Known limits (#39)']) {
      assert.ok(html.includes(marker), `/registry is missing ${marker}`);
    }
    const copyMatch = html.match(/id="copy-settings-btn"[^>]*data-copy="([^"]+)"/);
    assert.ok(copyMatch, 'missing #copy-settings-btn data-copy');
    const decoded = copyMatch[1]
      .replace(/&quot;/g, '"')
      .replace(/&#34;/g, '"')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>');
    const settingsPayload = JSON.parse(decoded);
    assert.deepEqual(settingsPayload, JSON.parse(fs.readFileSync(path.join(DIST_DIR, 'managed-settings.json'))));
    assert.deepEqual(settingsPayload.enabledPlugins, { 'permissions@bndry': true });
    assert.deepEqual(settingsPayload.permissions.deny, ['Edit(**/.env)', 'Edit(**/.env.*)']);
    assert.doesNotMatch(html, /your-policy-gate|Submit to registry|fail-closed/i);
    const cards = [...html.matchAll(/<article [^>]*data-pkg-id="([^"]+)"[^>]*>/g)];
    assert.deepEqual(cards.filter(([tag]) => !tag.includes('hidden')).map(m => m[1]),
      catalog.packages.filter(p => p.status === 'on npm').map(p => p.id));
    const manifest = JSON.parse(fs.readFileSync(path.join(DIST_DIR, 'registry.json')));
    assert.deepEqual(manifest.map(p => p.install), catalog.packages.map(p => p.installCommand ?? null));
    assert.ok(manifest.every(p => p.limitations.length > 0));
    assert.match(readDistHtml(ROUTES[1].file), /Example ·/);
  });

  it('resolves every internal link and leaks no personal paths', () => {
    const forbidden = [/C:\/Users/i, /C:\\Users/i, /\bMattt\b/];
    for (const { route, file } of ROUTES) {
      const html = readDistHtml(file);
      for (const re of forbidden) assert.ok(!re.test(html), `${re} leaked in ${route}`);
      for (const [, href] of html.matchAll(/href="(\/[^"#?]*)/g)) {
        if (href === '/') continue;
        const rel = href.replace(/^\/+|\/+$/g, '');
        assert.ok(fs.existsSync(path.join(DIST_DIR, rel)) || fs.existsSync(path.join(DIST_DIR, rel, 'index.html')),
          `Broken internal link ${href} on ${route}`);
      }
    }
  });
});

describe('registry marketplace filter', () => {
  const sample = [
    { name: '@bndry.dev/permissions', role: 'Guard', status: 'on npm', source: 'official', license: 'MIT', author: '@bndry', hooks: ['tool.check'], summary: 'Resolves real paths before judging them.', zeroDeps: true },
    { name: '@bndry.dev/maps', role: 'Context', status: 'on npm', source: 'official', license: 'MIT', author: '@bndry', hooks: ['tool.describe'], summary: 'Workspace map headings.', zeroDeps: true },
    { name: '@bndry.dev/file-leases', role: 'Guard', status: 'in review', source: 'official', license: 'MIT', author: '@bndry', hooks: ['PreToolUse'], summary: 'Atomic filesystem file-path leases.', zeroDeps: true },
    { name: '@acme/egress-guard', role: 'Guard', source: 'community', license: 'Apache-2.0', author: '@robin', hooks: ['PreToolUse'], summary: 'Blocks raw metadata IP calls.', zeroDeps: false },
  ];

  it('filters packages by role, source, status, and multi-term search queries', () => {
    assert.deepEqual(filterPackages(sample, { role: 'Guard' }).map(p => p.name), ['@bndry.dev/permissions', '@bndry.dev/file-leases', '@acme/egress-guard']);
    assert.deepEqual(filterPackages(sample, { role: 'Guard', source: 'community' }).map(p => p.name), ['@acme/egress-guard']);
    assert.deepEqual(filterPackages(sample, { query: 'metadata pretooluse' }).map(p => p.name), ['@acme/egress-guard']);
    assert.deepEqual(filterPackages(sample, { query: 'zero-deps headings' }).map(p => p.name), ['@bndry.dev/maps']);
    assert.deepEqual(filterPackages(sample, { query: 'in review' }).map(p => p.name), ['@bndry.dev/file-leases']);
    assert.deepEqual(filterPackages(sample, { query: 'on npm' }).map(p => p.name), ['@bndry.dev/permissions', '@bndry.dev/maps']);
    assert.deepEqual(filterPackages(sample, { query: 'nonexistent-xyz' }), []);
  });

  it('filters feedback items by kind', () => {
    const items = [{ id: '1', kind: 'feature' }, { id: '2', kind: 'bug' }, { id: '3', kind: 'feature' }];
    assert.equal(filterFeedback(items, '').length, 3);
    assert.deepEqual(filterFeedback(items, 'bug').map(i => i.id), ['2']);
    assert.deepEqual(filterFeedback(items, 'feature').map(i => i.id), ['1', '3']);
  });
});

describe('dismissible tip', () => {
  function element() {
    return Object.assign(new EventTarget(), { hidden: false });
  }
  const memory = () => {
    const items = new Map();
    return { getItem: key => items.get(key) ?? null, setItem: (key, value) => items.set(key, value), items };
  };

  it('shows on a first visit, hides on Dismiss, and stays hidden on the next visit', () => {
    const storage = memory();
    const first = { tip: element(), button: element() };
    wireTip(first.tip, first.button, storage);
    assert.equal(first.tip.hidden, false);
    first.button.dispatchEvent(new Event('click'));
    assert.equal(first.tip.hidden, true);
    assert.equal(storage.items.get('bndry.tip.dismissed'), '1');

    const next = { tip: element(), button: element() };
    wireTip(next.tip, next.button, storage);
    assert.equal(next.tip.hidden, true);
  });

  it('still hides for this visit when storage is unavailable', () => {
    const broken = { getItem() { throw new Error('off'); }, setItem() { throw new Error('off'); } };
    const view = { tip: element(), button: element() };
    wireTip(view.tip, view.button, broken);
    assert.equal(view.tip.hidden, false);
    view.button.dispatchEvent(new Event('click'));
    assert.equal(view.tip.hidden, true);
  });
});
