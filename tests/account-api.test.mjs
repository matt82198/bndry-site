import test from 'node:test';
import assert from 'node:assert/strict';

// Minimal browser environment stubs before importing account.js (which runs initAccount() on load)
const storageMap = new Map();
const storageWrites = [];

globalThis.localStorage = {
  getItem(key) {
    return storageMap.has(key) ? storageMap.get(key) : null;
  },
  setItem(key, value) {
    storageWrites.push({ op: 'set', key, value });
    storageMap.set(key, String(value));
  },
  removeItem(key) {
    storageWrites.push({ op: 'remove', key });
    storageMap.delete(key);
  },
};

function makeDialog(id) {
  return {
    id,
    open: false,
    closeCount: 0,
    showModalCount: 0,
    close() {
      this.open = false;
      this.closeCount += 1;
    },
    showModal() {
      this.open = true;
      this.showModalCount += 1;
    },
    addEventListener() {},
    querySelector() {
      return null;
    },
    querySelectorAll() {
      return [];
    },
  };
}

function makeForm(id, dialog) {
  const listeners = new Map();
  const output = { textContent: '' };
  return {
    id,
    output,
    fields: {},
    resetCount: 0,
    reset() {
      this.resetCount += 1;
    },
    querySelector(selector) {
      if (selector === 'output') return output;
      return null;
    },
    closest(selector) {
      if (selector === 'dialog') return dialog;
      return null;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    async triggerSubmit() {
      const handlers = listeners.get('submit') || [];
      for (const fn of handlers) {
        await fn({ preventDefault() {} });
      }
    },
  };
}

const identityDialog = makeDialog('identity');
const feedbackDialog = makeDialog('feedback');
const identityForm = makeForm('identity-form', identityDialog);
const feedbackForm = makeForm('feedback-form', feedbackDialog);
const statusEl = { textContent: '' };
const identityLabelEl = { textContent: '' };
const signoutEl = { hidden: false, addEventListener() {} };

globalThis.document = {
  activeElement: null,
  querySelector(selector) {
    switch (selector) {
      case '#identity form': return identityForm;
      case '#feedback form': return feedbackForm;
      case '#identity': return identityDialog;
      case '#feedback': return feedbackDialog;
      case '#status': return statusEl;
      case '#identity-label': return identityLabelEl;
      case '[data-signout]': return signoutEl;
      default: return null;
    }
  },
  querySelectorAll() {
    return [];
  },
};

const dispatchedEvents = [];
globalThis.window = {
  dispatchEvent(event) {
    dispatchedEvents.push(event);
    return true;
  },
};

if (typeof globalThis.CustomEvent === 'undefined') {
  globalThis.CustomEvent = class CustomEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
    }
  };
}

globalThis.FormData = class FormData {
  constructor(form) {
    this._entries = Object.entries(form.fields || {});
  }
  [Symbol.iterator]() {
    return this._entries[Symbol.iterator]();
  }
};

let nextFetchImpl = async () => {
  throw new Error('Unexpected fetch call');
};

globalThis.fetch = (...args) => nextFetchImpl(...args);

function mockResponse(status, rawText) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return JSON.parse(rawText);
    },
  };
}

function resetHarness() {
  storageWrites.length = 0;
  dispatchedEvents.length = 0;
  statusEl.textContent = '';
  identityForm.output.textContent = '';
  identityForm.resetCount = 0;
  identityDialog.closeCount = 0;
  feedbackForm.output.textContent = '';
  feedbackForm.resetCount = 0;
  feedbackDialog.closeCount = 0;
}

const { api, currentAccount, requireAccount } = await import('../src/scripts/account.js');

test('Test 1: api() rejects on 200 non-JSON, empty body, and non-object JSON payloads', async () => {
  const malformedPayloads = [
    ['non-JSON HTML', '<html>502</html>'],
    ['empty body', ''],
    ['JSON null', 'null'],
    ['JSON array', '[]'],
    ['JSON string', '"ok"'],
  ];

  for (const [label, rawText] of malformedPayloads) {
    nextFetchImpl = async () => mockResponse(200, rawText);
    await assert.rejects(
      () => api('/api/test'),
      err => {
        assert.ok(err instanceof Error, `Expected Error for ${label}`);
        assert.ok(err.message.length > 0, `Expected non-empty error message for ${label}`);
        return true;
      },
      `Expected api('/api/test') to reject for ${label}`,
    );
  }
});

