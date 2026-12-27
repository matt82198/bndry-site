import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const astroDir = fileURLToPath(new URL('../.astro', import.meta.url));

const robin = { username: '@robin', email: 'robin@example.org', recovery: 'a'.repeat(32) };
const sam = { username: '@sam', email: 'sam@example.org', recovery: 'b'.repeat(32) };

// Servers started in a test, so the scratch directory is removed only after every database is closed.
const running = new WeakMap();

test('package stars are per account, reversible and persistent, comments stay on their package', async t => {
  const db = scratch(t);
  const a = await start(t, db);
  const user = await a.join(robin);
  const other = await a.join(sam);
  const star = { userId: user.id, package: 'permissions', starred: true };
  assert.equal((await a.post('/api/stars', { package: 'permissions' })).status, 401);
  assert.equal((await a.post('/api/stars', { ...star, package: 'unknown' })).status, 404);
  for (let i = 0; i < 2; i++) {
    const response = await a.post('/api/stars', star);
    assert.deepEqual(response.body.stars, [{ package: 'permissions', count: 1, mine: 1 }]);
  }
  assert.equal((await a.post('/api/comments', { ...star, body: '  ' })).status, 400);
  assert.equal((await a.post('/api/comments', { ...star, body: 'Works here.' })).status, 201);
  await a.stop();
  const b = await start(t, db);
  assert.deepEqual((await b.get('/api/stars')).body.stars, [{ package: 'permissions', count: 1, mine: 0 }]);
  const added = await b.post('/api/stars', { ...star, userId: other.id });
  assert.equal(added.body.stars[0].count, 2);
  assert.deepEqual((await b.post('/api/stars', { ...star, starred: false })).body.stars,
    [{ package: 'permissions', count: 1, mine: 0 }]);
  assert.deepEqual((await b.get('/api/comments?package=maps')).body.comments, []);
  const [reply] = (await b.get('/api/comments?package=permissions')).body.comments;
  assert.equal(reply.author, robin.username);
  assert.equal(reply.body, 'Works here.');
  assert.ok(!JSON.stringify(reply).includes(user.id));
});

