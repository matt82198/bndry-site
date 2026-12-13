import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CATALOG_PATH = path.join(ROOT, 'src', 'data', 'catalog.json');
const GLOBAL_CSS_PATH = path.join(ROOT, 'src', 'styles', 'global.css');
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
  { route: '/channels', file: path.join(DIST_DIR, 'channels', 'index.html') },
  { route: '/hub', file: path.join(DIST_DIR, 'hub', 'index.html') },
  { route: '/primitives', file: path.join(DIST_DIR, 'primitives', 'index.html') },
  { route: '/studies', file: path.join(DIST_DIR, 'studies', 'index.html') },
  { route: '/pricing', file: path.join(DIST_DIR, 'pricing', 'index.html') },
];

const FORBIDDEN_SALES_PHRASES = [
  '$29',
  '/ seat / mo',
  'Monetize Org-Wide',
  'Control Plane Built for Teams',
  'Dedicated SLA',
  'SOC 2',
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

describe('bndry.dev CSS layout architecture contract', () => {
  it('enforces blowout-proof grid tracks, heading code stripping, and zero break-all commands', () => {
    assert.ok(fs.existsSync(GLOBAL_CSS_PATH), `Missing ${GLOBAL_CSS_PATH}`);
    const css = fs.readFileSync(GLOBAL_CSS_PATH, 'utf8');
    assert.ok(css.includes('minmax(0, 1fr)'), 'global.css must define explicit minmax(0, 1fr) grid tracks');
    assert.ok(css.includes('min-width: 0'), 'global.css must enforce min-width: 0 grid blowout protection');
    assert.ok(css.includes('h1 code'), 'global.css must strip borders/boxes from heading inline code');
    assert.ok(
      !css.includes('word-break: break-all'),
      'global.css must not use word-break: break-all on command strings'
    );
  });
});

describe('bndry.dev 6-page compiled Astro output contract', () => {
  it('builds all 6 routes with substantive HTML output (> 4000 bytes each)', () => {
    for (const { file } of EXPECTED_ROUTES) {
      readDistHtml(file);
    }
  });

  it('contains zero sales or SaaS paywall copy across all 6 built routes', () => {
    for (const { route, file } of EXPECTED_ROUTES) {
      const html = readDistHtml(file);
      for (const phrase of FORBIDDEN_SALES_PHRASES) {
        assert.ok(
          !html.includes(phrase),
          `Forbidden sales/paywall phrase "${phrase}" found on ${route}`
        );
      }
    }
  });

  it('leads with direct channel links and keeps the labs out of primary navigation', () => {
    const home = readDistHtml(EXPECTED_ROUTES[0].file);
    assert.match(home, /<h1[^>]*>Channels<\/h1>/);
    for (const token of ['id="home-channel-preview"', 'data-home-thread', '100% Free']) {
      assert.ok(home.includes(token), 'Missing directory element ' + token);
    }
    for (const { file } of EXPECTED_ROUTES) {
      const html = readDistHtml(file);
      const nav = html.match(/<nav[^>]*aria-label="Primary"[^>]*>([\s\S]*?)<\/nav>/)?.[1];
      assert.deepEqual(Array.from(nav.matchAll(/href="([^"]+)"/g), m => m[1]), ['/'], 'Channels must lead back to the directory');
      assert.match(nav, />Channels<\/a>/);
      for (const route of EXPECTED_ROUTES.slice(2)) {
        assert.ok(html.split('<footer')[1].includes(`href="${route.route}"`));
      }
    }
    for (const { file } of EXPECTED_ROUTES.slice(0, 2)) {
      const html = readDistHtml(file);
      for (const channel of seed.channels) {
        if (channel.visibility === 'private') assert.ok(!html.includes(channel.id));
        else assert.ok(html.includes(`href="/channels?channel=${channel.id}"`), channel.id);
      }
      for (const token of ['Current user', 'Create channel', 'name="name"', 'name="description"',
        'name="visibility"', 'value="private"', 'value="public"']) assert.ok(html.includes(token), token);
    }
    assert.doesNotMatch(home, /data-scenario|New diagram|Guardrail simulator/);
  });

  it('keeps the trace and receipt simulator with its supporting studies', () => {
    const html = readDistHtml(EXPECTED_ROUTES[4].file);
    for (const scenario of ['shell-bypass', 'symlink-dot-escape', 'interpreter-poisoning', 'clean-exact-git']) {
      assert.ok(
        html.includes(`data-scenario="${scenario}"`),
        `Missing data-scenario="${scenario}" control on /studies`
      );
    }
    for (const tamper of ['valid-ed25519', 'mutate-exit-code', 'unregistered-head-key', 'symmetric-hmac-forge']) {
      assert.ok(
        html.includes(`data-tamper="${tamper}"`),
        `Missing data-tamper="${tamper}" control on /studies`
      );
    }
    for (const token of ['-54%', '20,916 B', '9,544 B', 'onFailure', 'allowManagedHooksOnly']) {
      assert.ok(html.includes(token), `Missing verified metric/control token "${token}" on /studies`);
    }
  });

  it('channels page (/channels) retains all 5 original channels, interactive SVG diagram, node-pinned threads, and diagram composer', () => {
    const html = readDistHtml(EXPECTED_ROUTES[1].file);
    for (const ch of ['arch-critique', 'hook-bypasses', 'crypto-receipts', 'context-diet', 'show-your-harness']) {
      assert.ok(
        html.includes(`data-channel="${ch}"`),
        `Missing channel button data-channel="${ch}" on /channels`
      );
    }
    for (const token of [
      'id="diagram-svg"',
      'Ask question', 'Invite', 'Members', 'name="identity"',
      'name="title"', 'name="body"', 'name="kind"', 'Post answer',
      'data-node-id', '<option value="">All nodes</option>',
      'id="thread-replies-list"',
      'id="thread-reply-form"',
      'id="reply-pin-node"',
      'id="diagram-composer-form"',
      'id="composer-edges"',
      'id="copy-mermaid-btn"',
    ]) {
      assert.ok(html.includes(token), `Missing channels workspace control "${token}" on /channels`);
    }
  });

  it('hub page (/hub) renders all 6 package cards, plane filters, search input, and rule-pack gate', () => {
    const html = readDistHtml(EXPECTED_ROUTES[2].file);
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
    const html = readDistHtml(EXPECTED_ROUTES[3].file);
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
    const html = readDistHtml(EXPECTED_ROUTES[4].file);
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

  it('config lab page (/pricing) renders 100% Free MIT charter and interactive managed-settings.json generator', () => {
    const html = readDistHtml(EXPECTED_ROUTES[5].file);
    for (const token of [
      '100% Free',
      '$0',
      'MIT',
      'managed-settings.json',
      'id="cfg-output"',
      'allowManagedHooksOnly',
    ]) {
      assert.ok(html.includes(token), `Missing free charter/generator element "${token}" on /pricing`);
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

const seed = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/threads.json'), 'utf8'));
const memory = () => {
  const map = new Map();
  return { getItem: key => map.get(key) ?? null, setItem: (key, value) => map.set(key, value) };
};
async function forum(storage) {
  const { openForum } = await import('../src/scripts/forum.js');
  return openForum(seed, storage);
}

describe('local channel membership and questions', () => {
  it('seeds real questions, open problems and answers across all four kinds', () => {
    assert.deepEqual(new Set(seed.threads.map(t => t.kind)), new Set(['Unsolved', 'Theory', 'R&D', 'Starter']));
    assert.deepEqual(new Set(seed.threads.map(t => t.status)), new Set(['Open', 'Answered']));
    for (const t of seed.threads) {
      assert.ok(t.title.endsWith('?') && t.summary.trim() && t.author);
      assert.ok(seed.channels.some(c => c.id === t.channel));
      if (t.status === 'Answered') assert.ok(t.replies.some(r => r.body.trim()));
    }
  });

  it('persists new channels and the creator, and rejects duplicates and invalid fields', async () => {
    const storage = memory();
    const app = await forum(storage);
    const input = { name: 'Build farm', description: 'Compiler issues', visibility: 'public' };
    const channel = app.createChannel(input);
    assert.equal(channel.name, 'build-farm');
    assert.equal(channel.topic, input.description);
    assert.deepEqual(channel.members, [app.view().currentUser]);
    for (const change of [{ name: '#BUILD-farm' }, { name: '  ' }, { description: ' ' }, { visibility: 'everyone' }]) {
      assert.throws(() => app.createChannel({ ...input, ...change }));
    }
    app.switchUser('@leo');
    const reloaded = (await forum(storage)).view();
    assert.equal(reloaded.currentUser, '@leo');
    assert.deepEqual(reloaded.channels.find(c => c.id === channel.id), channel);
  });

  it('omits private channels and their threads, including on reload and direct writes', async () => {
    const storage = memory();
    const app = await forum(storage);
    const before = app.view();
    assert.equal(before.currentUser, '@mira');
    const mine = seed.channels.find(c => c.visibility === 'private' && c.members.includes('@mira'));
    assert.ok(before.channels.some(c => c.id === mine.id));
    assert.ok(seed.channels.some(c => c.visibility === 'private' &&
      !before.channels.some(v => v.id === c.id)));
    const c = app.createChannel({ name: 'bench', description: 'Test logs', visibility: 'private' });
    const input = { title: 'Which baseline?', body: 'Need a control.', kind: 'R&D' };
    const t = app.ask(c.id, input);
    app.switchUser('@leo');
    const other = await forum(storage);
    assert.ok(!other.view().channels.some(x => [c.id, mine.id].includes(x.id)));
    assert.ok(!other.view().threads.some(x => [c.id, mine.id].includes(x.channel)));
    assert.throws(() => other.ask(c.id, input));
    assert.throws(() => other.answer(t.id, 'A guess'));
    assert.throws(() => other.invite(c.id, '@leo'));
  });

  it('invites by handle or email once, restoring access and answers after reload', async () => {
    const storage = memory();
    const app = await forum(storage);
    const c = app.createChannel({ name: 'lab', description: 'Writeups', visibility: 'private' });
    const input = { title: 'Which sample?', body: 'Two traces', kind: 'Theory' };
    assert.throws(() => app.ask(c.id, { ...input, title: ' ' }));
    assert.throws(() => app.ask(c.id, { ...input, kind: 'Other' }));
    const t = app.ask(c.id, input);
    assert.equal(t.status, 'Open');
    assert.equal(t.summary, input.body);
    assert.equal(t.author, '@mira');
    app.invite(c.id, ' @Leo ');
    app.invite(c.id, 'Dev+lab@example.org');
    for (const bad of ['@leo', 'dev+lab@example.org', '@', 'two words', 'bad@']) {
      assert.throws(() => app.invite(c.id, bad));
    }
    app.switchUser('@leo');
    const member = await forum(storage);
    assert.deepEqual(member.view().channels.find(v => v.id === c.id).members,
      ['@mira', '@leo', 'dev+lab@example.org']);
    assert.throws(() => member.answer(t.id, '  '));
    member.answer(t.id, 'Use the first trace.');
    const updated = (await forum(storage)).view().threads.find(v => v.id === t.id);
    assert.equal(updated.status, 'Answered');
    assert.equal(updated.replies[0].author, '@leo');
    assert.equal(updated.replies[0].body, 'Use the first trace.');
  });

  it('keeps previously saved diagrams and replies through a user switch', async () => {
    const storage = memory();
    const diagram = { ...seed.threads[0], id: 'custom-12', channel: 'arch-critique', replies: [] };
    delete diagram.kind;
    delete diagram.status;
    storage.setItem('bndry_v2_custom_threads', JSON.stringify([diagram]));
    storage.setItem('bndry_v2_replies', JSON.stringify({ [diagram.id]: [{ author: '@jo', body: 'Trace this.' }] }));
    (await forum(storage)).switchUser('@leo');
    const item = (await forum(storage)).view().threads.find(t => t.id === diagram.id);
    assert.deepEqual(item.nodes, diagram.nodes);
    assert.equal(item.status, 'Answered');
    assert.equal(item.replies[0].body, 'Trace this.');
  });

  it('keeps seed data intact when storage fails', async () => {
    const app = await forum({ getItem: () => '{', setItem() { throw Error('Full'); } });
    const before = structuredClone(app.view());
    assert.throws(() => app.createChannel({name:'lost', description:'test', visibility:'public'}));
    assert.deepEqual(app.view(), before);
  });
});
