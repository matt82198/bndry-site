import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

function fixture(t) {
  const dir = mkdtempSync(resolve('.astro', 'host-'));
  const children = new Set();
  t.after(async () => {
    await Promise.all([...children].map(stop => stop()));
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  });

  async function start(database) {
    const child = spawn(process.execPath, ['server/serve.mjs'], {
      env: { ...process.env, PORT: '0', BNDRY_DB_PATH: database },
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

test('the Node host serves Astro and reads a same-origin contribution after restart', async t => {
  const { database, start } = fixture(t);
  const host = await start(database);
  assert.ok(host.origin, host.errors);
  const page = await fetch(host.origin + '/primitives?source=test');
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /^text\/html/);
  assert.equal(await page.text(), readFileSync('dist/primitives/index.html', 'utf8'));
  assert.equal((await fetch(host.origin + '/health')).status, 200);
  const entry = {
    kind: 'vector', target: 'mbt:v2', handle: '@robin', title: 'Missing path',
    note: 'Checked on disk', payload: { query: 'missing.txt', expected: 'absence' },
  };
  const response = await fetch(host.origin + '/api/contributions', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: host.origin },
    body: JSON.stringify(entry),
  });
  assert.equal(response.status, 201);
  const saved = await response.json();
  assert.ok(saved.id && saved.createdAt);
  assert.deepEqual(saved, { ...entry, id: saved.id, createdAt: saved.createdAt });
  await host.stop();
  assert.equal(readFileSync(database).subarray(0, 15).toString(), 'SQLite format 3');
  const restarted = await start(database);
  assert.ok(restarted.origin, restarted.errors);
  const feed = await fetch(restarted.origin + '/api/contributions?kind=vector&target=mbt%3Av2');
  assert.equal(feed.status, 200);
  assert.deepEqual(await feed.json(), [saved]);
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

test('only built pages and assets are public', async t => {
  const { database, start } = fixture(t);
  const host = await start(database);
  assert.ok(host.origin, host.errors);
  for (const path of ['/', '/channels/', '/studies', '/hub', '/pricing']) {
    assert.equal((await fetch(host.origin + path)).status, 200, path);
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
