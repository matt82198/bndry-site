import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { Server } from 'node:http';
import { join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

// Only the tables, table arrays and scalar values used in fly.toml.
function readConfig() {
  const config = {};
  let table = config;
  for (const raw of readFileSync(new URL('../fly.toml', import.meta.url), 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const array = line.match(/^\[\[([\w.]+)\]\]$/);
    const section = line.match(/^\[([\w.]+)\]$/);
    if (array) {
      table = {};
      (config[array[1]] ??= []).push(table);
    } else if (section) {
      table = config[section[1]] = {};
    } else {
      const [, key, value] = line.match(/^(\w+)\s*=\s*(.+)$/);
      table[key] = JSON.parse(value);
    }
  }
  return config;
}

test('Fly keeps SQLite directly inside the only volume', () => {
  const { mounts, env } = readConfig();
  assert.equal(mounts.length, 1);
  const file = env.BNDRY_DB_PATH;
  assert.ok(posix.isAbsolute(file));
  assert.equal(posix.dirname(posix.normalize(file)), mounts[0].destination);
});

test('Fly enables HTTPS forwarding for the forum handler', () => {
  assert.equal(readConfig().env.BNDRY_TRUST_PROXY, '1');
});

function runtimeInstructions() {
  const dockerfile = readFileSync(new URL('../Dockerfile', import.meta.url), 'utf8');
  return dockerfile.split(/^FROM /m).at(-1).split(/\r?\n/).map(line => line.trim());
}

test('the image prepares the SQLite directory before switching to node', () => {
  const dir = posix.dirname(readConfig().env.BNDRY_DB_PATH);
  const runtime = runtimeInstructions();
  const user = runtime.findIndex(line => line.startsWith('USER '));
  assert.equal(runtime[user], 'USER node');
  const commands = runtime.slice(0, user).filter(line => line.startsWith('RUN '))
    .flatMap(line => line.slice(4).split(/\s*&&\s*/));
  const mkdir = commands.indexOf('mkdir ' + dir);
  assert.ok(mkdir >= 0);
  assert.ok(commands.indexOf('chown node:node ' + dir) > mkdir);
});

test('the container fixes mount ownership before dropping privileges to run the server', () => {
  const dir = readConfig().mounts[0].destination;
  const runtime = runtimeInstructions();
  assert.equal(runtime.findLast(line => line.startsWith('USER ')), 'USER root');
  const entry = runtime.findLast(line => line.startsWith('ENTRYPOINT '));
  const [shell, flag, script, arg0] = JSON.parse(entry.slice('ENTRYPOINT '.length));
  assert.deepEqual([shell, flag, arg0], ['sh', '-c', '--']);
  assert.deepEqual(script.split(/\s*&&\s*/), [
    'chown node:node ' + dir,
    'chmod u+rwx ' + dir,
    'exec setpriv --reuid=node --regid=node --init-groups "$@"',
  ]);
});

test('Fly uses the default Node port and probes the live SQLite health route', async t => {
  const config = readConfig();
  const [check] = config['http_service.checks'];
  assert.equal(config.http_service.force_https, true);
  assert.equal(check.method, 'GET');
  assert.equal(check.path, '/health');

  // Observe the real default without competing for port 8080 on the test host.
  const astro = fileURLToPath(new URL('../.astro', import.meta.url));
  mkdirSync(astro, { recursive: true });
  const dir = mkdtempSync(join(astro, 'fly-'));
  const env = process.env;
  let server;
  t.after(async () => {
    process.env = env;
    if (server) {
      server.closeAllConnections?.();
      await new Promise(resolve => server.close(resolve));
    }
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  });
  process.env = { ...env, BNDRY_DB_PATH: join(dir, 'test.sqlite') };
  delete process.env.PORT;
  const listen = Server.prototype.listen;
  t.mock.method(Server.prototype, 'listen', function (port) {
    assert.equal(config.http_service.internal_port, port);
    server = this;
    return listen.call(this, 0, '127.0.0.1');
  });
  await import('../server/serve.mjs');
  if (!server.listening) await once(server, 'listening');
  const response = await fetch('http://127.0.0.1:' + server.address().port + check.path);
  assert.equal(response.status, 200);
  assert.equal(await response.text(), 'ok');
});

// Every file the server loads at run time must be copied into the final image stage.
test('the runtime image contains every source file the server imports', () => {
  const runtime = readFileSync(new URL('../Dockerfile', import.meta.url), 'utf8').split(/^FROM /m).at(-1);
  assert.match(runtime, /^COPY --from=build \/app\/src\/data\/ \.\/src\/data\/$/m, 'the API must use the catalog refreshed in the build stage');
  const copied = runtime.split(/\r?\n/).filter(line => /^COPY\s/.test(line) && !line.includes('--from='))
    .flatMap(line => line.trim().split(/\s+/).slice(1, -1).map(source => source.replace(/^\.\//, '').replace(/\/$/, '')));
  // Include the verified multi-stage copy above in the import walk.
  copied.push('src/data');
  const inImage = file => copied.some(source => file === source || file.startsWith(source + '/'));

  const needed = new Set();
  function visit(file) {
    if (needed.has(file)) return;
    needed.add(file);
    const code = readFileSync(new URL('../' + file, import.meta.url), 'utf8');
    const dir = posix.dirname(file);
    for (const [, spec] of code.matchAll(/(?:from\s+|import\s*\(\s*|new URL\(\s*)['"](\.{1,2}\/[^'"]+)['"]/g)) {
      const target = posix.normalize(posix.join(dir, spec));
      if (target.startsWith('src/') || target.startsWith('server/')) visit(target);
    }
  }
  for (const file of readdirSync(new URL('../server/', import.meta.url)).filter(name => name.endsWith('.mjs'))) {
    visit('server/' + file);
  }
  const fromSrc = [...needed].filter(file => file.startsWith('src/'));
  assert.ok(fromSrc.includes('src/scripts/identity.js') && fromSrc.includes('src/data/threads.json'), 'the walk found the real imports');
  for (const file of fromSrc) assert.ok(inImage(file), `${file} is imported by the server but not copied into the image`);
});
