const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { plan, detect, readiness } = require('../lib/production/gemini-cli.cjs');

function fixture() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'gemini-adapter-test-'));
  const entry = path.join(directory, 'gemini.js'); fs.writeFileSync(entry, '// fake executable; never run');
  return { directory, env: { GEMINI_CLI_PATH: entry, GEMINI_CLI_HOME: directory, PATH: process.env.PATH, USERPROFILE: process.env.USERPROFILE, HOME: process.env.HOME, MUAPI_API_KEY: 'must-not-leak', OPENAI_API_KEY: 'must-not-leak', GEMINI_API_KEY: 'must-not-leak', GOOGLE_API_KEY: 'must-not-leak', NODE_OPTIONS: '--require malicious.js' }, cleanup() {
    const target = path.resolve(directory); assert.ok(target.startsWith(path.resolve(os.tmpdir()) + path.sep)); fs.rmSync(target, { recursive: true, force: true });
  } };
}
function fakeSpawn(inspect, { stdout, stderr = '', code = 0, neverClose = false } = {}) {
  return (command, args, options) => {
    const child = new EventEmitter(); child.stdout = new PassThrough(); child.stderr = new PassThrough(); child.stdin = new PassThrough();
    let input = ''; child.stdin.on('data', chunk => { input += chunk; });
    child.kill = () => { child.emit('close', 1); return true; };
    child.stdin.on('finish', () => queueMicrotask(() => {
      inspect?.({ command, args, options, input });
      if (neverClose) return;
      child.stdout.end(stdout || ''); child.stderr.end(stderr); child.emit('close', code);
    }));
    return child;
  };
}
const project = { topic: 'Original English story', language: 'en', scenes: [{ dialogue: '' }] };

test('unsupported clients are blocked without sending users through repeated sign-in', async () => {
  const files = fixture(); let calls = 0;
  const options = { env: files.env, cwd: files.directory, spawnImpl: fakeSpawn(() => { calls++; }, { code: 1, stderr: 'IneligibleTierError: UNSUPPORTED_CLIENT. This client is no longer supported.' }) };
  try {
    await assert.rejects(plan(project, options), error => error.code === 'GEMINI_UNSUPPORTED_CLIENT' && /signing in repeatedly will not fix/.test(error.message));
    assert.equal(readiness({ env: files.env, cwd: files.directory }).available, false);
    await assert.rejects(plan(project, options), /UNSUPPORTED_CLIENT/);
    assert.equal(calls, 1);
  } finally { files.cleanup(); }
});
test('rejected planner settings stop the CLI rather than accepting weaker restrictions', async () => {
  const files = fixture();
  try {
    await assert.rejects(plan(project, { env: files.env, cwd: files.directory, spawnImpl: fakeSpawn(null, { code: 1, stderr: 'Security Warning: Skipping system settings file: directory is not owned by a trusted administrator' }) }), error => error.code === 'GEMINI_SETTINGS_REJECTED');
    const state = readiness({ env: files.env, cwd: files.directory });
    assert.equal(state.available, false); assert.equal(state.installed, true);
    assert.match(state.reason, /rather than running without/);
  } finally { files.cleanup(); }
});

