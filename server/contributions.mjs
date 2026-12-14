import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { validateContribution, validateTarget } from '../src/scripts/contributions.js';

const maxBytes = 32 * 1024;

function open(database) {
  const db = new DatabaseSync(database);
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS contributions (
        id TEXT PRIMARY KEY, createdAt TEXT NOT NULL,
        kind TEXT NOT NULL, target TEXT NOT NULL, body TEXT NOT NULL UNIQUE
      );
      CREATE INDEX IF NOT EXISTS feed ON contributions(kind, target);
    `);
    return {
      health: db.prepare("SELECT 1 AS ok FROM sqlite_schema WHERE name = 'contributions'"),
      list: db.prepare('SELECT id, createdAt, body FROM contributions WHERE kind = ? AND target = ? ORDER BY rowid DESC'),
      find: db.prepare('SELECT id, createdAt, body FROM contributions WHERE body = ?'),
      insert: db.prepare('INSERT INTO contributions (id, createdAt, kind, target, body) VALUES (?, ?, ?, ?, ?) ON CONFLICT(body) DO NOTHING'),
      close: () => db.close(),
    };
  } catch (error) {
    db.close();
    throw error;
  }
}

function unpack({ id, createdAt, body }) {
  return { ...JSON.parse(body), id, createdAt };
}

function sameOrigin(req, trustProxy) {
  const { origin, host, 'sec-fetch-site': site } = req.headers;
  if (site && site !== 'same-origin' && site !== 'none') return false;
  // Only the scheme can come from the proxy. Always compare against the request Host.
  const forwardedHttps = trustProxy && req.headers['x-forwarded-proto'] === 'https';
  const scheme = req.socket.encrypted || forwardedHttps ? 'https' : 'http';
  return !origin || origin === scheme + '://' + host;
}

// Mount once on the same local HTTP server as the static site. Keep the DB out of dist and public.
export function createContributionsHandler({ database = join(homedir(), '.bndry-contributions.sqlite') } = {}) {
  const trustProxy = process.env.BNDRY_TRUST_PROXY === '1';
  let store;
  const writes = new Map();
  function storage() {
    return store ??= open(database);
  }

  async function handle(req, res) {
    function send(status, data) {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff' });
      res.end(JSON.stringify(data));
    }

    const url = new URL(req.url, 'http://localhost');
    if (url.pathname !== '/api/contributions') return send(404, { error: 'Not found.' });
    if (!sameOrigin(req, trustProxy)) return send(403, { error: 'Use the same origin.' });
    if (req.method === 'GET') {
      const kind = url.searchParams.get('kind');
      const target = url.searchParams.get('target');
      try { validateTarget(kind, target); }
      catch (error) { return send(400, { error: error.message }); }
      return send(200, storage().list.all(kind, target).map(unpack));
    }
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return send(405, { error: 'Use GET or POST.' });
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
    let data;
    try { data = validateContribution(input); }
    catch (error) { return send(400, { error: error.message }); }

    // Canonical field order makes retries idempotent even after a lost response or restart.
    const body = JSON.stringify(data);
    const db = storage();
    const prior = db.find.get(body);
    if (prior) return send(200, unpack(prior));

    const address = req.socket.remoteAddress;
    const now = Date.now();
    for (const [key, times] of writes) {
      if (times.at(-1) <= now - 60000) writes.delete(key);
    }
    const recent = (writes.get(address) ?? []).filter(time => time > now - 60000);
    if (recent.length >= 10) {
      res.setHeader('Retry-After', Math.ceil((recent[0] + 60000 - now) / 1000));
      return send(429, { error: 'Try again in a minute.' });
    }
    const id = randomUUID();
    const createdAt = new Date(now).toISOString();
    const { changes } = db.insert.run(id, createdAt, data.kind, data.target, body);
    if (!changes) return send(200, unpack(db.find.get(body)));
    writes.set(address, [...recent, now]);
    send(201, { ...data, id, createdAt });
  }

  function handler(req, res) {
    return handle(req, res).catch(() => {
      if (res.headersSent) return res.destroy();
      res.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ error: 'Contribution storage unavailable.' }));
    });
  }
  handler.check = () => storage().health.get()?.ok === 1;
  handler.close = () => store?.close();
  return handler;
}
