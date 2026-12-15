import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tipKey, wireTip } from '../src/scripts/tip.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CATALOG_PATH = path.join(ROOT, 'src', 'data', 'catalog.json');
const GLOBAL_CSS_PATH = path.join(ROOT, 'src', 'styles', 'global.css');
const DIST_DIR = path.join(ROOT, 'dist');

const EXPECTED_PACKAGES = ['@bndry.dev/permissions', '@bndry.dev/hook-guidance', '@bndry.dev/maps', '@bndry.dev/review-workflow'];
const ROUTES = [
  { route: '/', file: path.join(DIST_DIR, 'index.html') },
  { route: '/channels', file: path.join(DIST_DIR, 'channels', 'index.html') },
  { route: '/guardrails', file: path.join(DIST_DIR, 'guardrails', 'index.html') },
];
const REMOVED_ROUTES = ['primitives', 'studies', 'pricing', 'hub'];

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

describe('guardrail catalog contract', () => {
  const catalog = JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf8'));

  it('lists exactly the four @bndry.dev packages, all MIT, dependency-free and offline', () => {
    assert.equal(catalog.marketplace, 'matt82198/bndry');
    assert.deepEqual(catalog.packages.map(p => p.name), EXPECTED_PACKAGES);
    for (const pkg of catalog.packages) {
      assert.equal(pkg.license, 'MIT', pkg.name);
      assert.equal(pkg.zeroDeps, true, pkg.name);
      assert.deepEqual(pkg.networkHosts, [], pkg.name);
      assert.ok(Number.isInteger(pkg.testsPassing) && pkg.testsPassing > 0, `${pkg.name} measured test count`);
      const id = pkg.name.replace('@bndry.dev/', '');
      assert.equal(pkg.installCommand,
        `claude plugin marketplace add matt82198/bndry && claude plugin install ${id}@bndry --scope user`);
      assert.equal(pkg.npmCommand, `npm install --save-dev ${pkg.name} && claude --plugin-dir ./node_modules/${pkg.name}`);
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
  it('builds Channels, its deep-link alias and Guardrails, and nothing from the old portfolio', () => {
    for (const { file } of ROUTES) readDistHtml(file);
    for (const name of REMOVED_ROUTES) assert.ok(!fs.existsSync(path.join(DIST_DIR, name)), `${name} must not be built`);
  });

  it('has a two-link primary navigation with exactly one current page', () => {
    for (const { route, file } of ROUTES) {
      const html = readDistHtml(file);
      const nav = html.match(/<nav\b[^>]*aria-label="Primary"[^>]*>([\s\S]*?)<\/nav>/)[1];
      assert.deepEqual([...nav.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>([^<]*)<\/a>/g)].map(m => [m[1], m[2]]),
        [['/', 'Channels'], ['/guardrails', 'Guardrails']], route);
      assert.equal([...nav.matchAll(/aria-current=/g)].length, 1, route);
    }
  });

  it('opens straight into threads in a channel, with a dismissible tip', () => {
    for (const route of ROUTES.slice(0, 2)) {
      const html = readDistHtml(route.file);
      for (const token of ['id="ws-thread-list"', 'data-thread-id="path-resolution-boundary"', 'id="thread-title"',
        'id="diagram-svg"', 'data-node-id=', 'id="thread-reply-form"', 'Post reply', 'New thread', 'id="usage-tip"',
        'id="dismiss-tip"', 'id="composer-edges"', 'id="copy-mermaid-btn"']) {
        assert.ok(html.includes(token), `${route.route} is missing ${token}`);
      }
      assert.match(html, /<h2>Threads<\/h2>/);
      assert.ok(html.includes(tipKey), 'the page hides a dismissed tip with the same storage key the script writes');
    }
  });

  it('asks for a username, email and phone number and never a password', () => {
    const html = readDistHtml(ROUTES[0].file);
    const dialog = html.match(/<dialog[^>]*id="identity"[^>]*>([\s\S]*?)<\/dialog>/)[1];
    for (const field of ['name="username"', 'name="email"', 'name="phone"']) assert.ok(dialog.includes(field), field);
    assert.ok(!/type="password"/i.test(html));
    assert.ok(html.includes('id="identity-trigger"'));
    assert.match(dialog, /hidden/);
  });

  it('carries no question-and-answer wording and no portfolio drift on any page', () => {
    for (const { route, file } of ROUTES) {
      const html = readDistHtml(file);
      for (const needle of FORBIDDEN_COPY) assert.ok(!html.includes(needle), `${route} still says "${needle}"`);
    }
  });

  it('lists the four guardrails and a fail-closed settings example on /guardrails', () => {
    const html = readDistHtml(ROUTES[2].file);
    for (const name of EXPECTED_PACKAGES) assert.ok(html.includes(name), name);
    assert.equal([...html.matchAll(/data-pkg-id="/g)].length, 4);
    assert.ok(html.includes('allowManagedHooksOnly'));
    assert.ok(html.includes('onFailure'));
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
