import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readme, artwork } from '../src/scripts/guide.js';
import catalog from '../src/data/catalog.json' with { type: 'json' };

test('package guides, links, discussion, stars and commands agree with catalog availability', () => {
  const registry = readFileSync('dist/registry/index.html', 'utf8');
  for (const pkg of catalog.packages) {
    const url = '/packages/' + pkg.id;
    assert.ok(registry.includes('href="' + url + '"'));
    const page = readFileSync('dist' + url + '/index.html', 'utf8');
    for (const section of ['readme', 'architecture', 'discussion']) assert.ok(page.includes('id="' + section + '"'));
    for (const attr of ['data-star','data-comment-form']) assert.ok(page.includes(attr + '="' + pkg.id + '"'));
    assert.equal(page.includes('class="markdown"'), pkg.status !== 'in review');
    assert.equal(page.includes('Copy Claude Code command'), Boolean(pkg.installCommand));
    assert.equal(page.includes('Copy npm command'), Boolean(pkg.npmCommand));
    if (pkg.id === 'permissions') assert.match(page, /<iframe sandbox(?:="")? referrerpolicy="no-referrer"/);
  }
});

test('markdown keeps safe links and examples, embedded HTML cannot run scripts or make requests', () => {
  const html = readme('# Guide\n\n[usage](./examples) <script>bad()</script><img src=x onerror=bad()>\n\n[unsafe](javascript:alert)', 'https://github.com/a/b/');
  assert.match(html, /href="https:\/\/github.com\/a\/b\/examples"/);
  assert.doesNotMatch(html, /javascript:|script>|onerror|<img/);
  const art = artwork('<b onclick="bad()">OK</b><a href="https://example.com">X</a><script>bad()</script>', 'p{color:blue}</style><script>bad()</script>');
  assert.match(art, /default-src 'none'/);
  assert.doesNotMatch(art, /<script|onclick|href=/);
});