async function start(t, database = ':memory:', options = {}) {
  const { createForumHandler } = await import('../server/forum.mjs');
  const handler = createForumHandler({ database, ...options });
  const server = createServer(handler).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  let open = true;
  async function stop() {
    if (!open) return;
    open = false;
    server.closeAllConnections?.();
    await new Promise(resolve => server.close(resolve));
    handler.close();
  }
  if (!running.has(t)) t.after(async () => { for (const close of running.get(t)) await close(); });
  running.set(t, [...(running.get(t) ?? []), stop]);
  async function post(path, body, headers = {}) {
    const response = await fetch(origin + path, { method: 'POST',
      headers: { 'Content-Type': 'application/json', origin, ...headers }, body: JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  }
  async function get(path, headers = {}) {
    const response = await fetch(origin + path, { headers: { origin, ...headers } });
    return { status: response.status, body: await response.json() };
  }
  async function forum(user) {
    const response = await fetch(origin + '/api/forum', { headers: { origin, 'x-bndry-user-id': user?.id ?? '' } });
    return response.json();
  }
  async function join(fields) {
    const { status, body } = await post('/api/users', fields);
    assert.ok(status === 201 || status === 200, JSON.stringify(body));
    return body;
  }
  return { origin, get, post, forum, join, stop, writeKeys: () => handler.writeKeyCount() };
}

function scratch(t) {
  mkdirSync(astroDir, { recursive: true });
  const dir = mkdtempSync(join(astroDir, 'forum-'));
  t.after(async () => {
    for (const stop of running.get(t) ?? []) await stop();
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  });
  return join(dir, 'forum.sqlite');
}

test('a claimed username returns only an id, and email and recovery key are never stored or served in the clear', async t => {
  const database = scratch(t);
  const api = await start(t, database);
  const { status, body } = await api.post('/api/users', robin);
  assert.equal(status, 201);
  assert.deepEqual(Object.keys(body).sort(), ['createdAt', 'id', 'username']);
  assert.equal(body.username, '@robin');
  assert.ok(!JSON.stringify(body).includes('example.org') && !JSON.stringify(body).includes('5550199'));
  await api.post('/api/users', sam);
  const everything = JSON.stringify(await api.forum(body));
  for (const hidden of [robin.recovery, sam.recovery, 'robin@example.org', 'sam@example.org', '5550199', '4155550100']) {
    assert.ok(!everything.includes(hidden), `${hidden} leaked into the forum view`);
  }
  await api.stop();
  const bytes = readFileSync(database);
  for (const hidden of [robin.recovery, sam.recovery, 'robin@example.org', 'sam@example.org', '3125550199', '4155550100', '555-0199']) {
    assert.ok(!bytes.includes(hidden), `${hidden} is stored in the clear`);
  }
  assert.equal(statSync(join(database, '..', 'bndry-pepper.bin')).size, 32);
});

test('the same username, email and recovery key reclaim the account, however they are written', async t => {
  const api = await start(t);
  const first = await api.join(robin);
  const again = await api.post('/api/users', { username: 'ROBIN', email: ' Robin@Example.ORG ', recovery: robin.recovery });
  assert.equal(again.status, 200);
  assert.deepEqual(again.body, first);
  assert.equal((await api.post('/api/users', { ...robin, recovery: sam.recovery })).status, 409);
  assert.equal((await api.post('/api/users', { ...robin, phone: '3125550100' })).status, 400);
});

test('a username, email or recovery key that belongs to someone else is refused, and so is a seed name', async t => {
  const api = await start(t);
  await api.join(robin);
  const claimed = [
    { ...sam, username: '@robin' },
    { ...sam, email: robin.email },
    { ...sam, recovery: robin.recovery },
    { ...robin, recovery: sam.recovery },
    { ...sam, username: '@mira' },
  ];
  for (const fields of claimed) {
    const { status, body } = await api.post('/api/users', fields);
    assert.equal(status, 409, JSON.stringify(fields));
    assert.match(body.error, /already claimed/);
    assert.ok(!JSON.stringify(body).includes('robin'), 'the error does not say who owns it');
  }
  assert.equal((await api.post('/api/users', sam)).status, 201, 'refusals created nothing');
});

test('the official author handle @bndry cannot be claimed by a visitor', async t => {
  const api = await start(t);
  const { status, body } = await api.post('/api/users', { username: '@bndry', email: 'attacker@example.com', recovery: 'c'.repeat(32) });
  assert.equal(status, 409, JSON.stringify(body));
  assert.match(body.error, /already claimed/);
  assert.equal((await api.post('/api/users', sam)).status, 201, 'the refused claim created nothing');
});

test('registration needs exactly a username, an email and a recovery key, and has no password', async t => {
  const api = await start(t);
  const bad = [
    {}, { username: '@a1', email: 'a@example.org' }, { ...sam, password: 'hunter2' }, { ...sam, username: '@' },
    { ...sam, username: 'two words' }, { ...sam, email: 'not-an-email' }, { ...sam, phone: 'call me' },
    { ...sam, recovery: '12345' }, { ...sam, recovery: 'z'.repeat(32) },
  ];
  for (const fields of bad) assert.equal((await api.post('/api/users', fields)).status, 400, JSON.stringify(fields));
});

test('anyone can read; writes need a claimed id, the same origin, JSON and a sane size', async t => {
  const api = await start(t);
  const view = await api.forum();
  assert.equal(view.currentUser, null);
  assert.ok(view.channels.every(c => c.visibility === 'public'));
  assert.ok(!JSON.stringify(view).includes('rollback-rehearsal-notes'), 'private threads are hidden');
  const writes = [['/api/threads', { channelId: 'boundaries', title: 'x', body: 'y', tag: 'RFC' }],
    ['/api/replies', { threadId: 'double-delivery', body: 'hi' }], ['/api/channels', { name: 'a', description: 'b', visibility: 'public' }],
    ['/api/reactions', { threadId: 'double-delivery', replyId: 'dd-r1', key: 'fire' }]];
  for (const [path, body] of writes) {
    assert.equal((await api.post(path, body)).status, 401, path);
    assert.equal((await api.post(path, { ...body, userId: 'made-up' })).status, 401, path);
  }
  const me = await api.join(robin);
  assert.equal((await api.post('/api/replies', { userId: me.id, threadId: 'double-delivery', body: 'a' },
    { origin: 'https://other.example' })).status, 403);
  const text = await fetch(api.origin + '/api/replies', { method: 'POST', headers: { 'content-type': 'text/plain', origin: api.origin }, body: '{}' });
  assert.equal(text.status, 415);
  assert.equal((await api.post('/api/replies', { userId: me.id, threadId: 'double-delivery', body: 'x'.repeat(40000) })).status, 413);
  assert.equal((await fetch(api.origin + '/api/users', { headers: { origin: api.origin } })).status, 405);
});

test('channels, threads, replies and reactions survive a restart, and private rooms stay private', async t => {
  const database = scratch(t);
  let api = await start(t, database);
  const robinId = await api.join(robin);
  const samId = await api.join(sam);

  const hiddenRoom = await api.post('/api/channels', { userId: robinId.id, name: 'Release Prep', description: 'Rollout notes', visibility: 'private' });
  assert.equal(hiddenRoom.status, 201);
  assert.equal(hiddenRoom.body.id, 'release-prep');
  assert.deepEqual(hiddenRoom.body.members, ['@robin']);
  assert.equal((await api.post('/api/channels', { userId: samId.id, name: 'release-prep', description: 'dup', visibility: 'public' })).status, 409);
  const open = await api.post('/api/channels', { userId: samId.id, name: 'build-farm', description: 'Compilers', visibility: 'public' });
  assert.equal(open.status, 201);

  const plain = await api.post('/api/threads', { userId: robinId.id, channelId: 'release-prep', title: 'Is the downgrade safe?', body: 'Empty tables only.', tag: 'Incident' });
  assert.equal(plain.status, 201);
  const drawn = await api.post('/api/threads', { userId: samId.id, channelId: 'build-farm', title: 'Cache boundary', body: 'Where does it leak?',
    tag: 'Boundary', edges: '[Runner] -> [Cache] : read\n[Runner] --> [Network] : fetch' });
  assert.equal(drawn.status, 201);
  assert.deepEqual(drawn.body.nodes.map(n => n.label), ['Runner', 'Cache', 'Network']);
  assert.equal(drawn.body.edges[1].dashed, true);

  for (const [fields, message] of [
    [{ title: ' ', body: 'x', tag: 'RFC' }, /title/], [{ title: 'x', body: 'y', tag: 'Question' }, /tag/],
    [{ title: 'x', body: 'y', tag: 'RFC', edges: 'nonsense' }, /Line 1/],
  ]) {
    const refused = await api.post('/api/threads', { userId: samId.id, channelId: 'build-farm', ...fields });
    assert.equal(refused.status, 400);
    assert.match(refused.body.error, message);
  }

  // Sam is not in the private room: it is invisible and every write to it is refused.
  assert.ok(!(await api.forum(samId)).channels.some(c => c.id === 'release-prep'));
  assert.ok(!(await api.forum()).channels.some(c => c.id === 'release-prep'));
  for (const [path, body] of [['/api/threads', { channelId: 'release-prep', title: 'x', body: 'y', tag: 'RFC' }],
    ['/api/replies', { threadId: plain.body.id, body: 'sneak' }],
    ['/api/reactions', { threadId: plain.body.id, replyId: 'rehearsal-r1', key: 'fire' }],
    ['/api/channels/invite', { channelId: 'release-prep', invitee: '@sam' }]]) {
    assert.equal((await api.post(path, { userId: samId.id, ...body })).status, 404, path);
  }

  // Invite by registered email: the email resolves to a username and is never shown.
  const invited = await api.post('/api/channels/invite', { userId: robinId.id, channelId: 'release-prep', invitee: 'SAM@example.org' });
  assert.equal(invited.status, 200);
  assert.deepEqual(invited.body, { member: '@sam', members: ['@robin', '@sam'] });
  assert.ok(!JSON.stringify(invited.body).includes('example.org'));
  assert.equal((await api.post('/api/channels/invite', { userId: robinId.id, channelId: 'release-prep', invitee: '@sam' })).status, 409);
  assert.equal((await api.post('/api/channels/invite', { userId: robinId.id, channelId: 'release-prep', invitee: 'stranger@example.org' })).status, 404);
  assert.equal((await api.post('/api/channels/invite', { userId: robinId.id, channelId: 'release-prep', invitee: '(415) 555-0100' })).status, 400, 'phone lookup is disabled');
  assert.equal((await api.post('/api/channels/invite', { userId: robinId.id, channelId: 'release-prep', invitee: '@stranger' })).status, 404, 'an unclaimed handle cannot be added');
  assert.equal((await api.post('/api/channels/invite', { userId: samId.id, channelId: 'build-farm', invitee: '@robin' })).status, 400, 'public rooms need no invite');
  // Failed writes count toward the per-address limit, so restart the server here to start a fresh window.
  await api.stop();
  api = await start(t, database);

  const reply = await api.post('/api/replies', { userId: samId.id, threadId: drawn.body.id, body: 'Pin the cache key.', pinNodeId: 'n2', verdict: 'BOUNDARY-FIX', code: 'key = hash(inputs)' });
  assert.equal(reply.status, 201);
  assert.equal(reply.body.pinLabel, 'Cache');
  assert.equal(reply.body.verdictTone, 'amber');
  for (const fields of [{ pinNodeId: 'n9' }, { verdict: 'LGTM' }, { body: '' }]) {
    assert.equal((await api.post('/api/replies', { userId: samId.id, threadId: drawn.body.id, body: 'ok', ...fields })).status, 400);
  }
  const mine = await api.post('/api/replies', { userId: samId.id, threadId: plain.body.id, body: 'Check row counts first.' });
  assert.equal(mine.status, 201);

  const on = await api.post('/api/reactions', { userId: robinId.id, threadId: 'path-resolution-boundary', replyId: 'path-r1', key: 'fire' });
  assert.equal(on.body.pressed, true);
  assert.equal(on.body.reactions.fire, 1, 'only real reactions count');
  assert.equal(on.body.reacted.fire, true);
  assert.equal((await api.post('/api/reactions', { userId: robinId.id, threadId: 'path-resolution-boundary', replyId: 'path-r1', key: 'bogus' })).status, 400);
  assert.equal((await api.post('/api/reactions', { userId: robinId.id, threadId: 'path-resolution-boundary', replyId: 'dd-r1', key: 'fire' })).status, 404);

  await api.stop();
  api = await start(t, database);
  const afterRobin = await api.forum(robinId);
  const afterSam = await api.forum(samId);
  assert.equal(afterRobin.currentUser, '@robin');
  assert.deepEqual(afterRobin.channels.find(c => c.id === 'release-prep').members, ['@robin', '@sam']);
  assert.ok(afterSam.channels.some(c => c.id === 'release-prep'), 'the invite persisted');
  assert.ok(!(await api.forum()).channels.some(c => c.id === 'release-prep'));
  const saved = afterSam.threads.find(t => t.id === drawn.body.id);
  assert.equal(saved.replies[0].pinNodeId, 'n2');
  assert.equal(saved.replies[0].code, 'key = hash(inputs)');
  const room = afterRobin.threads.find(t => t.id === plain.body.id);
  assert.deepEqual(room.replies.map(r => r.author), ['@sam']);
  const seeded = afterRobin.threads.find(t => t.id === 'path-resolution-boundary').replies.find(r => r.id === 'path-r1');
  assert.equal(seeded.reactions.fire, 1);
  assert.equal(seeded.reacted.fire, true);
  assert.equal(afterSam.threads.find(t => t.id === 'path-resolution-boundary').replies[0].reacted.fire, false);
  const off = await api.post('/api/reactions', { userId: robinId.id, threadId: 'path-resolution-boundary', replyId: 'path-r1', key: 'fire' });
  assert.equal(off.body.pressed, false);
  assert.equal(off.body.reactions.fire ?? 0, 0);
  assert.deepEqual((await api.join(robin)).id, robinId.id, 'the account survives too');
});

test('seeding is idempotent and the pepper file stays put across restarts', async t => {
  const database = scratch(t);
  let api = await start(t, database);
  const first = await api.forum();
  const pepper = readFileSync(join(database, '..', 'bndry-pepper.bin'));
  await api.stop();
  api = await start(t, database);
  const second = await api.forum();
  assert.equal(second.threads.length, first.threads.length);
  assert.equal(second.channels.length, first.channels.length);
  assert.ok(readFileSync(join(database, '..', 'bndry-pepper.bin')).equals(pepper));
});

test('writes are rate limited per address', async t => {
  const api = await start(t);
  const me = await api.join(robin);
  let last;
  for (let i = 0; i < 21; i++) {
    last = await api.post('/api/replies', { userId: me.id, threadId: 'double-delivery', body: 'note ' + i });
    if (last.status === 429) break;
  }
  assert.equal(last.status, 429);
});

test('an unwritable storage path answers 503 and creates nothing beside it', async t => {
  const occupied = join(dirname(scratch(t)), 'occupied-dir');
  mkdirSync(occupied);
  const api = await start(t, occupied);
  assert.equal((await api.post('/api/users', robin)).status, 503);
  assert.ok(!existsSync(join(occupied, '..', 'bndry-pepper.bin')));
});

function withTrustProxy(t, value) {
  const had = Object.hasOwn(process.env, 'BNDRY_TRUST_PROXY');
  const prev = process.env.BNDRY_TRUST_PROXY;
  if (value === undefined) delete process.env.BNDRY_TRUST_PROXY;
  else process.env.BNDRY_TRUST_PROXY = value;
  t.after(() => {
    if (had) process.env.BNDRY_TRUST_PROXY = prev;
    else delete process.env.BNDRY_TRUST_PROXY;
  });
}

test('failed account reclaim attempts count toward the per-address rate limit', async t => {
  const api = await start(t, scratch(t));
  await api.join(robin);
  let last;
  for (let i = 0; i < 25; i++) {
    last = await api.post('/api/users', { ...robin, recovery: String(i).padStart(32, '0') });
    if (last.status === 429) break;
  }
  assert.equal(last.status, 429);
  assert.equal((await api.post('/api/users', robin)).status, 429);
});

test('failed channel invite lookups count toward the per-address rate limit', async t => {
  const api = await start(t, scratch(t));
  const me = await api.join(robin);
  const room = await api.post('/api/channels', {
    userId: me.id, name: 'Invite Limit', description: 'Private room', visibility: 'private',
  });
  assert.equal(room.status, 201);
  let last;
  for (let i = 0; i < 25; i++) {
    last = await api.post('/api/channels/invite', {
      userId: me.id, channelId: room.body.id, invitee: `missing-${i}@example.org`,
    });
    if (last.status === 429) break;
  }
  assert.equal(last.status, 429);
});

test('trusted proxy rate limits each Fly-Client-IP or first X-Forwarded-For client separately', async t => {
  withTrustProxy(t, '1');
  const api = await start(t, scratch(t));
  const clientA = { 'Fly-Client-IP': '203.0.113.10' };
  const clientB = { 'Fly-Client-IP': '198.51.100.20' };
  const me = await api.post('/api/users', robin, clientA);
  assert.equal(me.status, 201);
  let lastA;
  for (let i = 0; i < 21; i++) {
    lastA = await api.post('/api/replies', { userId: me.body.id, threadId: 'double-delivery', body: 'a ' + i }, clientA);
    if (lastA.status === 429) break;
  }
  assert.equal(lastA.status, 429);
  assert.equal((await api.post('/api/replies', { userId: me.body.id, threadId: 'double-delivery', body: 'spoof xff' },
    { ...clientA, 'X-Forwarded-For': '192.0.2.99' })).status, 429, 'Fly-Client-IP wins over X-Forwarded-For');
  const other = await api.post('/api/users', sam, clientB);
  assert.equal(other.status, 201, 'a different Fly-Client-IP has its own bucket');
  assert.equal((await api.post('/api/replies', { userId: me.body.id, threadId: 'double-delivery', body: 'xff fallback blocked' },
    { 'X-Forwarded-For': '192.0.2.55, 203.0.113.10' })).status, 429, 'the rightmost X-Forwarded-For entry is the client');
  assert.equal((await api.post('/api/replies', { userId: other.body.id, threadId: 'double-delivery', body: 'xff fallback ok' },
    { 'X-Forwarded-For': '203.0.113.10, 10.0.0.1' })).status, 201, 'a left X-Forwarded-For entry does not count');
});

test('trusted proxy without Fly-Client-IP keys on the rightmost X-Forwarded-For entry, so a forged left entry shares the bucket', async t => {
  withTrustProxy(t, '1');
  const api = await start(t, scratch(t));
  const proxied = { 'X-Forwarded-For': '198.51.100.1, 203.0.113.10' };
  const me = await api.post('/api/users', robin, proxied);
  assert.equal(me.status, 201);
  for (let i = 0; i < 19; i++) {
    const warm = await api.post('/api/replies', { userId: me.body.id, threadId: 'double-delivery', body: 'warm ' + i }, proxied);
    assert.notEqual(warm.status, 429, 'write ' + (i + 2) + ' of 20 is under the limit');
  }
  const forged = await api.post('/api/replies', { userId: me.body.id, threadId: 'double-delivery', body: 'forged left entry' },
    { 'X-Forwarded-For': '198.51.100.2, 203.0.113.10' });
  assert.equal(forged.status, 429, 'a forged left X-Forwarded-For entry must not open a fresh bucket');
});

test('the write rate-limit tracker never holds more addresses than its cap, and live buckets keep their count', async t => {
  withTrustProxy(t, '1');
  const api = await start(t, scratch(t), { maxWriteKeys: 5 });
  const limited = { 'Fly-Client-IP': '203.0.113.10' };
  let last;
  for (let i = 0; i < 21; i++) {
    last = await api.post('/api/users', {}, limited);
    if (last.status === 429) break;
  }
  assert.equal(last.status, 429);
  for (const ip of ['198.51.100.1', '198.51.100.2', '198.51.100.3', '198.51.100.4']) {
    assert.equal((await api.post('/api/users', {}, { 'Fly-Client-IP': ip })).status, 400);
  }
  assert.ok(api.writeKeys() <= 5);
  assert.equal((await api.post('/api/users', {}, limited)).status, 429, 'a limited address under the cap keeps its count');
  for (let i = 0; i < 30; i++) {
    assert.equal((await api.post('/api/users', {}, { 'Fly-Client-IP': '192.0.2.' + i })).status, 400);
    assert.ok(api.writeKeys() <= 5, 'tracker size stays at or under the cap after write ' + i);
  }
  assert.equal(api.writeKeys(), 5);
});

test('without trusted proxy, spoofed X-Forwarded-For or Fly-Client-IP does not grant a fresh bucket', async t => {
  withTrustProxy(t, undefined);
  const api = await start(t, scratch(t));
  const me = await api.join(robin);
  let last;
  for (let i = 0; i < 21; i++) {
    last = await api.post('/api/replies', { userId: me.id, threadId: 'double-delivery', body: 'note ' + i });
    if (last.status === 429) break;
  }
  assert.equal(last.status, 429);
  assert.equal((await api.post('/api/users', sam, { 'X-Forwarded-For': '198.51.100.77' })).status, 429);
  assert.equal((await api.post('/api/users', sam, { 'Fly-Client-IP': '198.51.100.78' })).status, 429);
});

test('GET /api/registry returns all official @bndry.dev packages and refuses community writes across restart', async t => {
  const database = scratch(t);
  let api = await start(t, database);
  const initial = await api.get('/api/registry');
  assert.equal(initial.status, 200);
  const { packages } = JSON.parse(readFileSync(new URL('../src/data/catalog.json', import.meta.url)));
  const names = initial.body.packages.map(p => p.name).sort();
  assert.deepEqual(names, packages.map(p => p.name).sort());
  assert.partialDeepStrictEqual(
    names,
    [
      '@bndry.dev/claim-binding',
      '@bndry.dev/file-leases',
      '@bndry.dev/gate-inventory',
      '@bndry.dev/hook-guidance',
      '@bndry.dev/maps',
      '@bndry.dev/output-cap',
      '@bndry.dev/permissions',
      '@bndry.dev/receipt-gate',
      '@bndry.dev/review-workflow',
      '@bndry.dev/secret-scanner',
      '@bndry.dev/test-isolation',
      '@bndry.dev/trust-boundary',
    ],
  );
  assert.ok(initial.body.packages.every(p => p.source === 'official'));
  assert.deepEqual(initial.body.feedback, []);

  const payload = {
    name: '@acme/path-guard',
    role: 'Guard',
    version: '0.2.0',
    license: 'MIT',
    summary: 'Blocks writes outside the declared repo root before file edits execute.',
    repoUrl: 'https://github.com/acme/path-guard',
    installCommand: 'claude plugin install path-guard@acme',
    npmCommand: 'npm install @acme/path-guard',
    hooks: ['tool.check', 'PreToolUse'],
    zeroDeps: true,
  };

  assert.equal((await api.post('/api/registry', payload)).status, 405);
  const me = await api.join(robin);
  for (const changes of [{}, { name: '@bndry.dev/spoof' }, { installCommand: 'untrusted' }]) {
    assert.equal((await api.post('/api/registry', { ...payload, ...changes, userId: me.id })).status, 405);
  }
  await api.stop();
  api = await start(t, database);
  assert.deepEqual((await api.get('/api/registry')).body.packages, initial.body.packages);
});

test('GitHub login binds the provider ID, ignores handle changes and never discloses tokens', async t => {
  const github = { clientId: 'app', secret: 'fixture', request: async (url, options) => {
    if (url.endsWith('/access_token')) {
      assert.equal(options.body.get('code_verifier'), 'v'.repeat(64));
      return Response.json({ access_token: 'ephemeral' });
    }
    assert.equal(options.headers.Authorization, 'Bearer ephemeral');
    return Response.json({ id: 245, login: github.login });
  }};
  const api = await start(t, ':memory:', { github });
  assert.deepEqual((await api.get('/api/auth')).body, { clientId: 'app' });
  github.login = 'robin';
  const payload = { code: 'fixture', verifier: 'v'.repeat(64) };
  const a = await api.post('/api/users', payload);
  assert.equal(a.status, 201);
  assert.equal(a.body.username, '@gh-robin');
  github.login = 'newlogin';
  assert.deepEqual((await api.post('/api/users', payload)).body, a.body);
  assert.equal((await api.post('/api/users', { code: 'fixture' })).status, 400);
  assert.ok(!JSON.stringify(a).includes('ephemeral'));
});

test('POST and GET /api/feedback accept feature requests and bug reports, persist across restart, and never leak email or recovery key', async t => {
  const database = scratch(t);
  let api = await start(t, database);

  assert.equal((await api.post('/api/feedback', {
    kind: 'feature', target: 'registry', title: 'Filter by hook', body: 'Allow filtering registry packages by hook point.',
  })).status, 401, 'claiming a username is required');

  const me = await api.join(robin);

  assert.equal((await api.post('/api/feedback', {
    userId: me.id, kind: 'question', target: 'registry', title: 'Bad kind', body: 'This kind is not supported.',
  })).status, 400);

  assert.equal((await api.post('/api/feedback', {
    userId: me.id, kind: 'bug', target: 'unknown-pkg', title: 'Bad target', body: 'This target is not supported.',
  })).status, 400);

  const feat = await api.post('/api/feedback', {
    userId: me.id, kind: 'feature', target: 'registry',
    title: 'Show hook badges on cards', body: 'Display hook names clearly on each registry package card.',
  });
  assert.equal(feat.status, 201, JSON.stringify(feat.body));
  assert.equal(feat.body.kind, 'feature');
  assert.equal(feat.body.author, '@robin');

  const bug = await api.post('/api/feedback', {
    userId: me.id, kind: 'bug', target: '@bndry.dev/permissions',
    title: 'Handle quoted spaces in path rules', body: 'Paths with spaces fail glob matching in rule parsing.',
  });
  assert.equal(bug.status, 201, JSON.stringify(bug.body));
  assert.equal(bug.body.kind, 'bug');
  assert.equal(bug.body.author, '@robin');

  await api.stop();
  api = await start(t, database);

  const list = await api.get('/api/feedback');
  assert.equal(list.status, 200);
  assert.equal(list.body.items.length, 2);
  const serialized = JSON.stringify(list.body);
  assert.ok(serialized.includes('Show hook badges on cards'));
  assert.ok(serialized.includes('Handle quoted spaces in path rules'));
  for (const hidden of ['robin@example.org', '5550199', '3125550199']) {
    assert.ok(!serialized.includes(hidden), `${hidden} leaked into /api/feedback`);
  }

  const reg = await api.get('/api/registry');
  assert.equal(reg.body.feedback.length, 2);
});

test('reactions accept one emoji, preserve real votes across restarts and merge legacy keys', async t => {
  const database = scratch(t);
  let api = await start(t, database);
  const user = await api.join(robin);
  const vote = key => api.post('/api/reactions', { userId: user.id, threadId: 'path-resolution-boundary', replyId: 'path-r1', key });
  const reply = async () => (await api.forum(user)).threads.find(t => t.id === 'path-resolution-boundary').replies[0];
  assert.deepEqual((await reply()).reactions, {});
  for (const key of ['👍🏽', '🧑‍💻', '🇺🇦', '🔥']) assert.equal((await vote(key)).status, 200);
  for (const key of ['text', '👍👍', '<b>', 'constructor', 42, ['🚀']]) assert.equal((await vote(key)).status, 400);
  await api.stop();
  api = await start(t, database);
  assert.equal((await reply()).reacted['👍🏽'], true);
  assert.equal((await vote('fire')).body.pressed, false);
  assert.deepEqual((await reply()).reactions, { '👍🏽': 1, '🧑‍💻': 1, '🇺🇦': 1 });
});
