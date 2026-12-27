import { githubIdentity } from './github.mjs';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { parseGraph } from '../src/scripts/composer.js';
import { normalizeEmail, normalizeUsername, validateRegistration } from '../src/scripts/identity.js';
import { reactionEmoji, reactionKey, THREAD_TAGS, VERDICTS, validateFeedback } from '../src/scripts/rules.js';

const seed = JSON.parse(readFileSync(new URL('../src/data/threads.json', import.meta.url), 'utf8'));
const catalog = JSON.parse(readFileSync(new URL('../src/data/catalog.json', import.meta.url), 'utf8'));
const officialPackages = catalog.packages.map(p => ({ ...p, source: 'official', author: '@bndry' }));
const maxBytes = 32 * 1024;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Seed names belong to people who never registered. Nobody may claim them, or they could read the private room.
// The official packages are attributed to their author handle, so that handle belongs to bndry and no visitor may claim it.
const reserved = new Set(seed.channels.flatMap(c => c.members)
  .concat(seed.threads.flatMap(t => [t.author, ...t.replies.map(r => r.author)]))
  .concat(officialPackages.map(p => p.author)));

function pepperFor(database) {
  if (database === ':memory:') return randomBytes(32);
  const file = join(dirname(database), 'bndry-pepper.bin');
  if (!existsSync(file)) {
    try { writeFileSync(file, randomBytes(32), { flag: 'wx', mode: 0o600 }); }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
  }
  const key = readFileSync(file);
  if (key.length !== 32) throw new Error('Invalid pepper file.');
  return key;
}

