import { wireDialogs } from './dialogs.js';

const targets = {
  pack: ['plane-1', 'plane-2', 'plane-3'],
  vector: ['mbt:v2'],
  replication: ['hmac-vs-ed25519', 'merkle-absence-proofs', 'jit-zero-bloat', 'ask-by-default-inversion'],
  preset: ['managed-settings'],
};
const scenarios = ['shell-bypass', 'symlink-dot-escape', 'interpreter-poisoning', 'clean-exact-git'];
const tampers = ['valid-ed25519', 'mutate-exit-code', 'unregistered-head-key', 'symmetric-hmac-forge'];
const options = ['managedOnly', 'failBlock', 'includePlugins', 'neverAuto', 'narrowAllow'];

export function validateTarget(kind, target) {
  if (typeof kind !== 'string' || !Object.hasOwn(targets, kind) || !targets[kind].includes(target)) {
    throw new Error('Choose a supported resource and target.');
  }
}

function exact(value, keys) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).length !== keys.length || !keys.every(key => Object.hasOwn(value, key))) {
    throw new Error('Check the contribution fields. Include only the requested values.');
  }
}

// Keep the forum's required-field and handle conventions without importing its identities or storage.
function required(value, label, max) {
  if (typeof value !== 'string' || !value.trim() || value.length > max || value.includes('\0')) {
    throw new Error('Enter ' + label + ' (up to ' + max + ' characters).');
  }
  return value.trim();
}

function validatePayload(kind, p) {
  switch (kind) {
    case 'pack': {
      exact(p, ['slug', 'before', 'after', 'latencyMs', 'hosts']);
      const slug = required(p.slug, 'a slug', 64);
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw new Error('Use lowercase letters, numbers and single hyphens in the slug.');
      if (!Array.isArray(p.hosts) || p.hosts.length) throw new Error('Hosts must be empty.');
      if (!Number.isFinite(p.latencyMs) || p.latencyMs < 0 || p.latencyMs >= 5) {
        throw new Error('Report a runtime from 0 to less than 5 ms.');
      }
      return { slug, before: required(p.before, 'a before case', 1000), after: required(p.after, 'an after case', 1000),
        latencyMs: p.latencyMs, hosts: [] };
    }
    case 'vector':
      exact(p, ['query', 'expected']);
      if (!['inclusion', 'absence'].includes(p.expected)) throw new Error('Choose inclusion or absence.');
      return { query: required(p.query, 'a query path', 512), expected: p.expected };
    case 'replication':
      exact(p, ['scenario', 'tamper', 'observation']);
      if (!scenarios.includes(p.scenario) || !tampers.includes(p.tamper)) throw new Error('Choose a scenario and a receipt setting.');
      return { scenario: p.scenario, tamper: p.tamper, observation: required(p.observation, 'an observation', 2000) };
    case 'preset':
      exact(p, options);
      if (options.some(key => typeof p[key] !== 'boolean')) throw new Error('Set each option to true or false.');
      return Object.fromEntries(options.map(key => [key, p[key]]));
  }
}

export function validateContribution(input) {
  exact(input, ['kind', 'target', 'handle', 'title', 'note', 'payload']);
  const { kind, target } = input;
  validateTarget(kind, target);
  const name = required(input.handle, 'a display handle', 33).toLowerCase();
  if (!/^@?[a-z0-9][a-z0-9_.-]{0,31}$/.test(name)) throw new Error('Use a display handle like @leo (1–32 characters).');
  return { kind, target, handle: name.startsWith('@') ? name : '@' + name,
    title: required(input.title, 'a title', 160), note: required(input.note, 'a note', 2000),
    payload: validatePayload(kind, input.payload) };
}

const endpoint = '/api/contributions';

async function request(url, options) {
  const response = await fetch(url, { mode: 'same-origin', credentials: 'omit', cache: 'no-store',
    redirect: 'error', signal: AbortSignal.timeout(15000), ...options });
  if (response.status === 429) throw new Error('Too many submissions. Try again in a minute.');
  if (!response.ok) throw new Error('The contribution service is unavailable.');
  return response.json();
}

function record({ id, createdAt, ...fields }, kind, target) {
  if (typeof id !== 'string' || !id || typeof createdAt !== 'string' || !Number.isFinite(Date.parse(createdAt)) ||
      fields.kind !== kind || fields.target !== target) throw new Error('Invalid contribution response.');
  return { ...validateContribution(fields), id, createdAt };
}

export async function list(kind, target) {
  validateTarget(kind, target);
  const rows = await request(endpoint + '?' + new URLSearchParams({ kind, target }));
  return rows.map(row => record(row, kind, target));
}

