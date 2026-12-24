import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

const root = fileURLToPath(new URL('..', import.meta.url));

function fixture(t) {
  mkdirSync(join(root, '.astro'), { recursive: true });
  const dir = mkdtempSync(join(root, '.astro', 'host-'));
  const children = new Set();
  t.after(async () => {
    await Promise.all([...children].map(stop => stop()));
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  });

  async function start(database, trustProxy) {
    const child = spawn(process.execPath, ['server/serve.mjs'], {
      cwd: root,
      env: { ...process.env, PORT: '0', BNDRY_DB_PATH: database, BNDRY_TRUST_PROXY: trustProxy },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let errors = '';
    child.stderr.setEncoding('utf8').on('data', chunk => { errors += chunk; });
    const closed = once(child, 'close');
    async function stop() {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      await closed;
      children.delete(stop);
    }
    children.add(stop);
    // Let the OS allocate the port on the real listener, without a reservation race.
    const output = await Promise.race([
      once(child.stdout, 'data', { signal: AbortSignal.timeout(10000) }).then(([data]) => String(data)),
      closed.then(() => ''),
    ]);
    const port = output.match(/0\.0\.0\.0:(\d+)/)?.[1];
    return { origin: port && 'http://127.0.0.1:' + port, errors, code: child.exitCode, stop };
  }
  return { database: join(dir, 'nested', 'feed.sqlite'), start };
}

const entry = { username: '@robin', email: 'robin@example.org', phone: '(312) 555-0199' };

const https = origin => ({ Origin: origin.replace(/^http:/, 'https:') });
const http = origin => ({ Origin: origin });
const foreign = () => ({ Origin: 'https://other.example' });
const forwarded = { 'X-Forwarded-Proto': 'https' };
for (const [name, trustProxy, originHeaders, headers, status] of [
  ['accepts HTTPS from a trusted proxy', '1', https, forwarded, 201],
  ['ignores forwarded HTTPS by default', undefined, https, forwarded, 403],
  ['ignores forwarded HTTPS when disabled', '0', https, forwarded, 403],
  ['rejects a foreign origin behind a trusted proxy', '1', foreign, forwarded, 403],
  ['rejects a foreign origin by default', undefined, foreign, forwarded, 403],
  ['ignores a spoofed forwarded host', '1', foreign, { ...forwarded, 'X-Forwarded-Host': 'other.example' }, 403],
  ['requires a scheme header for proxied HTTPS', '1', https, {}, 403],
  ['rejects ambiguous forwarded HTTPS', '1', https, { 'X-Forwarded-Proto': 'https, http' }, 403],
  ['rejects an HTTP origin on forwarded HTTPS', '1', http, forwarded, 403],
  ['accepts plain same-origin HTTP without forwarding', '1', http, {}, 201],
  ['accepts a missing origin behind a trusted proxy', '1', () => ({}), forwarded, 201],
]) {
  test('forum POST ' + name, async t => {
    const { database, start } = fixture(t);
    const host = await start(database, trustProxy);
    assert.ok(host.origin, host.errors);
    const response = await fetch(host.origin + '/api/users', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...originHeaders(host.origin), ...headers },
      body: JSON.stringify(entry),
    });
    assert.equal(response.status, status);
  });
}

