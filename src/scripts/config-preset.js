const controls = {
  managedOnly: 'opt-managed-only',
  failBlock: 'opt-fail-block',
  includePlugins: 'opt-plugins',
  neverAuto: 'opt-never-auto',
  narrowAllow: 'opt-narrow-allow',
};

function configJSON({ managedOnly, failBlock, includePlugins, neverAuto, narrowAllow }) {
  const cfg = {
    $schema: 'https://bndry.dev/schemas/managed-settings.v1.json',
    allowManagedHooksOnly: managedOnly,
    hooks: {
      defaultPolicy: {
        onFailure: failBlock ? 'block' : 'ask',
        timeoutMs: 5000
      }
    },
    permissions: {
      defaultMode: 'ask',
      allow: narrowAllow
        ? ['Bash(git status)', 'Bash(git diff)', 'Bash(npm test)']
        : [],
      ask: neverAuto
        ? [
            'Bash(npm publish*)',
            'Bash(terraform apply*)',
            'Bash(kubectl apply*)',
            'Bash(git push --force*)',
            'Bash(gh pr merge*)'
          ]
        : [],
      deny: neverAuto
        ? [
            'Edit(.claude/**)',
            'Write(.claude/**)',
            'Edit(.git/hooks/**)',
            'Read(.env*)',
            'Edit(.env*)'
          ]
        : []
    }
  };

  if (includePlugins) {
    cfg.enabledPlugins = {
      'permissions@hook-guidance': true,
      'hook-guidance@hook-guidance': true,
      'maps@hook-guidance': true
    };
  }

  return JSON.stringify(cfg, null, 2);
}

export function wirePreset(doc) {
  const inputs = Object.entries(controls).map(([key, id]) => [key, doc.getElementById(id)]);
  const read = () => Object.fromEntries(inputs.map(([key, input]) => [key, input.checked]));
  const output = doc.getElementById('cfg-output');
  const copy = doc.getElementById('cfg-copy-btn');

  function renderConfig(options) {
    if (!options || Object.keys(options).length !== inputs.length ||
        inputs.some(([key]) => !Object.hasOwn(options, key) || typeof options[key] !== 'boolean')) return false;
    for (const [key, input] of inputs) input.checked = options[key];
    const json = configJSON(options);
    output.textContent = json;
    copy.setAttribute('data-copy', json);
    return true;
  }

  for (const [, input] of inputs) input.addEventListener('change', () => renderConfig(read()));
  renderConfig(read());
  return { read, renderConfig };
}
