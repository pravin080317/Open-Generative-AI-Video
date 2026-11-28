const { test } = require('node:test');
const assert = require('node:assert/strict');
const { validate, template, subtitles, render } = require('../scripts/production.cjs');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');

test('rejects invalid input before media work', () => {
  for (const patch of [{ format: 'square' }, { language: 'xx' }, { recipe: 'unknown' }, { scenes: [] }, { scenes: [{ durationSeconds: -1, caption: '' }] }]) {
    assert.throws(() => validate({ ...template('test'), ...patch }));
  }
});
test('renders real silent footage, stills and separate audio; resumes cached scenes', { skip: !process.env.FFMPEG_PATH }, () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'local-production-'));
  const ffmpeg = process.env.FFMPEG_PATH;
  const generate = args => {
    const result = spawnSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { cwd: directory, encoding: 'utf8', windowsHide: true });
    assert.equal(result.status, 0, result.stderr);
  };
  try {
    generate(['-f', 'lavfi', '-i', 'color=c=blue:s=128x128:r=24', '-t', '0.5', '-an', '-c:v', 'libx264', 'silent.mp4']);
    generate(['-f', 'lavfi', '-i', 'color=c=red:s=128x128', '-frames:v', '1', 'still.png']);
    generate(['-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.2', 'voice.wav']);
    const project = template('Integration test');
    project.scenes = [
      { id: 'silent', durationSeconds: 0.5, caption: 'Silent clip', media: 'silent.mp4' },
      { id: 'still', durationSeconds: 0.5, caption: 'Still plus audio', media: 'still.png', audio: 'voice.wav' }
    ];
    const file = path.join(directory, 'project.json');
    fs.writeFileSync(file, JSON.stringify(project));
    render(file, { burn: true });
    const stateFile = path.join(directory, 'render', 'job.json');
    const state = JSON.parse(fs.readFileSync(stateFile));
    assert.equal(state.status, 'awaiting_review');
    const clip = path.join(directory, 'render', state.completedScenes[0]);
    const modified = fs.statSync(clip).mtimeMs;
    render(file, { burn: true });
    assert.equal(fs.statSync(clip).mtimeMs, modified);
    project.scenes[0].media = 'missing.mp4';
    fs.writeFileSync(file, JSON.stringify(project));
    assert.throws(() => render(file), /Missing media/);
    assert.equal(JSON.parse(fs.readFileSync(stateFile)).status, 'failed');
    assert.equal(fs.existsSync(path.join(directory, 'render', 'render.lock')), false);
  } finally { fs.rmSync(directory, { recursive: true, force: true }); }
});
test('caption timestamps stay contiguous across a minute and preserve Tamil', () => {
  const result = subtitles([{ durationSeconds: 59.5, caption: 'வணக்கம்' }, { durationSeconds: 8, caption: 'Next' }]);
  assert.match(result, /00:00:00,000 --> 00:00:59,500\nவணக்கம்/);
  assert.match(result, /00:00:59,500 --> 00:01:07,500\nNext/);
});
