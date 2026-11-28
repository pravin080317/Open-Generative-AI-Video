const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { Muapi } = require('../lib/production/muapi.cjs');
const store = require('../lib/production/store.cjs');
const { execute } = require('../lib/production/worker.cjs');
const { spawnSync } = require('node:child_process');
const json = value => new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } });

test('persists before submit and resumes the saved request without another paid POST', async () => {
  let submissions = 0; let calls = 0; const record = {}; const snapshots = [];
  const provider = new Muapi('secret', { sleep: async () => {}, attempts: 1, fetchImpl: async (url, options) => {
    if (options.method === 'POST') { submissions++; assert.equal(snapshots[0].status, 'submitting'); return json({ request_id: 'saved-id' }); }
    calls++; return json(calls === 1 ? { status: 'processing' } : { status: 'completed', outputs: ['https://cdn.muapi.ai/clip.mp4'], cost: { amount_credits: 5 } });
  } });
  const persist = () => snapshots.push(structuredClone(record));
  await assert.rejects(provider.task('video', { prompt: 'test' }, record, persist), /pending/);
  assert.equal(record.requestId, 'saved-id');
  await provider.task('video', { prompt: 'test' }, record, persist);
  assert.equal(submissions, 1); assert.equal(record.status, 'completed'); assert.deepEqual(record.cost, { amount_credits: 5 });
  await assert.rejects(provider.task('video', { prompt: 'changed' }, record, persist), /different inputs/);
});
test('ambiguous submissions are never automatically resubmitted', async () => {
  let calls = 0; const record = {};
  const provider = new Muapi('secret', { fetchImpl: async () => { calls++; throw Error('Connection lost'); } });
  await assert.rejects(provider.task('video', {}, record, () => {}), /Connection lost/);
  await assert.rejects(provider.task('video', {}, record, () => {}), /Submission outcome unknown/);
  assert.equal(calls, 1);
});
test('terminal provider failure remains terminal when resumed', async () => {
  const record = { requestId: 'existing' }; let polls = 0;
  const provider = new Muapi('secret', { fetchImpl: async () => { polls++; return json({ status: 'failed' }); } });
  await assert.rejects(provider.task('video', {}, record, () => {}), /failed/);
  await assert.rejects(provider.task('video', {}, record, () => {}), /failed/);
  assert.equal(polls, 1);
});
test('download refuses arbitrary hosts before fetching', async () => {
  let fetched = false;
  const provider = new Muapi('secret', { fetchImpl: async () => { fetched = true; } });
  await assert.rejects(provider.download('http://127.0.0.1/private', 'unused'), /outside/);
  assert.equal(fetched, false);
});
test('planning validates JSON and handles markdown fences', async () => {
  const provider = new Muapi('secret', { fetchImpl: async () => json({ choices: [{ message: { content: '```json\n{"topic":"Original"}\n```' } }] }) });
  assert.equal((await provider.plan({}, 'model')).topic, 'Original');
});
test('local workflow enforces request caps, resumes, preserves plan and extends audio timing', async () => {
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'production-pipeline-'));
  const previousRoot = process.env.PRODUCTION_DIR;
  process.env.PRODUCTION_DIR = temporaryRoot;
  try {
    const id = store.create({ topic: 'Original English story' });
    const project = store.load(id);
    assert.equal(project.language, 'en');
    project.scenes = project.scenes.slice(0, 2).map(scene => ({ ...scene, dialogue: 'An original story begins here.', caption: 'An original story begins here.' }));
    store.update(id, project);
    const initial = store.load(id);
    let paid = 0;
    const provider = {
      task: async (endpoint, payload, record, persist) => {
        if (!record.status) { paid++; Object.assign(record, { status: 'completed', url: `https://cdn.muapi.ai/${paid}`, requestId: `task-${paid}` }); persist(); }
        return record;
      },
      download: async (url, target) => fs.writeFileSync(target, 'mock media')
    };
    const request = { id, action: 'generate', key: 'never-persist-this-secret', firstOnly: false, requestLimit: 3 };
    const options = { provider, duration: () => 9, review: () => '' };
    const first = await execute(request, options);
    assert.equal(first.status, 'failed'); assert.match(first.message, /limit/); assert.equal(paid, 3);
    assert.equal(store.read(path.join(store.folder(id), 'resolved.json')).scenes[0].durationSeconds, 9.2);
    const resumed = await execute(request, options);
    assert.equal(resumed.status, 'completed'); assert.equal(paid, 5);
    assert.deepEqual(store.load(id), initial);
    assert.throws(() => store.update(id, project), /Generation has started/);
    const files = ['worker.json', 'generation.json', 'project.json', 'resolved.json'];
    for (const file of files) assert.doesNotMatch(fs.readFileSync(path.join(store.folder(id), file), 'utf8'), /never-persist-this-secret/);
    assert.throws(() => store.folder('../../outside'), /Invalid project ID/);
  } finally {
    if (previousRoot === undefined) delete process.env.PRODUCTION_DIR; else process.env.PRODUCTION_DIR = previousRoot;
    const resolvedTemporaryRoot = path.resolve(temporaryRoot);
    assert.ok(resolvedTemporaryRoot.startsWith(path.resolve(os.tmpdir()) + path.sep));
    fs.rmSync(resolvedTemporaryRoot, { recursive: true, force: true });
  }
});
test('real scene review includes narration/captions and final rendering uses resolved media', { skip: !process.env.FFMPEG_PATH }, async () => {
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'production-render-'));
  const previousRoot = process.env.PRODUCTION_DIR;
  process.env.PRODUCTION_DIR = temporaryRoot;
  const generate = args => {
    const result = spawnSync(process.env.FFMPEG_PATH, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { cwd: temporaryRoot, encoding: 'utf8', windowsHide: true });
    assert.equal(result.status, 0, result.stderr);
  };
  try {
    generate(['-f', 'lavfi', '-i', 'color=c=blue:s=128x128:r=24', '-t', '1', '-an', '-c:v', 'libx264', 'source.mp4']);
    generate(['-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', 'source.mp3']);
    const id = store.create({ topic: 'English production render test' });
    const project = store.load(id);
    project.characters[0].references = ['https://cdn.muapi.ai/reference.png'];
    project.scenes = [{ ...project.scenes[0], durationSeconds: 4, dialogue: 'An original English story.', caption: 'An original English story.' }];
    store.update(id, project);
    const provider = {
      task: async (endpoint, payload, record, persist) => { Object.assign(record, { status: 'completed', url: endpoint.includes('tts') ? 'speech' : 'video' }); persist(); return record; },
      download: async (url, target) => fs.copyFileSync(path.join(temporaryRoot, url === 'speech' ? 'source.mp3' : 'source.mp4'), target)
    };
    const generated = await execute({ id, action: 'generate', firstOnly: true, requestLimit: 2 }, { provider, rethrow: true });
    assert.equal(generated.status, 'completed');
    const resolved = store.read(path.join(store.folder(id), 'resolved.json'));
    assert.ok(fs.existsSync(path.join(store.folder(id), resolved.scenes[0].review)));
    const rendered = await execute({ id, action: 'render' }, { rethrow: true });
    assert.equal(rendered.status, 'completed');
    assert.ok(fs.statSync(path.join(store.folder(id), 'render', 'final.mp4')).size > 1000);
    assert.match(fs.readFileSync(path.join(store.folder(id), 'render', 'captions.srt'), 'utf8'), /original English story/);
  } finally {
    if (previousRoot === undefined) delete process.env.PRODUCTION_DIR; else process.env.PRODUCTION_DIR = previousRoot;
    const resolvedTemporaryRoot = path.resolve(temporaryRoot);
    assert.ok(resolvedTemporaryRoot.startsWith(path.resolve(os.tmpdir()) + path.sep));
    fs.rmSync(resolvedTemporaryRoot, { recursive: true, force: true });
  }
});
