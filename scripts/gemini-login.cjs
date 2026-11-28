// User-run interactive Google sign-in; this never starts a model prompt.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const { detect } = require('../lib/production/gemini-cli.cjs');

// Use detect() (not readiness()) so a blocked health file does not prevent re-signing in.
const cli = detect();
if (!cli.available) { console.error(cli.reason || 'Gemini CLI is not installed or not on PATH.'); process.exitCode = 1; }
else {
  // Clear a previous block so the next plan attempt can re-evaluate the installed session.
  const healthFile = path.resolve(process.cwd(), '.local-tools/gemini-health.json');
  try { fs.rmSync(healthFile, { force: true }); } catch {}

  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-google-login-'));
  try {
    console.log('Choose Login with Google and use your Gemini Pro account. After sign-in, exit with /quit.');
    const environment = { ...process.env };
    for (const key of ['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'GOOGLE_GENAI_USE_VERTEXAI', 'GOOGLE_GENAI_USE_GCA', 'NODE_OPTIONS']) delete environment[key];
    const result = spawnSync(cli.executable, [...cli.args, '--extensions', 'none'], { cwd: directory, env: environment, stdio: 'inherit', shell: false });
    if (result.error) console.error(result.error.message);
    process.exitCode = result.status ?? 1;
  } finally {
    const resolved = path.resolve(directory);
    if (resolved.startsWith(path.resolve(os.tmpdir()) + path.sep) && path.basename(resolved).startsWith('studio-google-login-')) fs.rmSync(resolved, { recursive: true, force: true });
  }
}