test('detect fails without an installed executable and rejects shell wrapper configuration', () => {
  assert.equal(detect({ env: { GEMINI_CLI_PATH: 'relative.js' } }).available, false);
  const files = fixture();
  try {
    assert.equal(detect({ env: { PATH: '' }, cwd: files.directory }).available, false);
    const wrapper = path.join(files.directory, 'gemini.cmd'); fs.writeFileSync(wrapper, '@echo off');
    assert.equal(detect({ env: { GEMINI_CLI_PATH: wrapper } }).available, false);
  } finally { files.cleanup(); }
});
test('Gemini adapter isolates context, disables tools/hooks/MCP and strips API credentials', async () => {
  const files = fixture(); let workingDirectory;
  try {
    const result = await plan(project, { env: files.env, spawnImpl: fakeSpawn(({ command, args, options, input }) => {
      workingDirectory = options.cwd;
      assert.equal(command, process.execPath); assert.equal(options.shell, false);
      assert.ok(args.includes('--output-format')); assert.ok(args.includes('json'));
      assert.equal(args[args.indexOf('--extensions') + 1], 'none');
      assert.equal(args[args.indexOf('--approval-mode') + 1], 'plan');
      assert.ok(!args.includes('--allowed-tools')); assert.ok(!args.includes('--yolo'));
      assert.ok(input.includes(project.topic)); assert.ok(!args.join(' ').includes(project.topic));
      const settings = JSON.parse(fs.readFileSync(options.env.GEMINI_CLI_SYSTEM_SETTINGS_PATH));
      assert.deepEqual(settings.tools.core, []); assert.equal(settings.admin.mcp.enabled, false);
      assert.equal(settings.hooksConfig.enabled, false); assert.equal(settings.skills.enabled, false);
      assert.equal(settings.context.includeDirectoryTree, false); assert.deepEqual(settings.context.memoryBoundaryMarkers, []);
      assert.equal(settings.billing.overageStrategy, 'never'); assert.equal(settings.security.auth.selectedType, 'oauth-personal');
      for (const name of ['MUAPI_API_KEY', 'OPENAI_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY', 'NODE_OPTIONS']) assert.equal(options.env[name], undefined);
    }, { stdout: JSON.stringify({ response: '```json\n{"scenes":[{"dialogue":"Hello"}]}\n```' }) }) });
    assert.equal(result.scenes[0].dialogue, 'Hello'); assert.equal(fs.existsSync(workingDirectory), false);
  } finally { files.cleanup(); }
});
test('Gemini adapter fails closed on malformed output and does not expose provider stderr', async () => {
  const files = fixture();
  try {
    await assert.rejects(plan(project, { env: files.env, spawnImpl: fakeSpawn(null, { stdout: 'not-json' }) }), /invalid structured output/);
    await assert.rejects(plan(project, { env: files.env, spawnImpl: fakeSpawn(null, { stdout: JSON.stringify({ response: 'not-json' }) }) }), /without valid storyboard JSON/);
    await assert.rejects(plan(project, { env: files.env, spawnImpl: fakeSpawn(null, { code: 1, stderr: 'private-token-value' }) }), error => !error.message.includes('private-token-value') && /planning failed/.test(error.message));
  } finally { files.cleanup(); }
});
test('Gemini adapter bounds one planning call and never automatically retries a timeout', async () => {
  const files = fixture(); let calls = 0;
  try {
    await assert.rejects(plan(project, { env: files.env, timeoutMs: 10, spawnImpl: fakeSpawn(() => { calls++; }, { neverClose: true }) }), /timed out/);
    assert.equal(calls, 1);
    await assert.rejects(plan(project, { env: { PATH: '' }, cwd: files.directory }), /not installed/);
  } finally { files.cleanup(); }
});
test('detect resolves package-declared CLI bins in project-local and PATH npm installations', () => {
  const files = fixture();
  function install(prefix, bin) {
    const root = path.join(prefix, 'node_modules', '@google', 'gemini-cli');
    fs.mkdirSync(path.join(root, path.dirname(bin)), { recursive: true });
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: '@google/gemini-cli', bin: { gemini: bin } }));
    fs.writeFileSync(path.join(root, bin), '// fake CLI; not executed');
    return path.join(root, bin);
  }
  try {
    const entry = install(path.join(files.directory, '.local-tools', 'gemini'), 'bundle/gemini.js');
    assert.deepEqual(detect({ env: { PATH: '' }, cwd: files.directory }), { available: true, executable: process.execPath, args: [fs.realpathSync(entry)] });
    const globalPrefix = path.join(files.directory, 'global-npm');
    const globalEntry = install(globalPrefix, 'dist/index.js');
    const isolatedCwd = path.join(files.directory, 'empty'); fs.mkdirSync(isolatedCwd);
    assert.deepEqual(detect({ env: { PATH: globalPrefix }, cwd: isolatedCwd }), { available: true, executable: process.execPath, args: [fs.realpathSync(globalEntry)] });
  } finally { files.cleanup(); }
});
test('detect refuses a package bin escaping the package directory', () => {
  const files = fixture();
  try {
    const root = path.join(files.directory, '.local-tools', 'gemini', 'node_modules', '@google', 'gemini-cli');
    fs.mkdirSync(root, { recursive: true });
    fs.writeFileSync(path.join(root, '..', 'outside.js'), '// not an allowed CLI entrypoint');
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: '@google/gemini-cli', bin: { gemini: '../outside.js' } }));
    assert.equal(detect({ env: { PATH: '' }, cwd: files.directory }).available, false);
  } finally { files.cleanup(); }
});
test('Gemini adapter refuses inherited extra directories without changing user settings', async () => {
  const files = fixture(); let called = false;
  try {
    fs.mkdirSync(path.join(files.directory, '.gemini'));
    const settings = '{"context":{"includeDirectories":["private-repository"]}}';
    const file = path.join(files.directory, '.gemini', 'settings.json');
    fs.writeFileSync(file, settings);
    await assert.rejects(plan(project, { env: files.env, spawnImpl: () => { called = true; } }), /additional workspace directories/);
    assert.equal(called, false); assert.equal(fs.readFileSync(file, 'utf8'), settings);
  } finally { files.cleanup(); }
});
test('timed-out planner waits for child exit before removing its working directory', async () => {
  const files = fixture(); let workingDirectory; let exited = false;
  try {
    const spawnImpl = (command, args, options) => {
      workingDirectory = options.cwd;
      const child = fakeSpawn(null, { neverClose: true })(command, args, options);
      child.kill = () => {
        assert.equal(fs.existsSync(workingDirectory), true);
        setTimeout(() => { assert.equal(fs.existsSync(workingDirectory), true); exited = true; child.emit('close', 1); }, 20);
        return true;
      };
      return child;
    };
    await assert.rejects(plan(project, { env: files.env, timeoutMs: 5, spawnImpl }), /timed out/);
    assert.equal(exited, true); assert.equal(fs.existsSync(workingDirectory), false);
  } finally { files.cleanup(); }
});
