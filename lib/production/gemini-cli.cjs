// Optional text-only planning through the officially supported Gemini CLI.
// Media generation remains a separate provider capability.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');

function packageEntry(packageRoot) {
  try {
    const root = fs.realpathSync(packageRoot);
    const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    if (manifest.name !== '@google/gemini-cli') return null;
    const bin = typeof manifest.bin === 'string' ? manifest.bin : manifest.bin?.gemini;
    if (typeof bin !== 'string' || path.isAbsolute(bin)) return null;
    const entry = fs.realpathSync(path.resolve(root, bin));
    const relative = path.relative(root, entry);
    if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) return null;
    if (!/\.(?:c?js|mjs)$/i.test(entry) || !fs.statSync(entry).isFile()) return null;
    return entry;
  } catch { return null; }
}

function detect({ env = process.env, platform = process.platform, cwd = process.cwd() } = {}) {
  const configured = env.GEMINI_CLI_PATH;
  if (configured) {
    if (!path.isAbsolute(configured) || !fs.statSync(configured, { throwIfNoEntry: false })?.isFile()) {
      return { available: false, reason: 'GEMINI_CLI_PATH must point to an existing absolute .js or executable path.' };
    }
    if (/\.(?:c?js|mjs)$/i.test(configured)) return { available: true, executable: process.execPath, args: [configured] };
    if (/\.(?:cmd|bat|ps1)$/i.test(configured)) return { available: false, reason: 'Set GEMINI_CLI_PATH to the JavaScript entrypoint declared by the Gemini CLI package, or a native executable, rather than a shell wrapper.' };
    if (platform === 'win32' && !/\.exe$/i.test(configured)) return { available: false, reason: 'On Windows use an absolute .js or .exe path for GEMINI_CLI_PATH.' };
    return { available: true, executable: configured, args: [] };
  }
  for (const packageRoot of [
    path.resolve(cwd, '.local-tools', 'gemini', 'node_modules', '@google', 'gemini-cli'),
    path.resolve(cwd, 'node_modules', '@google', 'gemini-cli')
  ]) {
    const entry = packageEntry(packageRoot);
    if (entry) return { available: true, executable: process.execPath, args: [entry] };
  }
  const directories = (env.PATH || env.Path || '').split(platform === 'win32' ? ';' : path.delimiter).filter(Boolean);
  for (const directory of directories) {
    // npm's Windows .cmd shim is deliberately not executed through a shell.
    const npmEntry = packageEntry(path.resolve(directory, 'node_modules', '@google', 'gemini-cli'));
    if (npmEntry) return { available: true, executable: process.execPath, args: [npmEntry] };
    const executable = path.resolve(directory, platform === 'win32' ? 'gemini.exe' : 'gemini');
    if (fs.statSync(executable, { throwIfNoEntry: false })?.isFile()) return { available: true, executable, args: [] };
  }
  return { available: false, reason: 'Gemini CLI is not installed or not on PATH. Install the official @google/gemini-cli package and sign in with Google, or use manual storyboard import.' };
}

function restrictiveSettings() {
  return {
    tools: { core: [], allowed: [], discoveryCommand: '', callCommand: '' },
    admin: { secureModeEnabled: true, extensions: { enabled: false }, mcp: { enabled: false }, skills: { enabled: false } },
    hooksConfig: { enabled: false }, skills: { enabled: false },
    experimental: { enableAgents: false, autoMemory: false, extensionManagement: false },
    context: {
      fileName: `STUDIO_NO_CONTEXT_${randomUUID()}.md`, includeDirectoryTree: false,
      memoryBoundaryMarkers: [], includeDirectories: [], loadFromIncludeDirectories: false
    },
    general: { maxAttempts: 1, retryFetchErrors: false, enableAutoUpdate: false, enableAutoUpdateNotification: false, plan: { enabled: true, modelRouting: false } },
    model: { maxSessionTurns: 1 },
    security: { auth: { selectedType: 'oauth-personal' }, disableYoloMode: true, disableAlwaysAllow: true },
    billing: { overageStrategy: 'never' }, telemetry: { enabled: false, logPrompts: false }, ide: { enabled: false }
  };
}

