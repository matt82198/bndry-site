// Linux integration probe. The inner process has a disposable HOME, /tmp and policy directory.
// A local endpoint supplies only the Read and Edit calls. No external model or user account.
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

if (import.meta.filename !== '/probe.mjs') {
  const root = fs.mkdtempSync(join(tmpdir(), 'bndry-managed-'));
  try {
    const cli = fs.realpathSync(execFileSync('which', ['claude'], { encoding: 'utf8' }).trim());
    const env = { ...process.env, HOME: root, CLAUDE_CONFIG_DIR: join(root, 'cfg') };
    for (const args of [['marketplace', 'add', 'matt82198/bndry'], ['install', 'permissions@bndry', '--scope', 'user']]) {
      execFileSync(cli, ['plugin', ...args], { env, cwd: root, stdio: 'inherit', timeout: 120000 });
    }
    execFileSync('bwrap', [
      '--die-with-parent', '--ro-bind', '/usr', '/usr', '--symlink', 'usr/bin', '/bin',
      '--symlink', 'usr/lib', '/lib', '--symlink', 'usr/lib64', '/lib64',
      '--dev', '/dev', '--proc', '/proc', '--tmpfs', '/tmp', '--tmpfs', '/etc/claude-code',
      '--ro-bind', cli, '/cli', '--ro-bind', import.meta.filename, '/probe.mjs',
      '--ro-bind', resolve('dist/managed-settings.json'), '/policy.json',
      '--ro-bind', env.CLAUDE_CONFIG_DIR, '/source',
      '--clearenv', '--setenv', 'PATH', '/usr/bin:/bin', '--setenv', 'HOME', '/tmp/home',
      '--chdir', '/tmp', '/usr/bin/node', '/probe.mjs',
    ], { stdio: 'inherit', timeout: 90000 });
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
} else {
  await checkPolicy();
}

async function checkPolicy() {
  let turns = 0;
  const server = createServer(async (req, res) => {
    let data = '';
    for await (const chunk of req) data += chunk;
    if (!req.url.startsWith('/v1/messages') || !data.includes('PROBE')) return res.writeHead(404).end();
    const n = turns++;
    const input = { file_path: '/tmp/repo/.env' };
    if (n === 1) Object.assign(input, { old_string: 'TEST=old', new_string: 'TEST=new' });
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    function emit(type, fields) {
      res.write('event: ' + type + '\ndata: ' + JSON.stringify({ type, ...fields }) + '\n\n');
    }
    emit('message_start', { message: { type: 'message', id: 'msg_t' + n, model: 'claude-sonnet-4-6',
      role: 'assistant', usage: { input_tokens: 0, output_tokens: 0 }, content: [], stop_reason: null } });
    emit('content_block_start', { index: 0, content_block: n < 2
      ? { type: 'tool_use', name: n ? 'Edit' : 'Read', id: 'toolu_' + n, input: {} }
      : { type: 'text', text: '' } });
    emit('content_block_delta', { index: 0, delta: n < 2
      ? { type: 'input_json_delta', partial_json: JSON.stringify(input) } : { type: 'text_delta', text: 'Done' } });
    emit('content_block_stop', { index: 0 });
    emit('message_delta', { delta: { stop_reason: n < 2 ? 'tool_use' : 'end_turn' }, usage: { output_tokens: 0 } });
    emit('message_stop', {});
    res.end();
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    fs.mkdirSync('/tmp/home');
    fs.mkdirSync('/tmp/repo');
    process.chdir('/tmp/repo');
    const env = { ...process.env, ANTHROPIC_API_KEY: randomUUID(),
      ANTHROPIC_BASE_URL: 'http://127.0.0.1:' + server.address().port,
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', CLAUDE_CONFIG_DIR: '/tmp/cfg' };
    const file = '/etc/claude-code/managed-settings.json';
    const policy = JSON.parse(fs.readFileSync('/policy.json'));
    let plugin;
    for (const mode of ['control', 'managed-only', 'enabled', 'crash', 'removed']) {
      if (mode === 'managed-only') {
        fs.cpSync('/source/plugins', '/tmp/cfg/plugins', { recursive: true });
        for (const name of ['known_marketplaces', 'installed_plugins']) {
          const f = '/tmp/cfg/plugins/' + name + '.json';
          const doc = JSON.parse(fs.readFileSync(f));
          if (doc.bndry) doc.bndry.installLocation = '/tmp/cfg/plugins/marketplaces/bndry';
          else {
            const record = doc.plugins['permissions@bndry'][0];
            assert.match(record.version, /^\d+\.\d+\.\d+$/);
            plugin = record.installPath = '/tmp/cfg/plugins/cache/bndry/permissions/' + record.version;
          }
          fs.writeFileSync(f, JSON.stringify(doc));
        }
        fs.copyFileSync('/source/settings.json', '/tmp/cfg/settings.json');
        fs.writeFileSync(file, JSON.stringify({ allowManagedHooksOnly: true, enabledPlugins: policy.enabledPlugins }));
      }
      if (mode === 'enabled') fs.writeFileSync(file, JSON.stringify(policy));
      if (mode === 'crash') fs.writeFileSync(join(plugin, 'hooks/register.js'),
        'export function register(on){on("tool.check",async ($,event,next)=>{throw new Error("injected crash")})}');
      if (mode === 'removed') {
        fs.rmSync(plugin, { recursive: true });
        fs.rmSync('/tmp/cfg/plugins/marketplaces/bndry/plugins/permissions', { recursive: true });
      }
      fs.writeFileSync('.env', 'TEST=old');
      turns = 0;
      const start = performance.now();
      const child = spawn('/cli', ['-p', 'PROBE', '--model', 'sonnet', '--allowedTools', 'Read,Edit',
        '--output-format', 'json', '--debug-file', '/tmp/log-' + mode], { env, timeout: 25000, stdio: ['ignore', 'ignore', 'inherit'] });
      const [code] = await once(child, 'close');
      const result = fs.readFileSync('.env', 'utf8');
      console.log(mode, code, turns, result, Math.round(performance.now() - start), 'ms');
      assert.equal(code, 0);
      assert.equal(turns, 3);
      assert.equal(result, ['control', 'managed-only'].includes(mode) ? 'TEST=new' : 'TEST=old');
      const log = fs.readFileSync('/tmp/log-' + mode, 'utf8');
      if (mode === 'enabled') assert.match(log, /permissions@bndry tool.check settled/);
      if (mode === 'crash') assert.match(log, /threw Error: injected crash/);
      if (mode === 'removed') assert.match(log, /plugin-cache-miss/);
    }
  } finally { server.close(); }
}
