const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const store = require('../lib/production/store.cjs');
const assets = require('../lib/production/assets.cjs');
const { execute } = require('../lib/production/worker.cjs');
function fixture() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'production-import-'));
  const previous = process.env.PRODUCTION_DIR; process.env.PRODUCTION_DIR = directory;
  return { directory, cleanup() {
    if (previous === undefined) delete process.env.PRODUCTION_DIR; else process.env.PRODUCTION_DIR = previous;
    assert.ok(path.resolve(directory).startsWith(path.resolve(os.tmpdir()) + path.sep));
    fs.rmSync(directory, { recursive: true, force: true });
  } };
}
async function* bytes(value = 'data') { yield Buffer.from(value); }
const fakeProbe = (file, kind) => ({ kind, durationSeconds: kind === 'image' ? null : 1, hasAudio: kind === 'audio', width: 128, height: 128 });
test('imports are registered separately, preserve stable scene IDs, and reject stale storyboard edits', async () => {
  const f = fixture();
  try {
    const id = store.create({ topic: 'Original English production' });
    const initial = store.load(id);
    await assets.upload(id, 'scene-1', 'media', '../../portrait.png', bytes(), { inspectMedia: fakeProbe });
    const binding = assets.manifest(id).scenes['scene-1'];
    assert.match(assets.manifest(id).assets[binding.mediaAssetId].path, /^imports\/[a-f0-9-]+\.png$/);
    const reordered = { ...initial, scenes: [...initial.scenes].reverse() };
    store.update(id, reordered);
    assert.equal(store.load(id).scenes[0].id, 'scene-6');
    assert.equal(assets.manifest(id).scenes['scene-1'].mediaAssetId, binding.mediaAssetId);
    assert.throws(() => store.update(id, initial), /another tab/);
    await assert.rejects(assets.upload(id, 'scene-1', 'media', 'page.html', bytes()), /Supported formats/);
    await assert.rejects(assets.upload(id, 'scene-999', 'media', 'clip.mp4', bytes()), /Scene not found/);
    await assert.rejects(assets.upload(id, 'scene-1', 'media', 'empty.png', bytes('')), /empty/);
    assert.match(assets.productionPack(id), /Character bible/);
  } finally { f.cleanup(); }
});
test('short footage requires an explicit hold/loop choice; clip audio is independently supported', async () => {
  const f = fixture();
  try {
    const id = store.create({ topic: 'Explicit timing test' });
    await assets.upload(id, 'scene-1', 'media', 'clip.mp4', bytes(), { inspectMedia: (file, kind) => ({ ...fakeProbe(file, kind), hasAudio: true }) });
    let scene = assets.status(id).scenes[0];
    assert.equal(scene.binding.audioMode, 'embedded'); assert.equal(scene.ready, true); assert.equal(scene.resolved.durationSeconds, 1);
    assets.bind(id, 'scene-1', { audioMode: 'silent', timingPolicy: 'strict' });
    scene = assets.status(id).scenes[0]; assert.equal(scene.ready, false); assert.match(scene.error, /hold last frame/);
    assets.bind(id, 'scene-1', { audioMode: 'silent', timingPolicy: 'freeze' });
    scene = assets.status(id).scenes[0]; assert.equal(scene.ready, true); assert.equal(scene.resolved.mute, true);
  } finally { f.cleanup(); }
});
test('no-key imported-media workflow renders reviews/final and invalidates only changed scenes', { skip: !process.env.FFMPEG_PATH }, async () => {
  const f = fixture();
  const generate = args => {
    const result = spawnSync(process.env.FFMPEG_PATH, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { cwd: f.directory, encoding: 'utf8', windowsHide: true });
    assert.equal(result.status, 0, result.stderr);
  };
  try {
    generate(['-f', 'lavfi', '-i', 'color=c=green:s=128x128:r=24', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', '-t', '1', '-c:v', 'libx264', '-c:a', 'aac', 'spoken.mp4']);
    generate(['-f', 'lavfi', '-i', 'color=c=red:s=128x128', '-frames:v', '1', 'still.png']);
    generate(['-f', 'lavfi', '-i', 'sine=frequency=300:duration=1', 'narration.wav']);
    const id = store.create({ topic: 'Subscription-assisted English pilot' });
    const project = store.load(id);
    project.scenes = project.scenes.slice(0, 2).map(scene => ({ ...scene, durationSeconds: 1, dialogue: 'Hello from our story.', caption: 'Hello from our story.' }));
    store.update(id, project);
    const source = filename => fs.createReadStream(path.join(f.directory, filename));
    await assets.upload(id, 'scene-1', 'media', 'spoken.mp4', source('spoken.mp4'));
    await assets.upload(id, 'scene-2', 'media', 'still.png', source('still.png'));
    await assets.upload(id, 'scene-2', 'audio', 'narration.wav', source('narration.wav'));
    assert.ok(assets.status(id).scenes.every(scene => scene.ready));
    await execute({ id, action: 'assemble' }, { rethrow: true });
    let current = assets.status(id);
    assert.ok(current.scenes.every(scene => scene.resolved.review));
    assets.accept(id, 'scene-1'); assets.accept(id, 'scene-2');
    await execute({ id, action: 'render' }, { rethrow: true });
    assert.equal(assets.status(id).finalCurrent, true);
    const unchangedReview = path.join(store.folder(id), current.scenes[1].resolved.review);
    const timestamp = fs.statSync(unchangedReview).mtimeMs;
    await assets.upload(id, 'scene-1', 'media', 'replacement.mp4', source('spoken.mp4'));
    current = assets.status(id);
    assert.equal(current.finalCurrent, false);
    assert.equal(Boolean(current.scenes[0].resolved.review), false);
    assert.ok(current.scenes[1].resolved.review); assert.equal(current.scenes[1].accepted, true);
    await execute({ id, action: 'assemble', sceneId: 'scene-1' }, { rethrow: true });
    await execute({ id, action: 'render' }, { rethrow: true });
    assert.equal(assets.status(id).finalCurrent, true); assert.equal(fs.statSync(unchangedReview).mtimeMs, timestamp);
    const edited = store.load(id); edited.scenes[0].caption = 'A revised caption.'; store.update(id, edited);
    assert.equal(assets.status(id).finalCurrent, false);
    assert.ok(assets.status(id).scenes[1].resolved.review);
    assert.ok(fs.statSync(path.join(store.folder(id), 'render', 'final.mp4')).size > 1000);
  } finally { f.cleanup(); }
});
