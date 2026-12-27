import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const marketplace = 'matt82198/bndry';
const registry = 'https://registry.npmjs.org/';
const timeout = () => AbortSignal.timeout(20000);

export function catalogRequest(url, init, token, request = fetch) {
  if (!token) return request(url, init);
  const raw = 'https://raw.githubusercontent.com/' + marketplace + '/';
  const headers = { authorization: 'Bearer ' + token };
  if (url.startsWith(raw)) {
    const [sha, ...parts] = url.slice(raw.length).split('/');
    url = 'https://api.github.com/repos/' + marketplace + '/contents/' + parts.join('/') + '?ref=' + sha;
    headers.accept = 'application/vnd.github.raw+json';
  }
  if (new URL(url).origin !== 'https://api.github.com') return request(url, init);
  return request(url, { ...init, redirect: 'error', headers });
}

async function readRemote(url, request) {
  for (let attempt = 0; ; attempt++) {
    const response = await request(url, { signal: timeout() });
    if (attempt === 2 || ![502, 503, 504].includes(response.status)) return response;
    await response.body?.cancel();
    await delay(500 * 2 ** attempt);
  }
}

async function json(url, request, allowMissing = false) {
  const response = await readRemote(url, request);
  if (allowMissing && response.status === 404) return null;
  if (!response.ok) throw Error(url + ' HTTP ' + response.status);
  const result = await response.json();
  if (!result || typeof result !== 'object') throw Error('Invalid response from ' + url);
  return result;
}

async function onNpm({ name, version, private: hidden }, request) {
  if (hidden) return false;
  const metadata = await json(registry + name.replace('/', '%2f'), request, true);
  if (!metadata) return false;
  const latest = metadata['dist-tags']?.latest;
  const pkg = metadata.versions?.[latest];
  if (!latest || metadata.name !== name || pkg?.name !== name || pkg.version !== latest ||
      !pkg.dist?.tarball?.startsWith(registry + name + '/-/')) {
    throw Error('Invalid npm metadata for ' + name);
  }
  return version === latest && !pkg.deprecated;
}

export async function sync(current, request = fetch, docs = null) {
  if (current.marketplace !== marketplace || !Array.isArray(current.packages)) throw Error('Invalid site catalog');
  const packages = new Map(current.packages.map(p => [p.id, p]));
  if (packages.size !== current.packages.length) throw Error('Duplicate catalog id');
  const { sha } = await json('https://api.github.com/repos/' + marketplace + '/commits/main', request);
  if (!/^[a-f0-9]{40}$/.test(sha)) throw Error('Invalid marketplace revision');
  const read = path => json('https://raw.githubusercontent.com/' + marketplace + '/' + sha + '/' + path, request);
  const { name, plugins } = await read('.claude-plugin/marketplace.json');
  if (name !== 'bndry' || !Array.isArray(plugins) || !plugins.length) throw Error('Invalid marketplace');
  const seen = new Set();
  for (const { name: id, source, description } of plugins) {
    const path = 'plugins/' + id;
    if (typeof id !== 'string' || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id) ||
        source !== './' + path || seen.has(id)) throw Error('Invalid or duplicate plugin ' + id);
    seen.add(id);
    const [pkg, plugin] = await Promise.all([read(path + '/package.json'), read(path + '/.claude-plugin/plugin.json')]);
    const { name, version, license } = pkg;
    const summary = description || pkg.description;
    if (name !== '@bndry.dev/' + id || plugin.name !== id || plugin.version !== version ||
        !/^\d+\.\d+\.\d+$/.test(version) || license !== 'MIT' || typeof summary !== 'string' || !summary.trim() ||
        !Array.isArray(plugin.network?.hosts) || plugin.network.hosts.length) throw Error('Invalid metadata for ' + id);
    const published = await onNpm(pkg, request);
    if (docs) {
      const response = await readRemote('https://raw.githubusercontent.com/' + marketplace + '/' + sha + '/' + path + '/README.md', request);
      if (!response.ok) throw Error('Missing README for ' + id + ' HTTP ' + response.status);
      const markdown = await response.text();
      if (!markdown.trim()) throw Error('Empty README for ' + id);
      docs[id] = { sha, markdown };
    }
    const old = packages.get(id);
    packages.set(id, {
      id, name, version, license,
      zeroDeps: !Object.keys({ ...pkg.dependencies, ...pkg.optionalDependencies, ...pkg.peerDependencies }).length,
      networkHosts: plugin.network.hosts,
      ...(old?.version === version && Number.isInteger(old.testsPassing) && { testsPassing: old.testsPassing }),
      role: old?.role ?? 'Plugin', status: published ? 'on npm' : 'merged', hooks: old?.hooks ?? [],
      repoUrl: 'https://github.com/' + marketplace + '/tree/main/' + path,
      summary: (old?.version === version && old.summary || summary).replace(/fail-closed /ig, ''),
      installCommand: `claude plugin marketplace add ${marketplace} && claude plugin install ${id}@bndry --scope user`,
      ...(published && { npmCommand: `npm install --save-dev ${name}` }),
      testCommand: old?.testCommand ?? 'npm test',
    });
  }
  // A truncated upstream catalog must never silently remove a package or retain a stale install button.
  for (const p of current.packages) {
    if (!seen.has(p.id) && p.status !== 'in review') throw Error('Missing marketplace plugin ' + p.id);
  }
  return { ...current, packages: [...packages.values()] };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values: { check, audit } } = parseArgs({ options: {
    check: { type: 'boolean' }, audit: { type: 'boolean' },
  } });
  const file = new URL('../src/data/catalog.json', import.meta.url);
  const current = JSON.parse(readFileSync(file, 'utf8'));
  const docs = check || audit ? null : {};
  // The runner can read pinned files directly through the authenticated contents API.
  const request = (url, init) => {
    const token = process.env.CATALOG_GITHUB_TOKEN;
    return catalogRequest(url, init, token);
  };
  const next = await sync(current, request, docs);
  if (docs) {
    mkdirSync('.astro', { recursive: true });
    writeFileSync('.astro/package-docs.json', JSON.stringify(docs));
  }
  const pending = next.packages.filter(p => p.status === 'in review');
  if (pending.length) {
    const open = await json('https://api.github.com/repos/' + marketplace + '/pulls?state=open&per_page=100', request);
    if (!Array.isArray(open) || open.length >= 100) throw Error('Incomplete pull request list');
    next.packages = next.packages.filter(p => p.status !== 'in review' ||
      open.some(pr => pr.number === p.prNumber && pr.head.ref === 'plugins/' + p.id));
  }
  for (const p of next.packages) {
    if (!p.zeroDeps && p.status !== 'in review') throw Error('Runtime dependency found in ' + p.name);
  }
  for (const pkg of next.packages) {
    if (audit && pkg.status === 'merged') {
      console.error('Pending npm release:', pkg.name, pkg.version);
      process.exitCode = 1;
    }
    const changed = !isDeepStrictEqual(pkg, current.packages.find(p => p.id === pkg.id));
    console.log(changed ? 'UPDATE' : 'ok', pkg.name + '@' + pkg.version, pkg.status);
  }
  if (!isDeepStrictEqual(current, next)) {
    if (check || audit) process.exitCode = 1;
    else writeFileSync(file, JSON.stringify(next, null, 2)
      .replace(/^      "hooks": \[[^\]]*\]/gm, list => list.replace(/\n +/g, '').replaceAll('","', '", "')) + '\n');
  }
}
