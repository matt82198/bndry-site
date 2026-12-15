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
  '@matt82198/bndry-permissions',
  '@matt82198/bndry-hook-guidance',
  '@matt82198/bndry-maps',
  '@matt82198/bndry-review-workflow',
  '@matt82198/aesop: verify-receipt',
  '@matt82198/aesop: event-store and G13',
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

function liveChannelHtml() {
  return readDistHtml(EXPECTED_ROUTES[1].file)
    .replace(/<template\b[^>]*>[\s\S]*?<\/template>/gi, '');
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
      if (pkg.testsPassing !== null) {
        assert.equal(typeof pkg.testsPassing, 'number', `${pkg.name}.testsPassing must be a measured number or null`);
        assert.ok(pkg.testsPassing > 0, `${pkg.name}.testsPassing must be > 0`);
      }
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

  it('groups Channels, Registry, Primitives, Studies and Config lab once in primary navigation', () => {
    const labels = ['Channels', 'Registry', 'Primitives', 'Studies', 'Config lab'];
    for (const { route, file } of EXPECTED_ROUTES) {
      const html = readDistHtml(file);
      const header = html.match(/<header\b[^>]*>[\s\S]*?<\/header>/)[0];
      const footer = html.match(/<footer\b[^>]*>[\s\S]*?<\/footer>/)[0];
      const nav = header.match(/<nav\b[^>]*aria-label="Primary"[^>]*>([\s\S]*?)<\/nav>/)[1];
      const links = [...nav.matchAll(/<a\b([^>]*)>([^<]*)<\/a>/g)];
      assert.deepEqual(links.map(m => m[2]), labels, route);
      assert.equal(links.map(m => m[0]).join(''), nav.trim().replace(/>\s+</g, '><'), route);
      const current = links.filter(m => m[1].includes('aria-current='));
      assert.equal(current.length, 1, route);
      const activePath = route === '/channels' ? '/' : route;
      assert.ok(current[0][1].includes(`href="${activePath}"`), route);
      for (const label of labels) {
        assert.equal((header + footer).split('>' + label + '</a>').length - 1, 1, route + ' ' + label);
      }
    }
  });

  it('leads with direct channel links and keeps the labs in primary navigation', () => {
    const home = readDistHtml(EXPECTED_ROUTES[0].file);
    assert.match(home, /<h1[^>]*>Channels<\/h1>/);
    for (const token of ['id="home-channel-preview"', 'data-home-thread', '100% Free']) {
      assert.ok(home.includes(token), 'Missing directory element ' + token);
    }
    for (const { file } of EXPECTED_ROUTES) {
      const html = readDistHtml(file);
      const nav = html.match(/<nav[^>]*aria-label="Primary"[^>]*>([\s\S]*?)<\/nav>/)?.[1];
      assert.deepEqual(Array.from(nav.matchAll(/href="([^"]+)"/g), m => m[1]),
        ['/', '/hub', '/primitives', '/studies', '/pricing'], 'Channels must lead back to the directory followed by the labs');
      assert.match(nav, />Channels<\/a>/);
      for (const route of EXPECTED_ROUTES.slice(2)) {
        assert.ok(nav.includes(`href="${route.route}"`) && !html.split('<footer')[1].includes(`href="${route.route}"`));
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
    const html = liveChannelHtml();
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
      'data-node-id', 'id="node-select"', '<option value="">All nodes</option>',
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

function parseHexColor(hex) {
  const clean = hex.trim().replace(/^#/, '');
  const full = clean.length === 3 ? clean.split('').map(c => c + c).join('') : clean;
  return [0, 2, 4].map(i => parseInt(full.slice(i, i + 2), 16));
}

function relativeLuminance(hex) {
  const [r, g, b] = parseHexColor(hex).map(v => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function primaryColors(css, selector, vars, inheritedText) {
  let background;
  let text = inheritedText;
  for (const [, selectors, declarations] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!selectors.split(',').some(s => s.trim() === selector)) continue;
    for (const declaration of declarations.split(';')) {
      const match = declaration.trim().match(/^(background(?:-color)?|color)\s*:\s*(.*)$/);
      if (match?.[1] === 'color') text = match[2];
      else if (match) background = match[2];
    }
  }
  function resolve(value) {
    const token = value?.match(/^var\(\s*--([\w-]+)\s*\)$/)?.[1];
    return token ? vars[token] : value;
  }
  const bg = resolve(background);
  const fg = resolve(text);
  assert.match(bg ?? '', /^#(?:[\da-f]{3}|[\da-f]{6})$/i, `Missing or unresolved ${selector} background`);
  assert.match(fg ?? '', /^(?:white|#fff|#ffffff)$/i, `${selector} text must be white`);
  return { bg, fg };
}

function contrastRatio(fg, bg) {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

describe('channels-first forum polish, accessibility, contrast, and E2E flows', () => {
  it('renders live graph filters, jumps, zoom and optional diagram composition', async () => {
    const html = liveChannelHtml();
    const stage = html.match(/<article[^>]*id="question"[^>]*>([\s\S]*?)<\/article>/)?.[1];
    assert.ok(stage, 'Missing thread view');
    for (const token of ['System diagram', 'id="diagram-svg"', 'id="copy-mermaid-btn"',
      'data-zoom=', 'data-filter-node=', 'data-node-id=']) assert.ok(stage.includes(token), token);
    const composer = html.match(/<dialog[^>]*id="composer"[^>]*>([\s\S]*?)<\/dialog>/)?.[1];
    assert.match(composer, /id="composer-edges"/);
    assert.match(composer, /data-template="mcp-sandbox"/);
    const { answers } = await import('../src/scripts/discussion.js');
    const graph = seed.threads[0];
    const renderedReplies = answers(graph.replies, graph.nodes);
    assert.ok(renderedReplies.includes(graph.replies[0].body), 'Replies must still render answer text');
    assert.match(renderedReplies, /data-jump-node="queue"/);
  });

  it('keeps plain answers free of pins and preserves Studies and Config copy', async () => {
    const { answers } = await import('../src/scripts/discussion.js');
    const plain = seed.threads.find(t => !t.nodes?.length && t.replies.length);
    const html = answers(plain.replies, plain.nodes);
    assert.ok(html.includes(plain.replies[0].body));
    assert.doesNotMatch(html, /data-jump-node|data-pin-node/);

    const studiesHtml = readDistHtml(EXPECTED_ROUTES[4].file);
    assert.ok(!studiesHtml.includes('Critique diagram'), 'Stale "Critique diagram" copy remains on /studies');
    const pricingHtml = readDistHtml(EXPECTED_ROUTES[5].file);
    assert.ok(!pricingHtml.includes('Questions, diagrams and answers'), 'Stale diagram wording remains on /pricing');
  });

  it('uses user-facing copy in the create-channel dialog with no developer notes', () => {
    for (const { route, file } of EXPECTED_ROUTES.slice(0, 2)) {
      const html = readDistHtml(file);
      const createDialog = html.match(/<dialog[^>]*id="create"[^>]*>([\s\S]*?)<\/dialog>/)?.[1];
      assert.ok(createDialog, `Missing <dialog id="create"> on ${route}`);
      assert.doesNotMatch(createDialog, /demo user|filtered by/i, `Developer-note wording found in create dialog on ${route}`);
      assert.match(createDialog, /invited|invite/i, `Create dialog should explain private channel access in user-facing terms on ${route}`);
    }
  });

  it('uses consistent tabular sans-serif numerals in the Open column instead of monospace slashed zero', () => {
    const workspaceCss = fs.readFileSync(path.join(ROOT, 'src', 'styles', 'workspace.css'), 'utf8');
    const totalMatches = workspaceCss.match(/\.total\s*\{[^}]+\}/g) || [];
    assert.ok(totalMatches.length > 0, 'Missing .total rule in workspace.css');
    for (const rule of totalMatches) {
      assert.ok(!rule.includes('--font-mono'), `.total must not use --font-mono (slashed zero mismatch): ${rule}`);
    }
    assert.ok(
      totalMatches.some(rule => rule.includes('tabular-nums')),
      '.total must declare font-variant-numeric: tabular-nums for consistent numerals'
    );
  });

  it('traps focus, closes on Escape, and restores focus to opener in modal dialogs', async () => {
    const { wireDialogs } = await import('../src/scripts/dialogs.js');

    function makeControl(name) {
      const listeners = new Map();
      return {
        name,
        isConnected: true,
        disabled: false,
        focused: false,
        focus() {
          this.focused = true;
          doc.activeElement = this;
        },
        addEventListener(type, fn) {
          listeners.set(type, [...(listeners.get(type) || []), fn]);
        },
        dispatch(type, event = {}) {
          for (const fn of listeners.get(type) || []) fn(event);
        },
        closest() { return null; },
      };
    }

    const trigger = makeControl('open-create');
    trigger.dataset = { open: 'create' };
    const firstInput = makeControl('name');
    const cancelBtn = makeControl('cancel');
    const submitBtn = makeControl('submit');
    const output = { textContent: 'Old error' };
    let formResetCount = 0;
    const form = { reset() { formResetCount += 1; } };
    const dialogListeners = new Map();
    const dialog = {
      id: 'create',
      open: false,
      showModal() {
        this.open = true;
        firstInput.focus();
      },
      close() {
        if (!this.open) return;
        this.open = false;
        for (const fn of dialogListeners.get('close') || []) fn({});
      },
      querySelector(sel) {
        if (sel === '[data-cancel]') return cancelBtn;
        if (sel === 'output') return output;
        if (sel === 'form') return form;
        return null;
      },
      querySelectorAll() {
        return [firstInput, cancelBtn, submitBtn];
      },
      addEventListener(type, fn) {
        dialogListeners.set(type, [...(dialogListeners.get(type) || []), fn]);
      },
      dispatch(type, event = {}) {
        for (const fn of dialogListeners.get(type) || []) fn(event);
      },
    };

    const doc = {
      activeElement: trigger,
      querySelector(sel) { return sel === '#create' ? dialog : null; },
      querySelectorAll(sel) {
        if (sel === '[data-open]') return [trigger];
        if (sel === 'dialog') return [dialog];
        return [];
      },
    };

    wireDialogs(doc);

    // Open dialog from trigger
    trigger.focus();
    trigger.dispatch('click');
    assert.equal(dialog.open, true, 'Dialog should open via showModal()');
    assert.equal(doc.activeElement, firstInput, 'Focus should move into opened dialog');

    // Tab at last focusable wraps to first
    submitBtn.focus();
    let prevented = false;
    dialog.dispatch('keydown', { key: 'Tab', shiftKey: false, preventDefault() { prevented = true; } });
    assert.equal(prevented, true, 'Tab on last element should preventDefault to trap focus');
    assert.equal(doc.activeElement, firstInput, 'Tab on last element should wrap to first focusable element');

    // Shift+Tab at first focusable wraps to last
    firstInput.focus();
    prevented = false;
    dialog.dispatch('keydown', { key: 'Tab', shiftKey: true, preventDefault() { prevented = true; } });
    assert.equal(prevented, true, 'Shift+Tab on first element should preventDefault to trap focus');
    assert.equal(doc.activeElement, submitBtn, 'Shift+Tab on first element should wrap to last focusable element');

    // Escape closes dialog and restores focus to trigger
    let escPrevented = false;
    dialog.dispatch('keydown', { key: 'Escape', preventDefault() { escPrevented = true; } });
    assert.equal(escPrevented, true, 'Escape should be handled cleanly');
    assert.equal(dialog.open, false, 'Escape should close dialog');
    assert.equal(output.textContent, '', 'Closing dialog should clear alert output');
    assert.equal(formResetCount, 1, 'Closing dialog should reset form');
    assert.equal(doc.activeElement, trigger, 'Closing dialog should restore focus to the opener button');

    // Visible focus ring & toggle aria-pressed checks on built pages
    const globalCss = fs.readFileSync(GLOBAL_CSS_PATH, 'utf8');
    assert.match(globalCss, /:focus-visible\s*\{[^}]*outline:\s*2px\s+solid/, 'global.css must define a visible 2px focus-visible outline');
    const hubHtml = readDistHtml(EXPECTED_ROUTES[2].file);
    assert.ok(hubHtml.includes('aria-pressed="true"'), 'Hub filter buttons must expose aria-pressed state');
    const studiesHtml = readDistHtml(EXPECTED_ROUTES[4].file);
    assert.ok(studiesHtml.includes('aria-pressed="true"'), 'Simulator toggle buttons must expose aria-pressed state');
  });

  it('meets WCAG AA contrast ratios (>= 4.5:1 text, >= 3:1 control borders and focus rings) in global.css', () => {
    const css = fs.readFileSync(GLOBAL_CSS_PATH, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const vars = {};
    for (const match of css.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-fA-F]{3,6})\s*;/g)) {
      vars[match[1]] = match[2];
    }
    const surfaces = ['surface', 'bg', 'bg-code', 'bg-panel'];
    const textTokens = ['text', 'text-muted', 'text-dim', 'active', 'emerald', 'amber', 'crimson'];

    for (const fg of textTokens) {
      for (const bg of surfaces) {
        const ratio = contrastRatio(vars[fg], vars[bg]);
        assert.ok(
          ratio >= 4.5,
          `WCAG AA text contrast failure: --${fg} (${vars[fg]}) on --${bg} (${vars[bg]}) = ${ratio.toFixed(2)}:1 (need >= 4.5:1)`
        );
      }
    }
    assert.ok(
      contrastRatio(vars['active'], vars['selection']) >= 4.5,
      `--active on --selection must meet 4.5:1 (got ${contrastRatio(vars['active'], vars['selection']).toFixed(2)}:1)`
    );
    const primary = primaryColors(css, '.btn.primary', vars);
    const hover = primaryColors(css, '.btn.primary:hover', vars, primary.fg);
    for (const [selector, bg] of [['.btn.primary', primary.bg], ['.btn.primary:hover', hover.bg]]) {
      const ratio = contrastRatio('#ffffff', bg);
      assert.ok(ratio >= 4.5, `White on ${selector} ${bg} = ${ratio.toFixed(2)}:1 (need >= 4.5:1)`);
    }

    for (const bg of surfaces) {
      const borderRatio = contrastRatio(vars['border-bright'], vars[bg]);
      assert.ok(
        borderRatio >= 3.0,
        `WCAG AA control border contrast failure: --border-bright (${vars['border-bright']}) on --${bg} (${vars[bg]}) = ${borderRatio.toFixed(2)}:1 (need >= 3.0:1)`
      );
      const focusRatio = contrastRatio(vars['active'], vars[bg]);
      assert.ok(
        focusRatio >= 3.0,
        `WCAG AA focus ring contrast failure: --active (${vars['active']}) on --${bg} (${vars[bg]}) = ${focusRatio.toFixed(2)}:1 (need >= 3.0:1)`
      );
    }
    assert.match(css, /::placeholder\s*\{[^}]*opacity:\s*1/, '::placeholder must set opacity: 1 for Firefox WCAG AA contrast');
  });

  it('posts questions and answers end-to-end across public and private channels, survives reload, and enforces membership', async () => {
    const storage = memory();

    // 1. Public channel: ask question, post two answers, survive reload
    const session1 = await forum(storage);
    const pubQ = session1.ask('debugging', {
      title: 'Why does the test runner hang on Windows?',
      body: 'A child process inherits stdout and never closes.',
      kind: 'Unsolved',
    });
    assert.equal(pubQ.status, 'Open');
    assert.equal(pubQ.author, '@mira');

    session1.answer(pubQ.id, 'Close inherited stdio handles or pass stdio: ignore.');
    session1.switchUser('@leo');
    const session2 = await forum(storage);
    session2.answer(pubQ.id, 'Also check for unref() on background timers.');

    const reloadedPublic = (await forum(storage)).view();
    const foundPub = reloadedPublic.threads.find(t => t.id === pubQ.id);
    assert.ok(foundPub, 'Public question must survive reload');
    assert.equal(foundPub.status, 'Answered');
    assert.equal(foundPub.replies.length, 2);
    assert.equal(foundPub.replies[0].author, '@mira');
    assert.equal(foundPub.replies[1].author, '@leo');

    // 2. Private channel: creator asks & answers -> non-member blocked -> invited member can see, ask, answer -> survives reload
    const leoApp = await forum(storage);
    assert.equal(leoApp.view().currentUser, '@leo');
    const privChannel = leoApp.createChannel({
      name: 'release-prep',
      description: 'Internal rollout checklist',
      visibility: 'private',
    });
    const privQ = leoApp.ask(privChannel.id, {
      title: 'Is the schema migration reversible?',
      body: 'Checking downgrade script behavior on empty tables.',
      kind: 'R&D',
    });
    leoApp.answer(privQ.id, 'Verified on staging snapshot.');

    // Switch to non-member @mira and reload
    leoApp.switchUser('@mira');
    const miraBlocked = await forum(storage);
    assert.ok(!miraBlocked.view().channels.some(c => c.id === privChannel.id), 'Non-member must not see private channel');
    assert.ok(!miraBlocked.view().threads.some(t => t.id === privQ.id), 'Non-member must not see private thread');
    assert.throws(() => miraBlocked.ask(privChannel.id, { title: 'Sneak in?', body: 'Nope', kind: 'Starter' }));
    assert.throws(() => miraBlocked.answer(privQ.id, 'Unauthorized answer'));

    // Invite @mira as @leo, then switch to @mira and reload
    miraBlocked.switchUser('@leo');
    const leoInvite = await forum(storage);
    leoInvite.invite(privChannel.id, '@mira');
    leoInvite.switchUser('@mira');

    const miraMember = await forum(storage);
    const visiblePriv = miraMember.view().threads.find(t => t.id === privQ.id);
    assert.ok(visiblePriv, 'Invited member must see private question after reload');
    assert.equal(visiblePriv.replies.length, 1);

    const miraQ = miraMember.ask(privChannel.id, {
      title: 'Should we snapshot before step 2?',
      body: 'Takes 40 seconds on replica.',
      kind: 'Starter',
    });
    miraMember.answer(privQ.id, 'Confirmed rollback leaves indexes intact.');

    // Reload as @leo and verify both @mira's question and answer persisted
    miraMember.switchUser('@leo');
    const finalReload = (await forum(storage)).view();
    const finalPrivQ = finalReload.threads.find(t => t.id === privQ.id);
    assert.equal(finalPrivQ.replies.length, 2);
    assert.equal(finalPrivQ.replies[1].author, '@mira');
    assert.ok(finalReload.threads.some(t => t.id === miraQ.id), 'Invited member question must survive reload');
  });
});

describe('bndry.dev registry tells the truth about what can be installed', () => {
  const catalog = JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf8'));
  const PUBLIC_INSTALL = /matt82198\/bndry\b|@matt82198\/aesop\b/;
  const PRIVATE_OR_UNOWNED = ['claude-scripts', 'aesop-code-review', 'PolyForm-Noncommercial', '@bndry/', 'matt82198/hook-guidance#'];

  it('lists only MIT packages whose install commands point at public sources', () => {
    assert.equal(catalog.marketplace, 'matt82198/bndry');
    for (const pkg of catalog.packages) {
      assert.equal(pkg.license, 'MIT', `${pkg.name} license`);
      assert.match(pkg.installCommand, PUBLIC_INSTALL, `${pkg.name} install command`);
      for (const needle of PRIVATE_OR_UNOWNED) {
        for (const field of ['name', 'legacyAlias', 'summary', 'installCommand', 'testCommand', 'citation']) {
          assert.ok(!pkg[field].includes(needle), `${pkg.name}.${field} mentions ${needle}`);
        }
      }
    }
  });

  it('keeps private repositories and unowned names out of every built page', () => {
    for (const { route, file } of EXPECTED_ROUTES) {
      const html = readDistHtml(file);
      for (const needle of PRIVATE_OR_UNOWNED) {
        assert.ok(!html.includes(needle), `${route} still mentions ${needle}`);
      }
    }
  });
});