export async function submit(input) {
  const data = validateContribution(input);
  const body = JSON.stringify(data);
  const result = await request(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
  const saved = record(result, data.kind, data.target);
  const { id, createdAt, ...fields } = saved;
  if (JSON.stringify(fields) !== body) throw new Error('The service did not confirm this submission.');
  return saved;
}

function card(template, entry) {
  const article = template.content.firstElementChild.cloneNode(true);
  article.dataset.recordId = entry.id;
  if (entry.kind === 'pack') article.dataset.plane = entry.target;
  article.querySelector('[data-handle]').textContent = entry.handle;
  const time = article.querySelector('time');
  time.dateTime = entry.createdAt;
  time.textContent = new Date(entry.createdAt).toLocaleString();
  article.querySelector('h3').textContent = entry.title;
  article.querySelector('[data-note]').textContent = entry.note;
  article.querySelector('pre').textContent = JSON.stringify(entry.payload, null, 2);
  const load = article.querySelector('[data-load]');
  load.setAttribute('aria-label', 'Load example ' + entry.title);
  load.addEventListener('click', () => {
    article.dispatchEvent(new CustomEvent('contribution:load', { bubbles: true, detail: entry }));
  });
  return article;
}

const controllers = new WeakMap();

// Mount one <Contributions kind="…" target="…" /> per resource page.
// getPayload reads the live tool when Preview is pressed. Publish uses that exact snapshot.
export function wireContributions(root, getPayload) {
  if (controllers.has(root)) return controllers.get(root);
  const { kind } = root.dataset;
  const find = selector => root.querySelector(selector);
  const status = find('[data-status]');
  const feed = find('[data-feed]');
  const template = find('[data-example]');
  const share = find('[data-share]');
  const dialog = find('dialog');
  const form = find('form');
  const output = find('output');
  const fields = find('[data-fields]');
  const review = find('[data-review]');
  const edit = find('[data-edit]');
  const action = find('[type="submit"]');
  const { openDialog } = wireDialogs(root.ownerDocument);
  const drafts = new Map();
  let entries = [];
  let generation = 0;
  let preview;
  let sending = false;

  function render(records) {
    entries = records;
    feed.replaceChildren(...records.map(entry => card(template, entry)));
    root.dispatchEvent(new CustomEvent('contributions:render', { detail: records }));
  }

  async function refresh() {
    const version = ++generation;
    const { target } = root.dataset;
    status.textContent = 'Loading examples…';
    try {
      const records = await list(kind, target);
      if (version !== generation) return;
      render(records);
      status.textContent = records.length ? '' : 'No examples yet.';
    } catch {
      if (version === generation) status.textContent = 'Could not load examples. Try Refresh.';
    }
  }

  function setTarget(target) {
    validateTarget(kind, target);
    if (target !== root.dataset.target) {
      if (dialog.open) dialog.close();
      entries = [];
      feed.replaceChildren();
      root.dataset.target = target;
    }
    find('[data-current-target]').textContent = target;
    share.textContent = drafts.has(target) ? 'Resume draft' : 'Share an example';
    return refresh();
  }

  function showPreview(data) {
    preview = data;
    output.textContent = '';
    fields.disabled = fields.hidden = !!data;
    review.hidden = edit.hidden = !data;
    review.querySelector('pre').textContent = data ? JSON.stringify(data, null, 2) : '';
    action.textContent = data ? 'Publish' : 'Preview';
    if (dialog.open) (data ? review.querySelector('h3') : form.elements.handle).focus();
  }

  share.addEventListener('click', () => {
    if (sending) return;
    const draft = drafts.get(root.dataset.target);
    form.reset();
    showPreview(draft);
    openDialog(dialog, share);
    if (draft) {
      action.textContent = 'Retry';
      review.querySelector('h3').focus();
    }
  });
  dialog.addEventListener('close', () => {
    if (sending && preview.target === root.dataset.target) status.textContent = 'Publishing…';
  });
  // A queued close event from wireDialogs can arrive after reopening and erase new typing.
  form.addEventListener('reset', event => {
    if (dialog.open) event.preventDefault();
  });
  edit.addEventListener('click', () => {
    for (const key of ['handle', 'title', 'note']) form.elements[key].value = preview[key];
    showPreview(null);
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (sending) return;
    if (!preview) {
      try {
        const { handle, title, note } = form.elements;
        showPreview(validateContribution({ kind, target: root.dataset.target, handle: handle.value,
          title: title.value, note: note.value, payload: getPayload() }));
      } catch (error) {
        output.textContent = error.message;
      }
      return;
    }

    const pending = preview;
    sending = action.disabled = edit.disabled = true;
    action.textContent = 'Publishing…';
    output.textContent = '';
    let saved;
    try {
      saved = await submit(pending);
    } catch (error) {
      drafts.set(pending.target, pending);
      if (pending.target === root.dataset.target) {
        share.textContent = 'Resume draft';
        status.textContent = 'Publication unconfirmed. Your draft is available on this page.';
        output.textContent = 'Could not confirm publication. ' + error.message + ' Your draft is ready to retry.';
        action.textContent = 'Retry';
      }
      return;
    } finally {
      sending = action.disabled = edit.disabled = false;
    }
    drafts.delete(saved.target);
    if (dialog.open) dialog.close();
    if (saved.target === root.dataset.target) {
      share.textContent = 'Share an example';
      ++generation;
      render([saved, ...entries.filter(entry => entry.id !== saved.id)]);
      status.textContent = 'Published.';
    }
  });

  find('[data-refresh]').addEventListener('click', refresh);
  const controller = { refresh, setTarget };
  controllers.set(root, controller);
  share.disabled = false;
  setTarget(root.dataset.target);
  return controller;
}
