const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const store = require('./store.cjs');
const { ffmpegPath } = require('../../scripts/production.cjs');
const MAX_BYTES = 128 * 1024 * 1024;
const imageExtensions = ['.png', '.jpg', '.jpeg', '.webp'];
const videoExtensions = ['.mp4', '.webm', '.mov'];
const audioExtensions = ['.mp3', '.wav', '.m4a'];
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const manifestFile = id => path.join(store.folder(id), 'imports.json');
function manifest(id) { return store.read(manifestFile(id), { version: 1, assets: {}, scenes: {} }); }
function inspect(file, kind) {
  const result = spawnSync(ffmpegPath(), ['-hide_banner', '-protocol_whitelist', 'file,pipe', '-i', file], { encoding: 'utf8', windowsHide: true, timeout: 15000 });
  if (result.error) throw Error('FFmpeg is required to validate imported media. Configure FFMPEG_PATH.');
  const description = result.stderr || '';
  const duration = description.match(/Duration: (\d+):(\d+):(\d+\.\d+)/);
  const durationSeconds = duration ? Number(duration[1]) * 3600 + Number(duration[2]) * 60 + Number(duration[3]) : null;
  const hasAudio = /Audio:/.test(description); const hasVideo = /Video:/.test(description);
  if (kind === 'audio' ? !hasAudio : !hasVideo) throw Error(`The uploaded file does not contain valid ${kind === 'audio' ? 'audio' : 'visual'} media.`);
  if (kind !== 'image' && (!durationSeconds || durationSeconds > 120)) throw Error('Import clips and narration between 0 and 120 seconds.');
  if (kind === 'image' && (!/Video: (png|mjpeg|webp)/.test(description) || durationSeconds)) throw Error('Upload a PNG, JPEG or WebP still image.');
  const decoded = spawnSync(ffmpegPath(), ['-v', 'error', '-xerror', '-protocol_whitelist', 'file,pipe', '-i', file, '-t', '0.2', '-f', 'null', '-'], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
  if (decoded.error || decoded.status !== 0) throw Error('The uploaded media could not be decoded. Export a standard MP4, image, MP3 or WAV and try again.');
  const dimensions = description.match(/Video:.*?\b(\d{2,5})x(\d{2,5})\b/);
  return { kind, durationSeconds, hasAudio, width: dimensions ? Number(dimensions[1]) : null, height: dimensions ? Number(dimensions[2]) : null };
}
function requireScene(id, sceneId) {
  const project = store.load(id);
  if (!project.scenes.some(scene => scene.id === sceneId)) throw Error('Scene not found.');
  return project;
}
async function upload(id, sceneId, slot, originalName, body, { inspectMedia = inspect } = {}) {
  requireScene(id, sceneId);
  if (!['media', 'audio'].includes(slot)) throw Error('Invalid asset slot.');
  const extension = path.extname(originalName || '').toLowerCase();
  const kind = slot === 'audio' ? 'audio' : imageExtensions.includes(extension) ? 'image' : 'video';
  if (!(slot === 'audio' ? audioExtensions : [...imageExtensions, ...videoExtensions]).includes(extension)) throw Error('Supported formats: MP4, WebM, MOV, PNG, JPEG, WebP, MP3, WAV and M4A.');
  const directory = path.join(store.folder(id), 'imports'); fs.mkdirSync(directory, { recursive: true });
  const assetId = randomUUID(); const filename = `${assetId}${extension}`;
  const target = path.join(directory, filename); const temporary = `${target}.partial`;
  const descriptor = fs.openSync(temporary, 'wx');
  const digest = createHash('sha256'); let bytes = 0;
  try {
    if (!body) throw Error('Select a media file.');
    for await (const chunk of body) {
      bytes += chunk.length;
      if (bytes > MAX_BYTES) throw Error('Maximum upload size is 128 MB per asset.');
      digest.update(chunk);
      let offset = 0;
      while (offset < chunk.length) offset += fs.writeSync(descriptor, chunk, offset, chunk.length - offset);
    }
    fs.closeSync(descriptor);
    if (!bytes) throw Error('The selected file is empty.');
    fs.renameSync(temporary, target);
    const probe = inspectMedia(target, kind);
    const data = manifest(id);
    data.assets[assetId] = { id: assetId, path: `imports/${filename}`, originalName: path.basename(originalName).slice(0, 150), size: bytes, sha256: digest.digest('hex'), importedAt: new Date().toISOString(), ...probe };
    const binding = data.scenes[sceneId] ||= { audioMode: kind === 'video' && probe.hasAudio ? 'embedded' : 'separate', timingPolicy: 'strict' };
    binding[slot === 'media' ? 'mediaAssetId' : 'audioAssetId'] = assetId;
    if (slot === 'audio') binding.audioMode = 'separate';
    delete binding.acceptedHash;
    store.write(manifestFile(id), data);
    return data.assets[assetId];
  } catch (error) {
    try { fs.closeSync(descriptor); } catch {}
    fs.rmSync(temporary, { force: true }); fs.rmSync(target, { force: true });
    throw error;
  }
}
function bind(id, sceneId, input) {
  requireScene(id, sceneId);
  const data = manifest(id); const binding = data.scenes[sceneId];
  if (!binding) throw Error('Import this scene’s media first.');
  if (!['embedded', 'separate', 'silent'].includes(input.audioMode)) throw Error('Choose clip audio, separate narration or intentionally silent.');
  if (!['strict', 'freeze', 'loop'].includes(input.timingPolicy)) throw Error('Choose a valid duration policy.');
  Object.assign(binding, { audioMode: input.audioMode, timingPolicy: input.timingPolicy, sourceNote: String(input.sourceNote || '').slice(0, 300) });
  delete binding.acceptedHash; store.write(manifestFile(id), data);
}
function sceneHash(project, scene, binding, data) {
  return hash({ scene, format: project.format, language: project.language, characters: project.characters,
    media: data.assets[binding.mediaAssetId], audio: binding.audioMode === 'separate' ? data.assets[binding.audioAssetId] : null,
    audioMode: binding.audioMode, timingPolicy: binding.timingPolicy });
}
function resolveScene(project, scene, binding, data) {
  const media = data.assets[binding.mediaAssetId]; const audio = data.assets[binding.audioAssetId];
  if (!media) throw Error('Import a video or still image.');
  if (binding.audioMode === 'embedded' && !media.hasAudio) throw Error('This clip has no audio. Import narration or choose intentionally silent.');
  if (binding.audioMode === 'separate' && !audio) throw Error('Import narration, use clip audio, or choose intentionally silent.');
  const durationSeconds = binding.audioMode === 'embedded' ? media.durationSeconds
    : Math.max(scene.durationSeconds, media.durationSeconds || 0, binding.audioMode === 'separate' ? audio.durationSeconds + 0.1 : 0);
  if (durationSeconds > 120) throw Error('The assembled scene would exceed 120 seconds.');
  if (media.kind === 'video' && media.durationSeconds + 0.08 < durationSeconds && binding.timingPolicy === 'strict') throw Error(`Clip is ${media.durationSeconds.toFixed(1)}s; the scene needs ${durationSeconds.toFixed(1)}s. Choose hold last frame or allow looping, or replace the clip.`);
  return { ...scene, media: media.path, audio: binding.audioMode === 'separate' ? audio.path : '',
    mute: binding.audioMode === 'silent', durationSeconds, timingPolicy: binding.timingPolicy, inputHash: sceneHash(project, scene, binding, data) };
}
function status(id) {
  const project = store.load(id); const data = manifest(id);
  const generated = store.read(path.join(store.folder(id), 'resolved.json'), null);
  const prepared = store.read(path.join(store.folder(id), 'prepared.json'), { scenes: [] });
  const scenes = project.scenes.map(scene => {
    const binding = data.scenes[scene.id];
    if (!binding) {
      const existing = generated?.scenes.find(item => item.id === scene.id);
      return { id: scene.id, ready: Boolean(existing?.media && existing?.audio), source: 'generated', resolved: existing?.media ? existing : null };
    }
    try {
      const resolved = resolveScene(project, scene, binding, data);
      const review = prepared.scenes.find(item => item.id === scene.id && item.inputHash === resolved.inputHash)?.review;
      return { id: scene.id, ready: true, source: 'imported', binding, media: data.assets[binding.mediaAssetId], audio: data.assets[binding.audioAssetId], resolved: { ...resolved, review }, accepted: binding.acceptedHash === resolved.inputHash };
    } catch (error) { return { id: scene.id, ready: false, source: 'imported', binding, media: data.assets[binding.mediaAssetId], audio: data.assets[binding.audioAssetId], error: error.message }; }
  });
  const fingerprint = hash({ project, scenes: scenes.map(scene => scene.resolved || { id: scene.id, error: scene.error }) });
  const cut = store.read(path.join(store.folder(id), 'cut.json'), null);
  return { scenes, fingerprint, finalCurrent: cut?.fingerprint === fingerprint && fs.existsSync(path.join(store.folder(id), 'render', 'final.mp4')) };
}
function accept(id, sceneId) {
  const scene = status(id).scenes.find(item => item.id === sceneId);
  if (!scene?.ready || !scene.resolved.review) throw Error('Assemble and review this scene before accepting it.');
  const data = manifest(id); data.scenes[sceneId].acceptedHash = scene.resolved.inputHash;
  store.write(manifestFile(id), data);
}
function productionPack(id) {
  const project = store.load(id);
  return [`# Production pack: ${project.topic}`, `Language: ${project.language} | Format: ${project.format} | Recipe: ${project.recipe}`,
    '## Character bible', ...project.characters.map(character => `${character.identity}\nContinuity: ${character.continuity}\nReferences: ${character.references.join(', ') || 'Create one reusable reference sheet first.'}`),
    '## Production instructions', 'Create original fictional scenes. Reuse the approved character identity, costume and voice. Use a scene-specific composition, not the same portrait as the opening frame of every clip. Generate without burned-in captions; the local studio adds them. Export one clip per scene. If the clip contains dialogue, choose clip audio on import; otherwise export narration separately. Review factual claims where relevant.',
    ...project.scenes.map((scene, i) => `## Scene ${i + 1} — ${scene.durationSeconds}s\nDirection: ${scene.direction}\nVisual prompt: ${scene.prompt}\nNarration/dialogue: ${scene.dialogue || '[Write original English dialogue]'}\nCaption: ${scene.caption}\nSuggested files: ${scene.id}.mp4 and optional ${scene.id}.mp3\nReview: face, clothing, location, voice, pacing and continuity.`),
    '## Final review', 'Check the hook and payoff, character continuity, intelligible dialogue, readable captions, audio transitions and originality. Import assets back into the local studio, assemble each scene, then render a draft MP4. No publishing is automatic.'
  ].join('\n\n');
}
module.exports = { MAX_BYTES, manifest, inspect, upload, bind, status, accept, productionPack, hash };
