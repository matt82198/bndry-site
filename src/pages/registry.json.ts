import catalog from '../data/catalog.json';

export function GET() {
  return Response.json(catalog.packages.map(p => ({
    name: p.name, page: '/packages/' + p.id, status: p.status, version: p.version, hooks: p.hooks,
    install: p.installCommand ?? null, source: p.repoUrl,
    limitations: [
      p.status === 'in review' ? 'Under review. No install available.' :
        p.status === 'merged' ? 'Marketplace only. This version is not current on npm.' :
        'Claude Code only. Restart after installation.',
      ...(p.id === 'permissions' ? ['Prompts can be approved. Module crash and timeout protection are not guaranteed.'] : []),
      ...(p.id === 'secret-scanner' ? [p.summary] : []),
    ],
  })));
}