test('the Node host serves Astro and keeps a claimed username after restart', async t => {
  const { database, start } = fixture(t);
  const host = await start(database);
  assert.ok(host.origin, host.errors);
  const page = await fetch(host.origin + '/registry?source=test');
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /^text\/html/);
  assert.equal(await page.text(), readFileSync(join(root, 'dist/registry/index.html'), 'utf8'));
  const redirected = await fetch(host.origin + '/guardrails', { redirect: 'manual' });
  assert.equal(redirected.status, 308);
  assert.equal(redirected.headers.get('location'), '/registry');
  assert.equal((await fetch(host.origin + '/health')).status, 200);
  const response = await fetch(host.origin + '/api/users', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: host.origin },
    body: JSON.stringify(entry),
  });
  assert.equal(response.status, 201);
  const saved = await response.json();
  assert.ok(saved.id && saved.createdAt);
  assert.deepEqual(saved, { id: saved.id, username: '@robin', createdAt: saved.createdAt });
  await host.stop();
  assert.equal(readFileSync(database).subarray(0, 15).toString(), 'SQLite format 3');
  const restarted = await start(database);
  assert.ok(restarted.origin, restarted.errors);
  const again = await fetch(restarted.origin + '/api/users', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: restarted.origin },
    body: JSON.stringify({ ...entry, phone: '312-555-0199', email: 'ROBIN@example.org' }),
  });
  assert.equal(again.status, 200);
  assert.deepEqual(await again.json(), saved);
  const forum = await (await fetch(restarted.origin + '/api/forum')).json();
  assert.ok(forum.channels.length >= 5 && forum.threads.length >= 5);
});

test('an unwritable database path fails closed before health can report success', async t => {
  const { database, start } = fixture(t);
  // A file blocking mkdir fails even as root and on Windows.
  writeFileSync(dirname(database), 'occupied');
  const host = await start(database);
  assert.equal(host.origin, undefined);
  assert.equal(host.code, 1);
  assert.match(host.errors, /cannot.*writ.*database/i);
  assert.ok(host.errors.includes(database));
});

test('health returns 503 if the open database file becomes read-only', async t => {
  const { database, start } = fixture(t);
  const host = await start(database);
  assert.ok(host.origin, host.errors);
  try {
    chmodSync(database, 0o444);
    assert.equal((await fetch(host.origin + '/health')).status, 503);
  } finally {
    chmodSync(database, 0o600);
  }
});

test('legacy home discussion links keep the channel, thread and selected node', async t => {
  const { database, start } = fixture(t);
  const host = await start(database);
  for (const query of ['?channel=general', '?thread=path-resolution-boundary&node=resolver']) {
    const response = await fetch(host.origin + '/' + query, { redirect: 'manual' });
    assert.equal(response.status, 302);
    assert.equal(response.headers.get('location'), '/channels' + query);
  }
  const home = await fetch(host.origin + '/?source=test', { redirect: 'manual' });
  assert.equal(home.status, 200);
  assert.equal(await home.text(), readFileSync(join(root, 'dist/index.html'), 'utf8'));
});

test('only built pages and assets are public', async t => {
  const { database, start } = fixture(t);
  const host = await start(database);
  assert.ok(host.origin, host.errors);
  for (const path of ['/', '/channels/', '/registry']) {
    assert.equal((await fetch(host.origin + path)).status, 200, path);
  }
  for (const path of ['/studies', '/hub', '/pricing', '/primitives']) {
    assert.equal((await fetch(host.origin + path)).status, 404, path);
  }
  const icon = await fetch(host.origin + '/favicon.svg', { method: 'HEAD' });
  assert.equal(icon.status, 200);
  assert.equal(icon.headers.get('content-type'), 'image/svg+xml');
  assert.equal(await icon.text(), '');
  for (const path of ['/package.json', '/..%2fserver/serve.mjs', '/data/contributions.sqlite']) {
    assert.equal((await fetch(host.origin + path)).status, 404, path);
  }
});

test('health probes SQLite on each request and fails closed while the database is locked', async t => {
  const { database, start } = fixture(t);
  const host = await start(database);
  assert.ok(host.origin, host.errors);
  const health = () => fetch(host.origin + '/health');
  assert.equal((await health()).status, 200);
  const lock = new DatabaseSync(database);
  try {
    lock.exec('BEGIN EXCLUSIVE');
    const response = await health();
    assert.equal(response.status, 503);
    assert.equal(response.headers.get('cache-control'), 'no-store');
  } finally {
    lock.close();
  }
  assert.equal((await health()).status, 200);
});