function open(database) {
  const db = new DatabaseSync(database);
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE,
        email_hash TEXT NOT NULL UNIQUE, phone_hash TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS channels (
        id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, topic TEXT NOT NULL,
        visibility TEXT NOT NULL, created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS members (
        channel_id TEXT NOT NULL, username TEXT NOT NULL, PRIMARY KEY (channel_id, username)
      );
      CREATE TABLE IF NOT EXISTS threads (
        id TEXT PRIMARY KEY, channel_id TEXT NOT NULL, tag TEXT NOT NULL, title TEXT NOT NULL,
        body TEXT NOT NULL, author TEXT NOT NULL, created_at TEXT NOT NULL, nodes TEXT NOT NULL, edges TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS replies (
        id TEXT PRIMARY KEY, thread_id TEXT NOT NULL, author TEXT NOT NULL, body TEXT NOT NULL,
        pin_node TEXT, verdict TEXT, code TEXT, created_at TEXT NOT NULL, base TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS reactions (
        reply_id TEXT NOT NULL, username TEXT NOT NULL, key TEXT NOT NULL, PRIMARY KEY (reply_id, username, key)
      );
      CREATE TABLE IF NOT EXISTS package_stars (
        package TEXT NOT NULL, username TEXT NOT NULL, PRIMARY KEY(package, username)
      );
      CREATE TABLE IF NOT EXISTS package_comments (
        id INTEGER PRIMARY KEY, package TEXT NOT NULL, author TEXT NOT NULL,
        body TEXT NOT NULL, created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS package_history ON package_comments(package, id);
      CREATE TABLE IF NOT EXISTS registry_packages (
        id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, role TEXT NOT NULL, version TEXT NOT NULL,
        license TEXT NOT NULL, summary TEXT NOT NULL, install_command TEXT NOT NULL, npm_command TEXT,
        repo_url TEXT NOT NULL, hooks TEXT NOT NULL, zero_deps INTEGER NOT NULL, author TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS feedback (
        id TEXT PRIMARY KEY, kind TEXT NOT NULL, target TEXT NOT NULL, title TEXT NOT NULL,
        body TEXT NOT NULL, author TEXT NOT NULL, created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS thread_channel ON threads(channel_id, created_at);
      CREATE INDEX IF NOT EXISTS reply_thread ON replies(thread_id, created_at);
      CREATE INDEX IF NOT EXISTS registry_created ON registry_packages(created_at);
      CREATE INDEX IF NOT EXISTS feedback_created ON feedback(created_at);
    `);
    const addChannel = db.prepare('INSERT OR IGNORE INTO channels (id, name, topic, visibility, created_at) VALUES (?, ?, ?, ?, ?)');
    const addMember = db.prepare('INSERT OR IGNORE INTO members (channel_id, username) VALUES (?, ?)');
    const addThread = db.prepare('INSERT OR IGNORE INTO threads (id, channel_id, tag, title, body, author, created_at, nodes, edges) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
    const addReply = db.prepare('INSERT OR IGNORE INTO replies (id, thread_id, author, body, pin_node, verdict, code, created_at, base) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
    const stamp = '2026-12-01T00:00:00.000Z';
    for (const c of seed.channels) {
      addChannel.run(c.id, c.name, c.topic, c.visibility, stamp);
      for (const member of c.members) addMember.run(c.id, member);
    }
    for (const t of seed.threads) {
      addThread.run(t.id, t.channel, t.tag, t.title, t.summary, t.author, t.createdAt,
        JSON.stringify(t.nodes ?? []), JSON.stringify(t.edges ?? []));
      for (const r of t.replies) {
        addReply.run(r.id, t.id, r.author, r.body, r.pinNodeId ?? null, r.verdict ?? null, r.code ?? null,
          r.createdAt, '{}');
      }
    }
    return {
      db,
      health: db.prepare("SELECT 1 AS ok FROM sqlite_schema WHERE name = 'users'"),
      userById: db.prepare('SELECT id, username, created_at AS createdAt FROM users WHERE id = ?'),
      userByName: db.prepare('SELECT id, username, created_at AS createdAt FROM users WHERE username = ?'),
      userByEmail: db.prepare('SELECT id, username, created_at AS createdAt FROM users WHERE email_hash = ?'),
      userByRecovery: db.prepare('SELECT id, username, created_at AS createdAt FROM users WHERE phone_hash = ?'),
      addUser: db.prepare('INSERT INTO users (id, username, email_hash, phone_hash, created_at) VALUES (?, ?, ?, ?, ?)'),
      channels: db.prepare('SELECT id, name, topic, visibility FROM channels ORDER BY rowid'),
      channel: db.prepare('SELECT id, name, topic, visibility FROM channels WHERE id = ?'),
      channelByName: db.prepare('SELECT id FROM channels WHERE name = ?'),
      addChannel: db.prepare('INSERT INTO channels (id, name, topic, visibility, created_at) VALUES (?, ?, ?, ?, ?)'),
      members: db.prepare('SELECT channel_id AS channel, username FROM members ORDER BY rowid'),
      addMember,
      threads: db.prepare('SELECT * FROM threads ORDER BY created_at DESC, rowid DESC'),
      thread: db.prepare('SELECT * FROM threads WHERE id = ?'),
      addThread,
      replies: db.prepare('SELECT * FROM replies ORDER BY created_at, rowid'),
      addReply,
      stars: db.prepare('SELECT package, COUNT(*) AS count, MAX(username = ?) AS mine FROM package_stars GROUP BY package'),
      star: db.prepare('INSERT OR IGNORE INTO package_stars (package, username) VALUES (?, ?)'),
      unstar: db.prepare('DELETE FROM package_stars WHERE package = ? AND username = ?'),
      comments: db.prepare('SELECT id, author, body, created_at AS createdAt FROM package_comments WHERE package = ? ORDER BY id DESC LIMIT 100'),
      comment: db.prepare('INSERT INTO package_comments (package, author, body, created_at) VALUES (?, ?, ?, ?)'),
      reactions: db.prepare('SELECT reply_id AS reply, username, key FROM reactions'),
      hasReaction: db.prepare('SELECT 1 AS found FROM reactions WHERE reply_id = ? AND username = ? AND key = ?'),
      addReaction: db.prepare('INSERT INTO reactions (reply_id, username, key) VALUES (?, ?, ?)'),
      removeReaction: db.prepare('DELETE FROM reactions WHERE reply_id = ? AND username = ? AND key = ?'),
      countReaction: db.prepare('SELECT key, COUNT(*) AS n FROM reactions WHERE reply_id = ? GROUP BY key'),
      feedbackList: db.prepare('SELECT * FROM feedback ORDER BY created_at DESC, rowid DESC'),
      addFeedback: db.prepare('INSERT INTO feedback (id, kind, target, title, body, author, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'),
      close: () => db.close(),
    };
  } catch (error) {
    db.close();
    throw error;
  }
}

function sameOrigin(req, trustProxy) {
  const { origin, host, 'sec-fetch-site': site } = req.headers;
  if (site && site !== 'same-origin' && site !== 'none') return false;
  // Only the scheme can come from the proxy. Always compare against the request Host.
  const forwardedHttps = trustProxy && req.headers['x-forwarded-proto'] === 'https';
  const scheme = req.socket.encrypted || forwardedHttps ? 'https' : 'http';
  return !origin || origin === scheme + '://' + host;
}

// Behind a trusted proxy the socket address is the proxy's, so key on the client address it supplies.
function clientAddress(req, trustProxy) {
  if (trustProxy) {
    const fly = typeof req.headers['fly-client-ip'] === 'string' ? req.headers['fly-client-ip'].trim() : '';
    if (fly) return fly;
    // The trusted proxy appends the address it saw to the right; entries to the left are client-supplied.
    const forwarded = typeof req.headers['x-forwarded-for'] === 'string'
      ? (req.headers['x-forwarded-for'].split(',').map(entry => entry.trim()).filter(Boolean).pop() ?? '') : '';
    if (forwarded) return forwarded;
  }
  return req.socket.remoteAddress;
}

function text(value, label, max) {
  if (typeof value !== 'string' || !value.trim() || value.length > max || value.includes('\0')) {
    throw new HttpError(400, 'Enter ' + label + ' (up to ' + max + ' characters).');
  }
  return value.trim();
}

function optionalText(value, label, max) {
  return value === undefined || value === null || value === '' ? null : text(value, label, max);
}

// Mount once on the same local HTTP server as the static site. Keep the DB out of dist and public.
// Most distinct addresses the write rate-limit tracker holds at once. Oldest-inserted entries go first.
export const WRITE_KEY_CAP = 10000;

export function createForumHandler({ database = join(homedir(), '.bndry-forum.sqlite'), maxWriteKeys = WRITE_KEY_CAP, github = { clientId: process.env.GITHUB_CLIENT_ID, secret: process.env.GITHUB_CLIENT_SECRET } } = {}) {
  const trustProxy = process.env.BNDRY_TRUST_PROXY === '1';
  let store;
  let pepper;
  const writes = new Map();
  function storage() {
    if (!store) {
      store = open(database);
      try { pepper = pepperFor(database); }
      catch (error) { store.close(); store = undefined; throw error; }
    }
    return store;
  }
  const hash = (kind, value) => createHmac('sha256', pepper).update(kind + '\0' + value).digest('hex');

  function visibleChannels(s, username) {
    const members = new Map();
    for (const { channel, username: name } of s.members.all()) {
      if (!members.has(channel)) members.set(channel, []);
      members.get(channel).push(name);
    }
    return s.channels.all().map(c => ({ ...c, members: members.get(c.id) ?? [] }))
      .filter(c => c.visibility === 'public' || (username && c.members.includes(username)))
      .map(c => c.visibility === 'public' ? { ...c, members: [] } : c);
  }

  function channelFor(s, id, username) {
    const found = visibleChannels(s, username).find(c => c.id === id);
    if (!found) throw new HttpError(404, 'Channel unavailable.');
    return found;
  }

  function counts(reply, username, rows) {
    const reactions = {};
    const reacted = {};
    // Old seed totals in replies.base are not votes. Only count rows from users.
    for (const row of rows) {
      if (row.reply !== reply.id) continue;
      reactions[row.key] = (reactions[row.key] ?? 0) + 1;
      reacted[row.key] = Boolean(reacted[row.key] || row.username === username);
    }
    return { reactions, reacted };
  }

  function shapeReply(s, reply, nodes, username, rows) {
    const pin = nodes.find(n => n.id === reply.pin_node);
    const out = {
      id: reply.id, author: reply.author, body: reply.body, createdAt: reply.created_at,
      ...counts(reply, username, rows),
    };
    if (pin) Object.assign(out, { pinNodeId: pin.id, pinLabel: pin.label });
    if (reply.verdict) Object.assign(out, { verdict: reply.verdict, verdictTone: VERDICTS[reply.verdict] });
    if (reply.code) out.code = reply.code;
    return out;
  }

  function snapshot(s, username) {
    const channels = visibleChannels(s, username);
    const open = new Set(channels.map(c => c.id));
    const rows = s.reactions.all();
    const replies = s.replies.all();
    const threads = s.threads.all().filter(t => open.has(t.channel_id)).map(t => {
      const nodes = JSON.parse(t.nodes);
      return {
        id: t.id, channel: t.channel_id, tag: t.tag, title: t.title, summary: t.body, author: t.author,
        createdAt: t.created_at, nodes, edges: JSON.parse(t.edges),
        replies: replies.filter(r => r.thread_id === t.id).map(r => shapeReply(s, r, nodes, username, rows)),
      };
    });
    return { currentUser: username ?? null, channels, threads };
  }

  function threadFor(s, id, username) {
    const found = s.thread.get(id);
    if (!found) throw new HttpError(404, 'Thread unavailable.');
    channelFor(s, found.channel_id, username);
    return found;
  }

  function userFrom(s, id) {
    const user = typeof id === 'string' ? s.userById.get(id) : undefined;
    if (!user) throw new HttpError(401, 'Claim a username first.');
    return user;
  }

  // Keep the existing NOT NULL columns. Domain separation prevents a legacy
  // phone digest, a local key or an email from matching a GitHub identity.
  async function register(s, input) {
    if (Object.hasOwn(input, 'code')) {
      let profile;
      try { profile = await githubIdentity(input, github); }
      catch { throw new HttpError(400, 'GitHub sign-in failed. Try again.'); }
      const external = hash('github', profile.id);
      const existing = s.userByRecovery.get(external);
      if (existing) return [200, existing];
      let username = '@gh-' + profile.login.slice(0, 29);
      if (reserved.has(username) || s.userByName.get(username)) username = '@gh-' + randomBytes(10).toString('hex');
      const user = { id: randomUUID(), username, createdAt: new Date().toISOString() };
      s.addUser.run(user.id, username, hash('github-user', profile.id), external, user.createdAt);
      return [201, user];
    }
    let fields;
    try { fields = validateRegistration(input); }
    catch (error) { throw new HttpError(400, error.message); }
    const taken = new HttpError(409, 'That username, email or recovery key is already claimed.');
    if (reserved.has(fields.username)) throw taken;
    const emailHash = hash('email', fields.email);
    const recoveryHash = hash('recovery', fields.recovery);
    const byName = s.userByName.get(fields.username);
    const byEmail = s.userByEmail.get(emailHash);
    const byRecovery = s.userByRecovery.get(recoveryHash);
    if (!byName && !byEmail && !byRecovery) {
      const user = { id: randomUUID(), username: fields.username, createdAt: new Date().toISOString() };
      s.addUser.run(user.id, user.username, emailHash, recoveryHash, user.createdAt);
      return [201, user];
    }
    // The same three values from another browser reclaim the account. Anything partial is refused.
    if (byName && byEmail && byRecovery && byName.id === byEmail.id && byName.id === byRecovery.id) return [200, byName];
    throw taken;
  }

  function createChannel(s, user, input) {
    const slug = text(input.name, 'a channel name', 40).replace(/^#/, '').toLowerCase().replace(/\s+/g, '-');
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw new HttpError(400, 'Use letters, numbers and single hyphens.');
    if (!['public', 'private'].includes(input.visibility)) throw new HttpError(400, 'Choose public or private.');
    const topic = text(input.description, 'a description', 200);
    if (s.channelByName.get(slug) || s.channel.get(slug)) throw new HttpError(409, 'Choose another channel name.');
    s.addChannel.run(slug, slug, topic, input.visibility, new Date().toISOString());
    s.addMember.run(slug, user.username);
    return { id: slug, name: slug, topic, visibility: input.visibility, members: input.visibility === 'private' ? [user.username] : [] };
  }

  function invite(s, user, input) {
    const channel = channelFor(s, input.channelId, user.username);
    if (channel.visibility !== 'private') throw new HttpError(400, 'Public channels are open to everyone.');
    const value = text(input.invitee, 'a username or email', 128);
    const lookup = new HttpError(404, 'Could not find that person. Ask them to claim a username first.');
    let username;
    try {
      if (value.includes('@') && !value.startsWith('@')) {
        username = s.userByEmail.get(hash('email', normalizeEmail(value)))?.username;
      } else {
        username = s.userByName.get(normalizeUsername(value))?.username;
      }
    } catch { throw new HttpError(400, 'Use a username like @river.'); }
    if (!username) throw lookup;
    if (channel.members.includes(username)) throw new HttpError(409, username + ' is already a member.');
    s.addMember.run(channel.id, username);
    return { member: username, members: [...channel.members, username] };
  }

  function createThread(s, user, input) {
    const channel = channelFor(s, input.channelId, user.username);
    if (!THREAD_TAGS.includes(input.tag)) throw new HttpError(400, 'Choose a tag.');
    let graph = { nodes: [], edges: [] };
    if (typeof input.edges === 'string' && input.edges.trim()) {
      try { graph = parseGraph(input.edges); } catch (error) { throw new HttpError(400, error.message); }
    }
    const thread = {
      id: 'thread-' + randomUUID(), channel_id: channel.id, tag: input.tag, title: text(input.title, 'a title', 160),
      body: text(input.body, 'the details', 8000), author: user.username, created_at: new Date().toISOString(),
    };
    s.addThread.run(thread.id, thread.channel_id, thread.tag, thread.title, thread.body, thread.author,
      thread.created_at, JSON.stringify(graph.nodes), JSON.stringify(graph.edges));
    return snapshot(s, user.username).threads.find(t => t.id === thread.id);
  }

  function createReply(s, user, input) {
    const thread = threadFor(s, input.threadId, user.username);
    const nodes = JSON.parse(thread.nodes);
    const pin = input.pinNodeId || null;
    if (pin && !nodes.some(n => n.id === pin)) throw new HttpError(400, 'Choose a node on this diagram.');
    const verdict = input.verdict || null;
    if (verdict && !Object.hasOwn(VERDICTS, verdict)) throw new HttpError(400, 'Choose a critique tag.');
    const reply = {
      id: 'reply-' + randomUUID(), author: user.username, body: text(input.body, 'a reply', 8000),
      code: optionalText(input.code, 'a code example', 8000), created_at: new Date().toISOString(),
    };
    s.addReply.run(reply.id, thread.id, reply.author, reply.body, pin, verdict, reply.code, reply.created_at, '{}');
    return shapeReply(s, { ...reply, pin_node: pin, verdict, base: '{}' }, nodes, user.username, []);
  }

  function react(s, user, input) {
    const thread = threadFor(s, input.threadId, user.username);
    const reply = s.replies.all().find(r => r.id === input.replyId && r.thread_id === thread.id);
    if (!reply) throw new HttpError(404, 'Reply unavailable.');
    const emoji = reactionEmoji(input.key);
    if (typeof emoji !== 'string' || emoji.length > 32 || !/^\p{RGI_Emoji}$/v.test(emoji)) {
      throw new HttpError(400, 'Choose one emoji.');
    }
    const key = reactionKey(emoji);
    const had = Boolean(s.hasReaction.get(reply.id, user.username, key));
    if (had) s.removeReaction.run(reply.id, user.username, key);
    else s.addReaction.run(reply.id, user.username, key);
    const rows = s.reactions.all();
    return { pressed: !had, ...counts(reply, user.username, rows) };
  }

  function shapeFeedbackRow(row) {
    return {
      id: row.id,
      kind: row.kind,
      target: row.target,
      title: row.title,
      body: row.body,
      author: row.author,
      createdAt: row.created_at,
    };
  }

  function packageName(id) {
    if (!officialPackages.some(p => p.id === id)) throw new HttpError(404, 'Unknown package.');
    return id;
  }

  function registrySnapshot(s) {
    return {
      packages: officialPackages,
      feedback: s.feedbackList.all().map(shapeFeedbackRow),
    };
  }

  function submitFeedback(s, user, input) {
    let fields;
    try { fields = validateFeedback(input); }
    catch (error) { throw new HttpError(400, error.message); }
    const row = {
      id: 'fb-' + randomUUID(),
      kind: fields.kind,
      target: fields.target,
      title: fields.title,
      body: fields.body,
      author: user.username,
      created_at: new Date().toISOString(),
    };
    s.addFeedback.run(row.id, row.kind, row.target, row.title, row.body, row.author, row.created_at);
    return shapeFeedbackRow(row);
  }

  async function handle(req, res) {
    function send(status, data) {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff' });
      res.end(JSON.stringify(data));
    }
    const path = new URL(req.url, 'http://localhost').pathname;
    const routes = {
      '/api/auth': ['GET'], '/api/forum': ['GET'], '/api/users': ['POST'], '/api/channels': ['POST'], '/api/channels/invite': ['POST'],
      '/api/threads': ['POST'], '/api/replies': ['POST'], '/api/reactions': ['POST'],
      '/api/stars': ['GET', 'POST'], '/api/comments': ['GET', 'POST'],
      '/api/registry': ['GET'], '/api/feedback': ['GET', 'POST'],
    };
    if (!Object.hasOwn(routes, path)) return send(404, { error: 'Not found.' });
    if (!sameOrigin(req, trustProxy)) return send(403, { error: 'Use the same origin.' });
    if (!routes[path].includes(req.method)) {
      res.setHeader('Allow', routes[path].join(', '));
      return send(405, { error: 'Use ' + routes[path].join(' or ') + '.' });
    }
    try {
      if (req.method === 'GET') {
        if (path === '/api/auth') return send(200, { clientId: github.secret ? github.clientId : null });
        const s = storage();
        if (path === '/api/registry') return send(200, registrySnapshot(s));
        if (path === '/api/feedback') return send(200, { items: s.feedbackList.all().map(shapeFeedbackRow) });
        const id = req.headers['x-bndry-user-id'];
        const user = typeof id === 'string' && id ? s.userById.get(id) : undefined;
        if (path === '/api/stars') return send(200, { stars: s.stars.all(user?.username ?? '') });
        if (path === '/api/comments') {
          const pkg = packageName(new URL(req.url, 'http://localhost').searchParams.get('package'));
          return send(200, { comments: s.comments.all(pkg) });
        }
        return send(200, snapshot(s, user?.username));
      }
      if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] ?? '')) {
        return send(415, { error: 'Send JSON.' });
      }
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > maxBytes) return send(413, { error: 'Submission too large.' });
        chunks.push(chunk);
      }
      let input;
      try { input = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
      catch { return send(400, { error: 'Invalid JSON.' }); }
      if (!input || typeof input !== 'object' || Array.isArray(input)) return send(400, { error: 'Send a JSON object.' });

      const address = clientAddress(req, trustProxy);
      const now = Date.now();
      for (const [key, times] of writes) {
        if (times.at(-1) <= now - 60000) writes.delete(key);
      }
      const recent = (writes.get(address) ?? []).filter(time => time > now - 60000);
      if (recent.length >= 20) {
        res.setHeader('Retry-After', Math.ceil((recent[0] + 60000 - now) / 1000));
        return send(429, { error: 'Try again in a minute.' });
      }
      // Count every write attempt before the handler runs, whatever the outcome.
      // Expired keys are already gone from the loop above; at the cap, evict the oldest-inserted key.
      if (!writes.has(address) && writes.size >= maxWriteKeys) writes.delete(writes.keys().next().value);
      writes.set(address, [...recent, now]);

      const s = storage();
      let status = 201;
      let data;
      if (path === '/api/users') {
        [status, data] = await register(s, input);
      } else {
        const user = userFrom(s, input.userId);
        if (path === '/api/stars') {
          const pkg = packageName(input.package);
          if (typeof input.starred !== 'boolean') throw new HttpError(400, 'Specify a star state.');
          (input.starred ? s.star : s.unstar).run(pkg, user.username);
          return send(200, { stars: s.stars.all(user.username) });
        }
        if (path === '/api/comments') {
          const pkg = packageName(input.package);
          s.comment.run(pkg, user.username, text(input.body, 'a comment', 3000), new Date().toISOString());
          return send(201, { comments: s.comments.all(pkg) });
        }
        if (path === '/api/channels') data = createChannel(s, user, input);
        else if (path === '/api/channels/invite') { data = invite(s, user, input); status = 200; }
        else if (path === '/api/threads') data = createThread(s, user, input);
        else if (path === '/api/replies') data = createReply(s, user, input);
        else if (path === '/api/feedback') data = submitFeedback(s, user, input);
        else { data = react(s, user, input); status = 200; }
      }
      return send(status, data);
    } catch (error) {
      if (error instanceof HttpError) return send(error.status, { error: error.message });
      throw error;
    }
  }

  function handler(req, res) {
    return handle(req, res).catch(() => {
      if (res.headersSent) return res.destroy();
      res.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ error: 'Forum storage unavailable.' }));
    });
  }
  handler.check = () => storage().health.get()?.ok === 1;
  handler.close = () => store?.close();
  handler.writeKeyCount = () => writes.size;
  return handler;
}