test('Test 2: #identity form rejects 200 non-JSON or 200 {} without mutating state', async () => {
  const badResponses = [
    ['200 non-JSON', '<html>502</html>'],
    ['200 empty object', '{}'],
  ];

  for (const [label, rawText] of badResponses) {
    resetHarness();
    let pendingCalled = false;
    requireAccount(null, () => {
      pendingCalled = true;
    });

    identityForm.fields = { username: 'alice' };
    nextFetchImpl = async () => mockResponse(200, rawText);

    await identityForm.triggerSubmit();
    await new Promise(resolve => setTimeout(resolve, 15));

    assert.equal(currentAccount(), null, `${label}: currentAccount() must remain null`);
    assert.equal(storageWrites.length, 0, `${label}: localStorage must not be written`);
    assert.equal(
      dispatchedEvents.filter(e => e.type === 'bndry:identity').length,
      0,
      `${label}: bndry:identity must not be dispatched`,
    );
    assert.equal(pendingCalled, false, `${label}: pending action must not resume`);
    assert.equal(identityForm.resetCount, 0, `${label}: form.reset() must not be called`);
    assert.equal(identityDialog.closeCount, 0, `${label}: dialog.close() must not be called`);
    assert.ok(
      identityForm.output.textContent.trim().length > 0,
      `${label}: output.textContent must contain an error message`,
    );
  }
});

test('Test 3: #feedback form rejects 200 non-JSON or 200 {} without mutating state', async () => {
  const badResponses = [
    ['200 non-JSON', '<html>502</html>'],
    ['200 empty object', '{}'],
  ];

  for (const [label, rawText] of badResponses) {
    resetHarness();
    feedbackForm.fields = { kind: 'bug', title: 'Crash' };
    nextFetchImpl = async () => mockResponse(200, rawText);

    await feedbackForm.triggerSubmit();

    assert.ok(
      !statusEl.textContent.includes('undefined'),
      `${label}: status must not contain undefined`,
    );
    assert.equal(statusEl.textContent, '', `${label}: status must not be updated`);
    assert.equal(
      dispatchedEvents.filter(e => e.type === 'bndry:feedback').length,
      0,
      `${label}: bndry:feedback must not be dispatched`,
    );
    assert.equal(feedbackForm.resetCount, 0, `${label}: form.reset() must not be called`);
    assert.equal(feedbackDialog.closeCount, 0, `${label}: dialog.close() must not be called`);
    assert.ok(
      feedbackForm.output.textContent.trim().length > 0,
      `${label}: output.textContent must contain an error message`,
    );
  }
});

test('Test 4: valid 200 payloads succeed and 401/429/500 errors behave as expected', async () => {
  // Valid identity submission
  resetHarness();
  let pendingCalled = false;
  requireAccount(null, () => {
    pendingCalled = true;
  });
  identityForm.fields = { username: 'alice' };
  nextFetchImpl = async () => mockResponse(200, JSON.stringify({ id: 'u1', username: 'alice' }));

  await identityForm.triggerSubmit();
  await new Promise(resolve => setTimeout(resolve, 15));

  assert.deepEqual(currentAccount(), { id: 'u1', username: 'alice' });
  assert.equal(storageMap.get('bndry.identity.v1'), JSON.stringify({ id: 'u1', username: 'alice' }));
  assert.equal(statusEl.textContent, 'Signed in as alice.');
  assert.equal(dispatchedEvents.filter(e => e.type === 'bndry:identity').length, 1);
  assert.equal(pendingCalled, true);
  assert.equal(identityForm.resetCount, 1);
  assert.equal(identityDialog.closeCount, 1);
  assert.equal(identityForm.output.textContent, '');

  // Valid feedback submission
  resetHarness();
  feedbackForm.fields = { kind: 'bug', title: 'Crash' };
  nextFetchImpl = async () => mockResponse(200, JSON.stringify({ id: 'fb1', kind: 'bug', title: 'Crash' }));

  await feedbackForm.triggerSubmit();

  assert.equal(statusEl.textContent, 'Bug report submitted: Crash');
  assert.equal(dispatchedEvents.filter(e => e.type === 'bndry:feedback').length, 1);
  assert.equal(feedbackForm.resetCount, 1);
  assert.equal(feedbackDialog.closeCount, 1);
  assert.equal(feedbackForm.output.textContent, '');

  // 429 error
  nextFetchImpl = async () => mockResponse(429, JSON.stringify({ error: 'rate limited' }));
  await assert.rejects(
    () => api('/api/test'),
    { message: 'Too many posts. Try again in a minute.' },
  );

  // 500 error with JSON error message
  nextFetchImpl = async () => mockResponse(500, JSON.stringify({ error: 'Database offline' }));
  await assert.rejects(
    () => api('/api/test'),
    { message: 'Database offline' },
  );

  // 500 error with non-JSON body
  nextFetchImpl = async () => mockResponse(500, '<html>Internal Server Error</html>');
  await assert.rejects(
    () => api('/api/test'),
    { message: 'Something went wrong. Try again.' },
  );

  // 401 error while signed in clears account and throws expected message
  nextFetchImpl = async () => mockResponse(401, 'Unauthorized');
  await assert.rejects(
    () => api('/api/test'),
    { message: 'That username is not on the server any more. Claim it again.' },
  );
  assert.equal(currentAccount(), null);
  assert.equal(storageMap.has('bndry.identity.v1'), false);
});
