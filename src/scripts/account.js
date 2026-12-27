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
    '[data-open="composer"], [data-open="create"], [data-open="invite"], [data-open="feedback"]',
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

  const recovery = $('#identity [name="recovery"]');
  if (recovery) recovery.defaultValue = crypto.randomUUID().replaceAll('-', '');

  function signedIn(saved) {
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
    if (recovery) recovery.defaultValue = crypto.randomUUID().replaceAll('-', '');
  }
  const github = $('[data-github]');
  if (github) wireGithub(github, signedIn);
  submitForm('#identity form', async fields => {
    signedIn(await api('/api/users', fields, { anonymous: true }));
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

// Start the OAuth round trip only when the host has configured a GitHub app.
function wireGithub(button, signedIn) {
  const key = 'bndry.github';
  const query = new URLSearchParams(location.search);
  if (query.has('state') && (query.has('code') || query.has('error'))) {
    const pending = JSON.parse(sessionStorage.getItem(key) || 'null');
    sessionStorage.removeItem(key);
    history.replaceState(null, '', location.pathname);
    if (pending && query.get('state') === pending.state && query.has('code')) {
      api('/api/users', { code: query.get('code'), verifier: pending.verifier }, { anonymous: true })
        .then(account => { signedIn(account); location.replace(pending.path); })
        .catch(error => { openIdentity(button); $('#identity output').textContent = error.message; });
    } else {
      openIdentity(button);
      $('#identity output').textContent = 'GitHub sign-in cancelled. Try again.';
    }
  }
  api('/api/auth').then(({ clientId }) => {
    if (!clientId) return;
    button.hidden = false;
    button.addEventListener('click', async () => {
      const state = crypto.randomUUID();
      const verifier = crypto.randomUUID() + crypto.randomUUID();
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
      const challenge = btoa(String.fromCharCode(...new Uint8Array(digest)))
        .replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
      sessionStorage.setItem(key, JSON.stringify({ state, verifier, path: location.pathname + location.search }));
      const params = new URLSearchParams({ client_id: clientId, redirect_uri: 'https://bndry.dev/',
        state, code_challenge: challenge, code_challenge_method: 'S256', scope: '' });
      location.assign('https://github.com/login/oauth/authorize?' + params);
    });
  }).catch(() => { /* Local registration stays available. */ });
}
