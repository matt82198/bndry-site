import { accessSync, constants, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { createForumHandler } from './forum.mjs';

const root = resolve(import.meta.dirname, '..');
const dist = join(root, 'dist');
const database = resolve(process.env.BNDRY_DB_PATH || join(root, 'data', 'contributions.sqlite'));
const port = Number(process.env.PORT ?? 8080);
const forum = createForumHandler({ database });

// Keep the small static build in memory. Requests never become filesystem paths.
const types = {
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
};
const files = new Map();
for (const entry of readdirSync(dist, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile()) continue;
  const file = join(entry.parentPath, entry.name);
  const path = '/' + relative(dist, file).split(sep).join('/');
  const asset = { body: readFileSync(file), type: types[extname(file)] ?? 'application/octet-stream' };
  files.set(path, asset);
  if (path.endsWith('/index.html')) {
    files.set(path.slice(0, -'index.html'.length), asset);
    files.set(path.slice(0, -'/index.html'.length), asset);
  }
}

function checkDatabase() {
  accessSync(dirname(database), constants.W_OK);
  if (!forum.check()) throw new Error('SQLite probe failed');
  accessSync(database, constants.W_OK);
  // A privileged process may pass access() even when the file is marked read-only.
  if (!(statSync(database).mode & 0o222)) throw new Error('Read-only database file');
}

try {
  const path = relative(dist, database);
  if (!isAbsolute(path) && !path.startsWith('..' + sep)) {
    throw new Error('Keep the database outside dist');
  }
  mkdirSync(dirname(database), { recursive: true });
  checkDatabase();
} catch (error) {
  console.error(`Cannot open a writable SQLite database at ${database}: ${error.message}`);
  process.exit(1);
}

const server = createServer((req, res) => {
  let url;
  try {
    url = new URL(req.url, 'http://localhost');
  } catch {
    return res.writeHead(400).end();
  }
  const { pathname: path, searchParams } = url;
  if (path.startsWith('/api/')) return forum(req, res);
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return res.writeHead(405, { Allow: 'GET, HEAD' }).end();
  }
  if (path === '/health') {
    res.setHeader('Cache-Control', 'no-store');
    try {
      checkDatabase();
      return res.writeHead(200).end('ok');
    } catch {
      return res.writeHead(503).end('unavailable');
    }
  }
  // Bookmarks made before the Registry became the home page.
  if (path === '/' && (searchParams.has('thread') || searchParams.has('channel'))) {
    return res.writeHead(302, { Location: '/channels' + url.search }).end();
  }
  if (path === '/guardrails' || path === '/guardrails/') {
    return res.writeHead(308, { Location: '/registry' }).end();
  }
  const asset = files.get(path);
  if (!asset) return res.writeHead(404).end('Not found');
  res.writeHead(200, {
    'Content-Type': asset.type,
    'Content-Length': asset.body.length,
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(asset.body);
});

server.on('close', forum.close);
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close());
server.listen(port, '0.0.0.0', () => {
  console.log('Listening on http://0.0.0.0:' + server.address().port);
});
