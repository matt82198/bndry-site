import { wireDialogs } from './dialogs.js';

const identityKey = 'bndry.identity.v1';
const $ = selector => document.querySelector(selector);

export function readStorage(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}

export function writeStorage(key, value) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch { /* Storage may be disabled. */ }
}

let me = (() => {
  try {
    const saved = JSON.parse(readStorage(identityKey));
    return saved?.id && saved?.username ? { id: saved.id, username: saved.username } : null;
  } catch { return null; }
})();

export function currentAccount() {
  return me;
}

export function renderIdentity() {
  const label = $('#identity-label');
  if (label) label.textContent = me ? me.username : 'Claim a username';
}

export function setSiteStatus(message) {
  const el = $('#status') || $('#registry-status');
  if (el) el.textContent = message;
}

export async function api(path, body, { anonymous = false } = {}) {
  const init = body === undefined
    ? { headers: { 'X-Bndry-User-Id': me?.id ?? '' } }
    : {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(anonymous ? body : { userId: me?.id, ...body }),
    };
  const response = await fetch(path, { mode: 'same-origin', credentials: 'omit', cache: 'no-store', ...init });
  if (!response.ok) {
    let data = {};
    try { data = await response.json(); } catch {}
    if (response.status === 401 && me) {
      me = null;
      writeStorage(identityKey, null);
      renderIdentity();
      throw new Error('That username is not on the server any more. Claim it again.');
    }
    if (response.status === 429) throw new Error('Too many posts. Try again in a minute.');
    throw new Error(data?.error || 'Something went wrong. Try again.');
  }
  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error('Unexpected server response. Try again.');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('Unexpected server response. Try again.');
  }
  return data;
}

export function submitForm(selector, handler) {
  const form = $(selector);
  if (!form) return;
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const output = form.querySelector('output');
    if (output) output.textContent = '';
    try {
      await handler(Object.fromEntries(new FormData(form)), output, form);
      if (form.id !== 'thread-reply-form') form.reset();
      form.closest('dialog')?.close();
    } catch (error) {
      if (output) output.textContent = error.message;
    }
  });
}

let pending = null;
let wired = false;
let dialogApi = { openDialog: () => {} };

export function openIdentity(opener) {
  const signout = $('[data-signout]');
  if (signout) signout.hidden = !me;
  dialogApi.openDialog($('#identity'), opener);
}

export function requireAccount(opener, action) {
  if (me) {
    action();
    return true;
  }
  pending = action;
  openIdentity(opener);
  return false;
}

export function initAccount() {
  if (wired) return dialogApi;
  wired = true;

  for (const button of document.querySelectorAll(
    '[data-open="composer"], [data-open="create"], [data-open="invite"], [data-open="submit-package"], [data-open="feedback"]',
  )) {
    button.addEventListener('click', event => {
      if (me) return;
      event.stopImmediatePropagation();
      pending = () => button.click();
      openIdentity(button);
    }, true);
  }

  dialogApi = wireDialogs(document, window);

  $('#identity-trigger')?.addEventListener('click', () => {
    const signout = $('[data-signout]');
    if (signout) signout.hidden = !me;
  });

  submitForm('#identity form', async fields => {
    const saved = await api('/api/users', fields, { anonymous: true });
    if (typeof saved.id !== 'string' || !saved.id.trim() || typeof saved.username !== 'string' || !saved.username.trim()) {
      throw new Error('Unexpected server response. Try again.');
    }
    me = { id: saved.id, username: saved.username };
    writeStorage(identityKey, JSON.stringify(me));
    renderIdentity();
    setSiteStatus('Signed in as ' + me.username + '.');
    window.dispatchEvent(new CustomEvent('bndry:identity', { detail: me }));
    const next = pending;
    pending = null;
    if (next) setTimeout(next, 0);
  });

  $('[data-signout]')?.addEventListener('click', () => {
    me = null;
    pending = null;
    writeStorage(identityKey, null);
    renderIdentity();
    $('#identity')?.close();
    location.reload();
  });

  submitForm('#feedback form', async fields => {
    const created = await api('/api/feedback', fields);
    if ((created.kind !== 'bug' && created.kind !== 'feature') || typeof created.title !== 'string' || !created.title.trim()) {
      throw new Error('Unexpected server response. Try again.');
    }
    setSiteStatus((created.kind === 'bug' ? 'Bug report' : 'Feature request') + ' submitted: ' + created.title);
    window.dispatchEvent(new CustomEvent('bndry:feedback', { detail: created }));
  });

  renderIdentity();
  return dialogApi;
}

initAccount();
