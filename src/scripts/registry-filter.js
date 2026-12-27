// Pure marketplace filtering shared by the browser and tests.

export function filterPackages(packages, { query = '', role = '', source = '', release = '' } = {}) {
  const terms = String(query ?? '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  return packages.filter(pkg => {
    if (release === 'published' && ['merged', 'in review'].includes(pkg.status)) return false;
    if (release === 'upcoming' && !['merged', 'in review'].includes(pkg.status)) return false;
    if (role && pkg.role !== role) return false;
    if (source && pkg.source !== source) return false;
    if (!terms.length) return true;
    const haystack = [
      pkg.name,
      pkg.summary,
      pkg.role,
      pkg.status ?? '',
      pkg.license,
      pkg.author ?? '',
      ...(pkg.hooks ?? []),
      pkg.zeroDeps ? 'zero-deps offline' : '',
    ].join(' ').toLowerCase();
    return terms.every(term => haystack.includes(term));
  });
}

export function filterFeedback(items, kind = '') {
  if (!kind) return items;
  return items.filter(item => item.kind === kind);
}
