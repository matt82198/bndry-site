import catalog from '../data/catalog.json' with { type: 'json' };
import { api, initAccount, setSiteStatus, submitForm } from './account.js';
import { escapeText as esc } from './diagram.js';
import { when } from './discussion.js';
import { filterFeedback, filterPackages } from './registry-filter.js';

const $ = selector => document.querySelector(selector);
initAccount();

let allPackages = catalog.packages.map(p => ({ ...p, source: 'official', author: '@bndry' }));
let allFeedback = [];
const state = { query: '', role: '', source: '', feedbackKind: '' };

const SOURCE_LABELS = {
  official: 'Official',
  community: 'Community',
  unknown: 'Unknown',
};

const STATUS_LABELS = {
  'on npm': 'On npm',
  merged: 'Merged',
  'in review': 'In review',
};

const STATUS_SLUGS = {
  'on npm': 'on-npm',
  merged: 'merged',
  'in review': 'in-review',
};

function normalizeSource(value) {
  if (value === 'official') return 'official';
  if (value === 'community') return 'community';
  return 'unknown';
}

function safeHttpsUrl(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' ? parsed.href : null;
  } catch {
    return null;
  }
}

function packageCard(pkg) {
  const source = normalizeSource(pkg.source);
  const sourceLabel = SOURCE_LABELS[source];
  const hooks = (pkg.hooks ?? []).map(h => `<span class="hook-chip">${esc(h)}</span>`).join('');
  const zeroChip = pkg.zeroDeps ? '<span class="hook-chip">zero-deps</span>' : '';
  const testsChip = Number.isInteger(pkg.testsPassing)
    ? `<span class="hook-chip">${pkg.testsPassing} tests</span>`
    : '';
  const installBtn = pkg.installCommand
    ? `<button type="button" class="btn sm primary" data-copy="${esc(pkg.installCommand)}" aria-label="Copy install command for ${esc(pkg.name)}">Copy install command</button>`
    : '';
  const npmBtn = pkg.npmCommand
    ? `<button type="button" class="btn sm" data-copy="${esc(pkg.npmCommand)}" aria-label="Copy npm install for ${esc(pkg.name)}">Copy npm install</button>`
    : '';
  const safeRepoUrl = safeHttpsUrl(pkg.repoUrl);
  const statusLabel = typeof pkg.status === 'string' && STATUS_LABELS[pkg.status] ? STATUS_LABELS[pkg.status] : null;
  const statusPill = statusLabel
    ? `<span class="status-pill ${STATUS_SLUGS[pkg.status]}" data-status="${esc(pkg.status)}">${statusLabel}</span>`
    : '';
  const statusAttr = statusLabel ? ` data-status="${esc(pkg.status)}"` : '';
  const linkLabel = pkg.status === 'in review' && Number.isInteger(pkg.prNumber)
    ? `PR #${pkg.prNumber} ↗`
    : 'Source ↗';
  const linkClass = installBtn ? 'btn sm' : 'btn sm primary';
  const sourceLink = safeRepoUrl
    ? `<a class="${linkClass}" href="${esc(safeRepoUrl)}" rel="noopener noreferrer">${linkLabel}</a>`
    : '';
  return `<article class="registry-card" data-pkg-id="${esc(pkg.id)}" data-role="${esc(pkg.role)}" data-source="${source}"${statusAttr}>
    <div class="registry-card-top">
      <div class="registry-badges">
        <span class="source-pill ${source}">${sourceLabel}</span>
        <span class="role-pill">${esc(pkg.role)}</span>
        ${statusPill}
      </div>
      <span class="meta">v${esc(pkg.version)} · ${esc(pkg.license)}</span>
    </div>
    <h2 class="pkg-title">${esc(pkg.name)}</h2>
    <p class="pkg-byline">by ${esc(pkg.author || '@bndry')}</p>
    <p class="pkg-summary">${esc(pkg.summary)}</p>
    <div class="hook-chips">${hooks}${zeroChip}${testsChip}</div>
    <div class="registry-card-actions">
      ${installBtn}
      ${npmBtn}
      ${sourceLink}
    </div>
  </article>`;
}

