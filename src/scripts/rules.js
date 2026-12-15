// Shared by the browser and the server so both enforce the same rules.
export const THREAD_TAGS = Object.freeze(['Boundary', 'Failure Mode', 'Architecture', 'RFC', 'Incident']);
export const VERDICTS = Object.freeze({ BYPASS: 'crimson', 'BOUNDARY-FIX': 'amber', BENCHMARK: 'cyan', VERIFIED: 'emerald' });
export const REACTIONS = Object.freeze(['fire', 'target', 'test']);

export const REGISTRY_ROLES = Object.freeze(['Guard', 'Steer', 'Context', 'Workflow']);
export const REGISTRY_LICENSES = Object.freeze(['MIT', 'Apache-2.0', 'BSD-3-Clause', 'ISC', 'MPL-2.0']);
export const REGISTRY_HOOKS = Object.freeze([
  'tool.describe', 'tool.check', 'tool.call', 'PreToolUse', 'PostToolUse', 'SessionStart',
]);

export const FEEDBACK_KINDS = Object.freeze(['feature', 'bug']);
export const FEEDBACK_TARGETS = Object.freeze([
  'bndry.dev',
  '@bndry.dev/permissions',
  '@bndry.dev/hook-guidance',
  '@bndry.dev/maps',
  '@bndry.dev/review-workflow',
  'registry',
]);

const PKG_NAME_RE = /^(?:@[a-z0-9-~][a-z0-9-._~]{0,38}\/)?[a-z0-9-~][a-z0-9-._~]{0,50}$/;
const SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const UNSAFE_SHELL_RE = /[;|`$<>()\r\n\0]/;
const CLAUDE_INSTALL_RE = /^claude plugin (?:marketplace add [A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+ && claude plugin )?install [a-z0-9-]+@[a-z0-9-]+(?: --scope (?:user|project))?$/;
const NPM_INSTALL_RE = /^npm install (?:--save-dev |-D )?(?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*(?:@[0-9]+\.[0-9]+\.[0-9]+)?$/;
const NPM_PLUGIN_RE = /^npm install (?:--save-dev |-D )?(?<pkg>(?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*)(?:@[0-9]+\.[0-9]+\.[0-9]+)?(?: && claude --plugin-dir \.\/node_modules\/\k<pkg>)?$/;

function cleanString(value, label, min, max) {
  if (typeof value !== 'string' || value.includes('\0')) {
    throw new Error(`Enter ${label}.`);
  }
  const trimmed = value.trim();
  if (trimmed.length < min || trimmed.length > max) {
    throw new Error(`Enter ${label} (${min} to ${max} characters).`);
  }
  return trimmed;
}

export function validateRegistrySubmission(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Send a package submission object.');
  }
  const name = cleanString(input.name, 'a package name', 2, 92).toLowerCase();
  if (!PKG_NAME_RE.test(name)) {
    throw new Error('Use a valid npm or plugin package name (e.g. @acme/path-guard or path-guard).');
  }
  if (name.startsWith('@bndry.dev/') || name.startsWith('@bndry/')) {
    throw new Error('The @bndry.dev scope is reserved for official packages.');
  }
  const role = typeof input.role === 'string' ? input.role.trim() : '';
  if (!REGISTRY_ROLES.includes(role)) {
    throw new Error('Choose a valid role.');
  }
  const version = cleanString(input.version, 'a semver version', 5, 24);
  if (!SEMVER_RE.test(version)) {
    throw new Error('Use a semver version like 0.1.0.');
  }
  const license = typeof input.license === 'string' ? input.license.trim() : '';
  if (!REGISTRY_LICENSES.includes(license)) {
    throw new Error('Choose an open-source license.');
  }
  const summary = cleanString(input.summary, 'a package summary', 10, 280);
  const repoUrl = cleanString(input.repoUrl, 'a repository URL', 12, 200);
  let parsedUrl;
  try { parsedUrl = new URL(repoUrl); } catch { throw new Error('Enter a valid https:// repository URL.'); }
  if (parsedUrl.protocol !== 'https:' || parsedUrl.username || parsedUrl.password || !parsedUrl.hostname.includes('.') || /\s/.test(repoUrl)) {
    throw new Error('Enter a valid https:// repository URL.');
  }
  const installCommand = cleanString(input.installCommand, 'an install command', 12, 220);
  if (UNSAFE_SHELL_RE.test(installCommand) || (!CLAUDE_INSTALL_RE.test(installCommand) && !NPM_INSTALL_RE.test(installCommand))) {
    throw new Error('Use a standard claude plugin install or npm install command without shell operators.');
  }
  let npmCommand = null;
  if (input.npmCommand !== undefined && input.npmCommand !== null && String(input.npmCommand).trim() !== '') {
    npmCommand = cleanString(input.npmCommand, 'an npm install command', 12, 220);
    if (UNSAFE_SHELL_RE.test(npmCommand) || !NPM_PLUGIN_RE.test(npmCommand)) {
      throw new Error('Use a standard npm install command without shell operators.');
    }
  }
  const rawHooks = Array.isArray(input.hooks)
    ? input.hooks
    : typeof input.hooks === 'string'
      ? input.hooks.split(',').map(h => h.trim()).filter(Boolean)
      : [];
  const hooks = [...new Set(rawHooks)];
  if (!hooks.length || hooks.length > 4 || !hooks.every(h => REGISTRY_HOOKS.includes(h))) {
    throw new Error('Choose 1 to 4 supported hook points.');
  }
  return {
    name,
    role,
    version,
    license,
    summary,
    repoUrl: parsedUrl.href,
    installCommand,
    npmCommand,
    hooks,
    zeroDeps: Boolean(input.zeroDeps),
  };
}

export function validateFeedback(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Send a feedback object.');
  }
  const kind = typeof input.kind === 'string' ? input.kind.trim().toLowerCase() : '';
  if (!FEEDBACK_KINDS.includes(kind)) {
    throw new Error('Choose feature request or bug report.');
  }
  const target = typeof input.target === 'string' ? input.target.trim() : '';
  if (!FEEDBACK_TARGETS.includes(target)) {
    throw new Error('Choose a valid target.');
  }
  const title = cleanString(input.title, 'a title', 3, 160);
  const body = cleanString(input.body, 'the details', 10, 4000);
  return { kind, target, title, body };
}
