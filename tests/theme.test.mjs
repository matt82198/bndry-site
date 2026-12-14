import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const css = read('src/styles/global.css').replace(/\/\*[\s\S]*?\*\//g, '');

function declarations(selector) {
  const result = {};
  for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!selectors.split(',').some(s => s.trim() === selector)) continue;
    for (const [, name, value] of body.matchAll(/([\w-]+)\s*:\s*([^;]+)/g)) {
      result[name] = value.trim();
    }
  }
  return result;
}

const theme = declarations(':root');
const resolve = value => value?.replace(/^var\((--[\w-]+)\)$/, (_, token) => theme[token]);

function luminance(hex) {
  assert.match(hex ?? '', /^#(?:[\da-f]{3}|[\da-f]{6})$/i, 'Expected a literal theme color');
  const digits = hex.length === 4 ? hex.slice(1).replace(/./g, '$&$&') : hex.slice(1);
  const [r, g, b] = digits.match(/../g).map(pair => {
    const c = parseInt(pair, 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function checkContrast(fg, bg, floor) {
  const a = luminance(fg);
  const b = luminance(bg);
  const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  assert.ok(ratio >= floor, fg + ' on ' + bg + ' measured ' + ratio + ', need ' + floor);
  return ratio.toFixed(2);
}

test('all text, focus and control colors meet AA on panels, rails and selections', t => {
  const surfaces = ['surface', 'bg', 'bg-code', 'bg-panel', 'bg-rail', 'selection'];
  t.diagnostic(surfaces.join(' / '));
  for (const name of ['text', 'text-muted', 'text-dim', 'active', 'emerald', 'amber', 'crimson', 'indigo', 'border-bright']) {
    const fg = theme['--' + name];
    const ratios = surfaces.map(bg => checkContrast(fg, theme['--' + bg], name === 'border-bright' ? 3 : 4.5));
    t.diagnostic(name + ' ' + ratios.join(' / '));
  }
  assert.equal(declarations(':focus-visible').outline, '2px solid var(--active)');
  assert.equal(declarations('::placeholder').color, 'var(--text-dim)');
});

test('primary buttons use the approved opaque fills independently of body text', t => {
  const normal = declarations('.btn.primary');
  const hover = { ...normal, ...declarations('.btn.primary:hover') };
  assert.equal(normal.background, 'var(--btn-primary-bg)');
  assert.equal(normal['border-color'], 'var(--border-bright)');
  for (const [rule, expected] of [[normal, '#4056b4'], [hover, '#36414f']]) {
    const fill = resolve(rule.background);
    assert.equal(fill, expected);
    assert.match(resolve(rule.color), /^(white|#fff|#ffffff)$/i);
    t.diagnostic('white on ' + fill + ' ' + checkContrast('#ffffff', fill, 4.5));
  }
});

test('the built header pairs the shield with the current section on every route', () => {
  assert.match(read('dist/favicon.svg'), /M32 11L50 19V33/);
  for (const page of ['', 'channels/', 'hub/', 'primitives/', 'studies/', 'pricing/']) {
    const html = read('dist/' + page + 'index.html');
    const header = html.match(/<header\b[^>]*>[\s\S]*?<\/header>/)[0];
    assert.match(header, /class="brand-mark"[^>]*>\s*<img [^>]*src="\/favicon.svg"/);
    assert.match(header, /class="brand-badge">free · open</);
    const current = [...header.matchAll(/aria-current="(\w+)"/g)];
    assert.deepEqual(current.map(m => m[1]), [!page || page === 'channels/' ? 'location' : 'page']);
  }
});

test('native fields and dialogs use the dark scheme and opaque surfaces', () => {
  assert.equal(theme['color-scheme'], 'dark');
  assert.equal(theme['--surface'], '#111723');
  for (const selector of ['textarea', 'input:not([type=checkbox])', 'select', 'dialog']) {
    assert.equal(resolve(declarations(selector).background), theme['--surface'], selector);
  }
});

test('directory, room and preview share a dot grid and distinguish dashed risks', () => {
  for (const selector of ['#live-diagrams .diagram-canvas-wrap', '.drawing .viewport', '#composer #composer-preview']) {
    const { background } = declarations(selector);
    assert.match(background, /radial-gradient\(circle[\s\S]*18px 18px/);
    assert.match(background, /var\(--bg-code\)$/);
  }
  const edge = declarations('.diagram-svg .edge path');
  const risk = declarations('.diagram-svg .edge.risk path');
  assert.equal(resolve(edge.stroke), theme['--indigo']);
  assert.equal(resolve(risk.stroke), theme['--crimson']);
  assert.match(risk['stroke-dasharray'], /^[1-9]\d* [1-9]\d*$/);
});
