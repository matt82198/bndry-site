// Only execute commands that exactly match the reviewed templates. No shell or PR code.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import catalog from '../src/data/catalog.json' with { type: 'json' };

const index = JSON.parse(readFileSync('dist/registry.json'));
assert.equal(index.length, catalog.packages.length);
const pages = ['dist/index.html', 'dist/registry/index.html', ...catalog.packages.map(p => 'dist/packages/' + p.id + '/index.html')].map(path => readFileSync(path, 'utf8'));
const buttons = pages.flatMap(html => Array.from(html.matchAll(/data-copy="([^"]+)"/g), m => m[1].replaceAll('&amp;', '&')))
  .filter(cmd => !cmd.startsWith('{'));
const commands = new Set(catalog.packages.flatMap(p => [p.installCommand, p.npmCommand]).filter(Boolean));
assert.deepEqual(new Set(buttons), commands);
assert.ok(commands.size);
for (const cmd of commands) {
  const cwd = mkdtempSync(join(tmpdir(), 'bndry-install-'));
  try {
    const env = { ...process.env, HOME: cwd, CLAUDE_CONFIG_DIR: join(cwd, 'cfg'), npm_config_ignore_scripts: 'true' };
    function run(file, ...args) {
      if (process.platform === 'win32' && file === 'npm') {
        args.unshift(join(process.execPath, '..', 'node_modules', 'npm', 'bin', 'npm-cli.js'));
        file = process.execPath;
      }
      return execFileSync(file, args, { cwd, env, timeout: 120000, encoding: 'utf8' });
    }
    const marketplace = /^claude plugin marketplace add matt82198\/bndry && claude plugin install ([a-z0-9-]+)@bndry --scope user$/.exec(cmd);
    const npm = /^npm install --save-dev @bndry\.dev\/([a-z0-9-]+)$/.exec(cmd);
    assert.ok(marketplace || npm, cmd);
    const id = (marketplace || npm)[1];
    const entry = index.find(p => p.name === '@bndry.dev/' + id);
    assert.ok(entry && entry.status !== 'in review');
    for (const part of cmd.split(' && ')) run(...part.split(' '));
    if (marketplace) {
      assert.equal(entry.install, cmd);
      const list = JSON.parse(run('claude', 'plugin', 'list', '--json'));
      assert.ok(list.some(p => p.id === id + '@bndry' && p.enabled && p.version === entry.version), id);
    } else {
      const pkg = JSON.parse(readFileSync(join(cwd, 'node_modules', entry.name, 'package.json')));
      assert.equal(pkg.version, entry.version);
      assert.equal(pkg.name, entry.name);
      assert.equal(entry.status, 'on npm');
    }
    console.log('Verified', cmd);
  } finally { rmSync(cwd, { recursive: true, force: true }); }
}
