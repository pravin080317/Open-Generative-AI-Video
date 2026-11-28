// Free high-quality neural TTS for local short video production.
// Powered by edge-tts (Microsoft Azure Neural voices). Zero API key or billing required.

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

// Top viral voices for YouTube Shorts & Instagram Reels
const POPULAR_VOICES = [
  { id: 'en-US-ChristopherNeural', name: 'Christopher', style: 'Deep & Authoritative (Top for History/Doc Shorts)', gender: 'Male' },
  { id: 'en-US-GuyNeural', name: 'Guy', style: 'Casual & Energetic Explainer', gender: 'Male' },
  { id: 'en-US-JennyNeural', name: 'Jenny', style: 'Warm & Natural Storyteller', gender: 'Female' },
  { id: 'en-US-EricNeural', name: 'Eric', style: 'Young, Fast-Paced Dynamic Voice', gender: 'Male' },
  { id: 'en-US-AriaNeural', name: 'Aria', style: 'Crisp & Professional Narration', gender: 'Female' },
  { id: 'en-GB-RyanNeural', name: 'Ryan (British)', style: 'Sophisticated Documentary', gender: 'Male' },
  { id: 'ta-IN-PallaviNeural', name: 'Pallavi (Tamil)', style: 'Natural Tamil Narration', gender: 'Female' },
  { id: 'ta-IN-ValluvarNeural', name: 'Valluvar (Tamil)', style: 'Clear Tamil Storyteller', gender: 'Male' }
];

function pythonExecutable() {
  return process.env.PYTHON_PATH || 'python';
}

function localToolsDir() {
  return path.resolve(process.cwd(), '.local-tools');
}

function isAvailable() {
  const py = pythonExecutable();
  const script = `
import sys
sys.path.insert(0, r"${localToolsDir()}")
try:
    import edge_tts
    print("OK")
except Exception as e:
    print(e)
`;
  const res = spawnSync(py, ['-c', script], { encoding: 'utf8', windowsHide: true });
  return res.status === 0 && res.stdout.includes('OK');
}

async function synthesize(text, outputFile, { voice = 'en-US-ChristopherNeural', rate = '+0%' } = {}) {
  if (!text || !text.trim()) throw new Error('Text to synthesize cannot be empty.');
  const py = pythonExecutable();
  const absOutput = path.resolve(outputFile);
  fs.mkdirSync(path.dirname(absOutput), { recursive: true });

  const pyCode = `
import sys, asyncio
sys.path.insert(0, r"${localToolsDir()}")
import edge_tts

async def main():
    text = sys.stdin.read().strip()
    voice = "${voice}"
    rate = "${rate}"
    communicate = edge_tts.Communicate(text, voice, rate=rate)
    await communicate.save(r"${absOutput}")

asyncio.run(main())
`;

  const child = spawnSync(py, ['-c', pyCode], {
    input: text,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 30000
  });

  if (child.error) throw new Error(`TTS process failed: ${child.error.message}`);
  if (child.status !== 0 || !fs.existsSync(absOutput) || fs.statSync(absOutput).size === 0) {
    throw new Error(`TTS failed (${child.status}): ${(child.stderr || child.stdout || '').trim()}`);
  }

  return { path: absOutput, voice, bytes: fs.statSync(absOutput).size };
}

module.exports = {
  POPULAR_VOICES,
  isAvailable,
  synthesize
};
