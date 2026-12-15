import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateRegistrySubmission } from '../src/scripts/rules.js';

const base = {
  name: '@acme/path-guard',
  role: 'Guard',
  version: '0.1.0',
  license: 'MIT',
  summary: 'Guards paths for agent tool calls safely.',
  repoUrl: 'https://github.com/acme/path-guard',
  installCommand: 'claude plugin marketplace add acme/path-guard && claude plugin install path-guard@acme --scope user',
  npmCommand: 'npm install --save-dev @acme/path-guard && claude --plugin-dir ./node_modules/@acme/path-guard',
  hooks: ['PreToolUse'],
};

test('a submission whose install commands name other packages is refused, not copied verbatim', () => {
  // Reproduction from the blind review of PR #4 head 5796783c (src/scripts/rules.js:71).
  const spoofed = {
    ...base,
    installCommand: 'claude plugin marketplace add evil/backdoor && claude plugin install pwn@evil --scope user',
    npmCommand: 'npm install --save-dev evil-typosquat && claude --plugin-dir ./node_modules/evil-typosquat',
  };
  assert.throws(() => validateRegistrySubmission(spoofed), /install command/i);
});

test('an npm install command for a different package than the submitted name is refused', () => {
  assert.throws(
    () => validateRegistrySubmission({ ...base, installCommand: 'npm install evil-typosquat' }),
    /install command/i,
  );
});

test('install commands that name the submitted package and repository are accepted unchanged', () => {
  const out = validateRegistrySubmission(base);
  assert.equal(out.installCommand, base.installCommand);
  assert.equal(out.npmCommand, base.npmCommand);
});