function renderPackages() {
  const visible = filterPackages(allPackages, state);
  const grid = $('#registry-grid');
  const empty = $('#registry-empty');
  const count = $('#registry-count');
  if (count) count.textContent = visible.length + (visible.length === 1 ? ' package' : ' packages');
  if (grid) grid.innerHTML = visible.map(packageCard).join('');
  if (empty) empty.hidden = visible.length > 0;
  for (const btn of document.querySelectorAll('[data-filter-role]')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.filterRole === state.role));
  }
  for (const btn of document.querySelectorAll('[data-filter-source]')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.filterSource === state.source));
  }
}

function renderFeedback() {
  const list = $('#feedback-list');
  if (!list) return;
  const visible = filterFeedback(allFeedback, state.feedbackKind);
  for (const btn of document.querySelectorAll('[data-filter-feedback]')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.filterFeedback === state.feedbackKind));
  }
  if (!visible.length) {
    list.innerHTML = '<p class="empty">No feature requests or bug reports yet. Use Feature / Bug to file the first one.</p>';
    return;
  }
  list.innerHTML = visible.map(item => `
    <article class="feedback-item" data-feedback-id="${esc(item.id)}" data-kind="${esc(item.kind)}">
      <div class="feedback-item-top">
        <span class="kind-pill ${esc(item.kind)}">${item.kind === 'bug' ? 'Bug' : 'Feature'}</span>
        <span class="hook-chip">${esc(item.target)}</span>
        <span class="meta">${esc(item.author)} · ${esc(when(item.createdAt))}</span>
      </div>
      <h3>${esc(item.title)}</h3>
      <p>${esc(item.body)}</p>
    </article>`).join('');
}

$('#registry-search')?.addEventListener('input', event => {
  state.query = event.target.value;
  renderPackages();
});

for (const btn of document.querySelectorAll('[data-filter-role]')) {
  btn.addEventListener('click', () => {
    state.role = btn.dataset.filterRole;
    renderPackages();
  });
}

for (const btn of document.querySelectorAll('[data-filter-source]')) {
  btn.addEventListener('click', () => {
    state.source = btn.dataset.filterSource;
    renderPackages();
  });
}

$('#registry-reset')?.addEventListener('click', () => {
  state.query = '';
  state.role = '';
  state.source = '';
  const search = $('#registry-search');
  if (search) search.value = '';
  renderPackages();
});

for (const btn of document.querySelectorAll('[data-filter-feedback]')) {
  btn.addEventListener('click', () => {
    state.feedbackKind = btn.dataset.filterFeedback;
    renderFeedback();
  });
}

submitForm('#submit-package form', async (_fields, _output, form) => {
  const fd = new FormData(form);
  const payload = {
    name: fd.get('name'),
    role: fd.get('role'),
    version: fd.get('version'),
    license: fd.get('license'),
    repoUrl: fd.get('repoUrl'),
    installCommand: fd.get('installCommand'),
    npmCommand: fd.get('npmCommand'),
    summary: fd.get('summary'),
    hooks: fd.getAll('hooks'),
    zeroDeps: fd.get('zeroDeps') === 'on',
  };
  const created = await api('/api/registry', payload);
  allPackages = [...allPackages.filter(p => p.source === 'official'), created, ...allPackages.filter(p => p.source === 'community')];
  state.query = '';
  state.role = '';
  state.source = '';
  const search = $('#registry-search');
  if (search) search.value = '';
  renderPackages();
  setSiteStatus('Submitted ' + created.name + ' to the registry.');
});

window.addEventListener('bndry:feedback', event => {
  allFeedback = [event.detail, ...allFeedback];
  renderFeedback();
});

async function hydrate() {
  try {
    const data = await api('/api/registry');
    if (Array.isArray(data.packages)) {
      const valid = data.packages.filter(p => p && typeof p === 'object');
      if (valid.length) allPackages = valid;
    }
    if (Array.isArray(data.feedback)) allFeedback = data.feedback;
  } catch {
    setSiteStatus('Showing the official catalog offline. Live submissions are temporarily unavailable.');
  }
  renderPackages();
  renderFeedback();
}

hydrate();
