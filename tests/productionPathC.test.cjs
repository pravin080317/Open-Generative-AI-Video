const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');

const localTts = require('../lib/production/local-tts.cjs');
const geminiApi = require('../lib/production/gemini-api.cjs');
const store = require('../lib/production/store.cjs');
const { execute } = require('../lib/production/worker.cjs');
const { render, ffmpegPath } = require('../scripts/production.cjs');

test('gemini-api formats requests correctly and parses JSON storyboard envelope', async () => {
  const fakeResponse = {
    candidates: [
      {
        content: {
          parts: [
            {
              text: '```json\n{"scenes":[{"id":"scene-1","direction":"Hook","prompt":"Prompt 1","dialogue":"Did you know this?","caption":"Did you know this?","durationSeconds":8}]}\n```'
            }
          ]
        }
      }
    ]
  };

  let calledUrl = '';
  const fakeFetch = async (url) => {
    calledUrl = url;
    return {
      ok: true,
      json: async () => fakeResponse
    };
  };

  const project = { topic: 'Testing Gemini', language: 'en', scenes: [{ id: 'scene-1', durationSeconds: 8 }] };
  const res = await geminiApi.plan(project, { apiKey: 'fake-test-key', fetchImpl: fakeFetch });

  assert.ok(calledUrl.includes('fake-test-key'));
  assert.equal(res.scenes.length, 1);
  assert.equal(res.scenes[0].dialogue, 'Did you know this?');
});

test('local-tts popular voices catalog contains expected viral voices', () => {
  assert.ok(Array.isArray(localTts.POPULAR_VOICES));
  assert.ok(localTts.POPULAR_VOICES.length >= 6);
  assert.ok(localTts.POPULAR_VOICES.some(v => v.id === 'en-US-ChristopherNeural'));
  assert.ok(localTts.POPULAR_VOICES.some(v => v.id.includes('Pallavi')));
});

test('local-tts detects python and edge-tts runtime', () => {
  const available = localTts.isAvailable();
  assert.equal(available, true, 'edge-tts should be available in .local-tools');
});

test('production worker narrate action synthesizes free voiceover into resolved.json', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'path-c-worker-'));
  const origRoot = process.env.PRODUCTION_DIR;
  process.env.PRODUCTION_DIR = tempDir;

  try {
    const id = store.create({ topic: 'Lost Kingdom', recipe: 'HISTORY_VLOG' });
    const project = store.load(id);
    project.scenes[0].dialogue = 'Deep beneath the ocean lies an ancient secret.';
    store.write(path.join(store.folder(id), 'project.json'), project);

    // Mock synthesize to keep unit test fast and offline
    let mockedSynthesized = false;
    const injectedTts = async (text, file) => {
      mockedSynthesized = true;
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, 'fake-mp3-bytes');
      return { path: file };
    };

    const state = await execute({ id, action: 'narrate' }, {
      tts: injectedTts,
      duration: () => 3.5
    });

    assert.equal(state.status, 'completed');
    assert.equal(mockedSynthesized, true);

    const resolved = store.read(path.join(store.folder(id), 'resolved.json'));
    assert.ok(resolved.scenes[0].audio.includes('assets/scene-1.mp3'));
    assert.equal(resolved.scenes[0].caption, 'Deep beneath the ocean lies an ancient secret.');
    assert.ok(resolved.scenes[0].durationSeconds >= 3.5);
  } finally {
    process.env.PRODUCTION_DIR = origRoot;
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('render with zoom-in and zoom-out camera motion creates playable clips', { skip: !process.env.FFMPEG_PATH }, () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'path-c-render-'));
  const ffmpeg = process.env.FFMPEG_PATH;

  const generate = args => {
    const res = spawnSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...args], {
      cwd: directory,
      encoding: 'utf8',
      windowsHide: true
    });
    assert.equal(res.status, 0, res.stderr);
  };

  try {
    generate(['-f', 'lavfi', '-i', 'color=c=navy:s=720x1280', '-frames:v', '1', 'scene1.png']);
    generate(['-f', 'lavfi', '-i', 'color=c=maroon:s=720x1280', '-frames:v', '1', 'scene2.png']);
    generate(['-f', 'lavfi', '-i', 'sine=frequency=500:duration=0.5', 'audio1.wav']);
    generate(['-f', 'lavfi', '-i', 'sine=frequency=600:duration=0.5', 'audio2.wav']);

    const project = {
      version: 1,
      topic: 'Path C Test',
      recipe: 'HISTORY_VLOG',
      language: 'en',
      format: '9:16',
      scenes: [
        { id: 'scene-1', durationSeconds: 0.5, caption: 'First scene zoom in', media: 'scene1.png', audio: 'audio1.wav', motion: 'zoom-in' },
        { id: 'scene-2', durationSeconds: 0.5, caption: 'Second scene zoom out', media: 'scene2.png', audio: 'audio2.wav', motion: 'zoom-out' }
      ]
    };

    const projectFile = path.join(directory, 'project.json');
    fs.writeFileSync(projectFile, JSON.stringify(project));

    render(projectFile, { burn: true });

    const finalMp4 = path.join(directory, 'render', 'final.mp4');
    assert.ok(fs.existsSync(finalMp4));
    assert.ok(fs.statSync(finalMp4).size > 1000);

    // Verify final MP4 decodes cleanly
    const probe = spawnSync(ffmpeg, ['-v', 'error', '-xerror', '-i', finalMp4, '-f', 'null', '-'], {
      encoding: 'utf8',
      windowsHide: true
    });
    assert.equal(probe.status, 0, probe.stderr);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