function readiness(options = {}) {
  const cli = detect(options);
  if (!cli.available) return cli;
  try {
    const health = JSON.parse(fs.readFileSync(path.resolve(options.cwd || process.cwd(), '.local-tools/gemini-health.json'), 'utf8'));
    if (health.blocked && health.entry === (cli.args[0] || cli.executable)) return { ...cli, available: false, installed: true, code: health.code, reason: health.reason };
  } catch {}
  return cli;
}
function classifyFailure(diagnostic) {
  if (/UNSUPPORTED_CLIENT|This client is no longer supported/i.test(diagnostic)) return { code: 'GEMINI_UNSUPPORTED_CLIENT', reason: 'Google rejected this Gemini CLI session as UNSUPPORTED_CLIENT. Your sign-in is saved; signing in repeatedly will not fix this client/account rejection. Use manual storyboard import while a supported planning route is evaluated.' };
  if (/Skipping system settings file|insecure.*settings|not owned by a trusted administrator/i.test(diagnostic)) return { code: 'GEMINI_SETTINGS_REJECTED', reason: 'Gemini CLI rejected the isolated planner settings on this computer. Planning is disabled rather than running without the intended restrictions. Use manual storyboard import; signing in again will not fix this.' };
  if (/not running in a trusted directory|folder is not trusted/i.test(diagnostic)) return { code: 'GEMINI_WORKSPACE_UNTRUSTED', reason: 'Gemini CLI rejected the isolated planning workspace. Use manual storyboard import; signing in again will not fix workspace trust.' };
  return null;
}
function block(capability, failure, cwd) {
  const file = path.resolve(cwd, '.local-tools/gemini-health.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ blocked: true, entry: capability.args[0] || capability.executable, ...failure, checkedAt: new Date().toISOString() }, null, 2));
}

function childEnvironment(env, settingsFile) {
  // Preserve the normal OAuth storage location, but do not pass API keys, Node
  // preload flags, or other application credentials to the planning process.
  const allowed = new Set([
    'PATH', 'PATHEXT', 'SYSTEMROOT', 'WINDIR', 'COMSPEC', 'TEMP', 'TMP', 'TMPDIR',
    'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'HOME', 'APPDATA', 'LOCALAPPDATA',
    'PROGRAMFILES', 'PROGRAMFILES(X86)', 'LANG', 'LC_ALL', 'GEMINI_CLI_HOME'
  ]);
  const result = Object.fromEntries(Object.entries(env).filter(([name]) => allowed.has(name.toUpperCase())));
  result.GEMINI_CLI_SYSTEM_SETTINGS_PATH = settingsFile;
  result.NO_COLOR = '1';
  return result;
}

function planningPrompt(project) {
  return `Write an original English short-video storyboard as JSON only. Use the supplied project schema and preserve its topic, recipe, language, format, recurring character identity and scene count. Write a hook, escalation and payoff. Each scene needs direction, a detailed visual prompt, spoken dialogue, and caption exactly matching dialogue. Target 12-17 spoken words per 8 seconds, one narrator and one recurring host. Maintain costume and face continuity. Historical time travel is fiction; do not present invented events as established facts. Leave media and audio paths empty. Do not call tools, read files, create a plan file, or ask follow-up questions. Return the project JSON directly.\n\n${JSON.stringify(project)}`;
}

function checkContextSettings(env) {
  const cliHome = env.GEMINI_CLI_HOME || (process.platform === 'win32' ? env.USERPROFILE : env.HOME) || os.homedir();
  const file = path.join(cliHome, '.gemini', 'settings.json');
  if (!fs.existsSync(file)) return;
  let settings;
  try {
    if (fs.statSync(file).size > 1024 * 1024) throw Error('Too large');
    settings = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch { throw Error('Gemini CLI user settings could not be checked for isolated planning. Use manual storyboard import or a dedicated CLI profile.'); }
  // Upstream CONCAT-merges this setting; an empty session array cannot remove
  // directories inherited from a user's profile. Refuse instead of exposing them.
  if ((settings.context?.includeDirectories?.length || 0) || (settings.includeDirectories?.length || 0)) throw Error('Gemini CLI has additional workspace directories configured. Use manual storyboard import or a dedicated CLI profile without extra directories.');
}

function parseOutput(stdout) {
  let envelope;
  try { envelope = JSON.parse(stdout.trim()); } catch { throw Error('Gemini CLI returned invalid structured output. The saved storyboard was kept.'); }
  if (envelope.error || typeof envelope.response !== 'string') throw Error('Gemini CLI did not return a storyboard. Check your Google sign-in and remaining subscription allowance.');
  let result;
  try { result = JSON.parse(envelope.response.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')); }
  catch { throw Error('Gemini CLI returned a response without valid storyboard JSON. The saved storyboard was kept.'); }
  if (!result || typeof result !== 'object' || Array.isArray(result) || !Array.isArray(result.scenes)) throw Error('Gemini CLI returned an invalid storyboard structure. The saved storyboard was kept.');
  return result;
}

async function plan(project, { env = process.env, spawnImpl = spawn, timeoutMs = 120000, cwd = process.cwd() } = {}) {
  if (project.language !== 'en') throw Error('The initial Gemini CLI storyboard adapter targets English.');
  if (!Number.isFinite(timeoutMs) || timeoutMs < 1 || timeoutMs > 300000) throw Error('Gemini CLI timeout must be between 1 and 300000 milliseconds.');
  const capability = readiness({ env, cwd });
  if (!capability.available) throw Error(capability.reason);
  checkContextSettings(env);
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'video-studio-gemini-'));
  const settingsFile = path.join(temporary, '.gemini', 'settings.json');
  fs.mkdirSync(path.dirname(settingsFile));
  fs.writeFileSync(settingsFile, JSON.stringify(restrictiveSettings()));
  let canCleanup = true;
  try {
    const stdout = await new Promise((resolve, reject) => {
      let output = ''; let diagnostic = ''; let bytes = 0; let finished = false; let timer; let killTimer; let pendingError;
      const args = [...capability.args, '--extensions', 'none', '--approval-mode', 'plan', '--output-format', 'json', '--prompt', 'Use the piped project instructions to return the complete storyboard JSON directly.'];
      const child = spawnImpl(capability.executable, args, { cwd: temporary, env: childEnvironment(env, settingsFile), windowsHide: true, shell: false, stdio: ['pipe', 'pipe', 'pipe'] });
      canCleanup = false;
      const finish = (error, value) => {
        if (finished) return;
        finished = true; clearTimeout(timer); clearTimeout(killTimer);
        if (error) reject(error); else resolve(value);
      };
      const stop = error => {
        pendingError ||= error;
        child.kill('SIGKILL');
        if (finished) return;
        // Normally close follows termination; wait for it before removing cwd.
        // If the OS cannot terminate the process, leave the credential-free temp
        // directory instead of deleting files still in use or hanging forever.
        killTimer = setTimeout(() => {
          child.stdin.destroy?.(); child.stdout.destroy?.(); child.stderr.destroy?.(); child.unref?.();
          finish(pendingError);
        }, 3000);
      };
      timer = setTimeout(() => stop(Error('Gemini CLI planning timed out. No automatic retry was submitted.')), timeoutMs);
      const receive = (chunk, collect) => {
        bytes += Buffer.byteLength(chunk);
        if (bytes > 2 * 1024 * 1024) { if (!pendingError) stop(Error('Gemini CLI output exceeded the local size limit.')); return; }
        if (collect) output += chunk.toString();
        else {
          diagnostic += chunk.toString();
          const failure = classifyFailure(diagnostic);
          if (failure && !pendingError) {
            block(capability, failure, cwd);
            const error = Error(failure.reason); error.code = failure.code;
            stop(error);
          }
        }
      };
      child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
      child.stdout.on('data', chunk => receive(chunk, true));
      child.stderr.on('data', chunk => receive(chunk, false));
      child.on('error', () => { canCleanup = !child.pid; finish(Error('Unable to start Gemini CLI. Check its installation and configured path.')); });
      child.on('close', code => {
        canCleanup = true;
        if (pendingError) finish(pendingError);
        else if (code !== 0) finish(Error('Gemini CLI planning failed. No automatic retry or paid API fallback was attempted. The saved storyboard was kept.'));
        else finish(null, output);
      });
      child.stdin.on('error', () => { if (!pendingError && !finished) stop(Error('Unable to send the storyboard request to Gemini CLI.')); });
      child.stdin.end(planningPrompt(project));
    });
    return parseOutput(stdout);
  } finally {
    const resolved = path.resolve(temporary);
    if (canCleanup && resolved.startsWith(path.resolve(os.tmpdir()) + path.sep) && path.basename(resolved).startsWith('video-studio-gemini-')) fs.rmSync(resolved, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

module.exports = { plan, detect, readiness };
