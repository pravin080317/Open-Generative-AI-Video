#!/usr/bin/env node
// Local production runner. No npm dependencies or network calls.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');

const recipes = ['HISTORY_VLOG', 'FAMILY_COMEDY', 'CORPORATE_EXPLAINER', 'CINEMATIC_STORY'];
function validate(project) {
  if (!project.topic?.trim() || !recipes.includes(project.recipe)) throw Error('A topic and supported recipe are required.');
  if (!['ta', 'en'].includes(project.language)) throw Error('language must be ta or en.');
  if (!['9:16', '16:9'].includes(project.format)) throw Error('format must be 9:16 or 16:9.');
  if (!Array.isArray(project.scenes) || !project.scenes.length) throw Error('At least one scene is required.');
  if (project.scenes.length > 120) throw Error('Maximum 120 scenes per local project.');
  for (const scene of project.scenes) {
    if (!Number.isFinite(scene.durationSeconds) || scene.durationSeconds <= 0 || scene.durationSeconds > 120) throw Error('Scene durations must be between 0 and 120 seconds.');
    if (typeof scene.caption !== 'string' || scene.caption.length > 600) throw Error('Each scene needs a caption of at most 600 characters.');
  }
  return project;
}
function template(topic, recipe = 'HISTORY_VLOG', language = 'en') {
  const beats = ['Introduce the character and place', 'Reveal the surprising discovery', 'Build the comic misunderstanding', 'Show the consequence', 'Resolve the story', 'End with a memorable callback'];
  return {
    version: 1, topic, recipe, language, format: '9:16',
    characters: [{ id: 'HOST-001', identity: 'Recurring animated time-travel host', voice: '', references: [], continuity: 'Keep face, hairstyle, clothing and voice consistent.' }],
    locations: [{ id: 'CHOLA-MARKET', description: 'Chola-era marketplace; historical details require research.' }],
    scenes: beats.map((beat, i) => ({ id: `scene-${i + 1}`, durationSeconds: 8, characters: ['HOST-001'], location: 'CHOLA-MARKET', direction: beat, prompt: `${topic}. ${beat}. Consistent recurring host, cinematic vertical composition.`, dialogue: '', caption: beat, media: '', audio: '' }))
  };
}
function run(executable, args, cwd) {
  const result = spawnSync(executable, args, { cwd, encoding: 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
  if (result.error) throw Error(`Cannot run ${executable}: ${result.error.message}. Set FFMPEG_PATH to your FFmpeg executable.`);
  if (result.status !== 0) throw Error((result.stderr || result.stdout).slice(-5000));
  return result.stdout;
}
function timestamp(seconds) {
  return new Date(Math.round(seconds * 1000)).toISOString().slice(11, 23).replace('.', ',');
}
function subtitles(scenes) {
  let elapsed = 0;
  return scenes.map((scene, i) => {
    const start = elapsed;
    elapsed += scene.durationSeconds;
    return `${i + 1}\n${timestamp(start)} --> ${timestamp(elapsed)}\n${scene.caption.replace(/\r?\n\s*\r?\n/g, '\n')}\n`;
  }).join('\n');
}
function save(file, value) {
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(value, null, 2));
  fs.renameSync(`${file}.tmp`, file);
}
function ffmpegPath() {
  // process.cwd() also works when Next bundles this helper into its server output.
  const candidates = [path.resolve(process.cwd(), '.local-tools/imageio_ffmpeg/binaries'), path.resolve(__dirname, '../.local-tools/imageio_ffmpeg/binaries')];
  const binaryDirectory = candidates.find(directory => fs.existsSync(directory)) || candidates[0];
  const localBinary = process.platform === 'win32' && fs.existsSync(binaryDirectory)
    ? fs.readdirSync(binaryDirectory).find(name => /^ffmpeg.*\.exe$/i.test(name)) : null;
  return process.env.FFMPEG_PATH || (localBinary && path.join(binaryDirectory, localBinary)) || 'ffmpeg';
}
function sceneVideoFilter(media, scene, width, height) {
  const isImage = /\.(png|jpe?g|webp)$/i.test(media || '');
  if (isImage && scene.motion !== 'static') {
    const totalFrames = Math.max(24, Math.round((scene.durationSeconds || 8) * 24));
    const motion = scene.motion || 'zoom-in';
    const canvasW = Math.round(width * 1.15);
    const canvasH = Math.round(height * 1.15);
    if (motion === 'zoom-out') {
      const step = (0.15 / totalFrames).toFixed(5);
      return `scale=${canvasW}:${canvasH}:force_original_aspect_ratio=increase,crop=${canvasW}:${canvasH},zoompan=z='if(lte(zoom,1.0),1.15,max(1.001,zoom-${step}))':d=${totalFrames}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=${width}x${height}:fps=24,setsar=1`;
    }
    // Default cinematic camera motion: smooth zoom-in
    const step = (0.15 / totalFrames).toFixed(5);
    return `scale=${canvasW}:${canvasH}:force_original_aspect_ratio=increase,crop=${canvasW}:${canvasH},zoompan=z='min(zoom+${step},1.15)':d=${totalFrames}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=${width}x${height}:fps=24,setsar=1`;
  }
  return `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=24${scene.timingPolicy === 'freeze' ? `,tpad=stop_mode=clone:stop_duration=${scene.durationSeconds}` : ''}`;
}

function render(projectFile, { demo = false, burn = false } = {}) {
  const absolute = path.resolve(projectFile);
  const project = validate(JSON.parse(fs.readFileSync(absolute, 'utf8').replace(/^\uFEFF/, '')));
  const base = path.dirname(absolute);
  const output = path.join(base, demo ? 'preview' : 'render');
  fs.mkdirSync(output, { recursive: true });
  const lock = path.join(output, 'render.lock');
  let lockFd;
  try { lockFd = fs.openSync(lock, 'wx'); } catch { throw Error(`Another render may be running. If it crashed, remove ${lock} before retrying.`); }
  const ffmpeg = ffmpegPath();
  const stateFile = path.join(output, 'job.json');
  const state = { status: 'rendering', demo, topic: project.topic, startedAt: new Date().toISOString(), completedScenes: [] };
  try {
    run(ffmpeg, ['-version']);
    // Validate all inputs before doing expensive rendering.
    const sources = project.scenes.map(scene => {
      const media = scene.media && path.resolve(base, scene.media);
      const audio = scene.audio && path.resolve(base, scene.audio);
      if (!demo && (!media || !fs.statSync(media, { throwIfNoEntry: false })?.isFile())) throw Error(`Missing media for ${scene.id}. Generate it in the existing studio and set the scene's media path.`);
      if (audio && !fs.statSync(audio, { throwIfNoEntry: false })?.isFile()) throw Error(`Missing audio: ${audio}`);
      return { media, audio };
    });
    save(stateFile, state);
    const [width, height] = project.format === '9:16' ? [720, 1280] : [1280, 720];
    const colors = ['0x16324f', '0x255957', '0x5c415d', '0x694f36'];
    for (let i = 0; i < project.scenes.length; i++) {
      const scene = project.scenes[i];
      const { media, audio } = sources[i];
      const stamp = file => file ? [file, fs.statSync(file).size, fs.statSync(file).mtimeMs] : null;
      const fingerprint = createHash('sha256').update(JSON.stringify({ scene, media: !demo && stamp(media), audio: stamp(audio), width, height, demo, version: 1 })).digest('hex');
      const clip = `scene-${i + 1}-${fingerprint.slice(0, 16)}.mp4`;
      const target = path.join(output, clip);
      if (!fs.existsSync(target)) {
        const args = ['-hide_banner', '-loglevel', 'error', '-y'];
        if (demo) args.push('-f', 'lavfi', '-i', `color=c=${colors[i % colors.length]}:s=${width}x${height}:r=24`);
        else if (/\.(png|jpe?g|webp)$/i.test(media)) args.push('-loop', '1', '-i', media);
        else if (!scene.timingPolicy || scene.timingPolicy === 'loop') args.push('-stream_loop', '-1', '-protocol_whitelist', 'file,pipe', '-i', media);
        else args.push('-protocol_whitelist', 'file,pipe', '-i', media);
        // Preserve generated clip audio unless a separate dialogue track is supplied.
        if (audio) args.push('-protocol_whitelist', 'file,pipe', '-i', audio);
        else if (scene.mute || demo || /\.(png|jpe?g|webp)$/i.test(media)) args.push('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo');
        else {
          // Ensure even silent source clips produce the same stream layout.
          const inspected = spawnSync(ffmpeg, ['-hide_banner', '-i', media], { encoding: 'utf8', windowsHide: true });
          if (!/Audio:/.test(inspected.stderr || '')) args.push('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo');
        }
        const hasSecondInput = args.filter(x => x === '-i').length === 2;
        const videoFilter = demo ? `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=24` : sceneVideoFilter(media, scene, width, height);
        args.push('-map', '0:v:0', '-map', hasSecondInput ? '1:a:0' : '0:a:0', '-t', String(scene.durationSeconds), '-vf', videoFilter, '-af', 'apad', '-c:v', 'libx264', '-preset', 'fast', '-crf', '21', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-ar', '48000', '-ac', '2', `${target}.partial.mp4`);
        console.log(`Rendering scene ${i + 1}/${project.scenes.length}`);
        run(ffmpeg, args, output);
        fs.renameSync(`${target}.partial.mp4`, target);
      }
      state.completedScenes.push(clip);
      save(stateFile, state);
    }
    fs.writeFileSync(path.join(output, 'captions.srt'), subtitles(project.scenes), 'utf8');
    fs.writeFileSync(path.join(output, 'timeline.txt'), state.completedScenes.map(clip => `file '${clip}'`).join('\n'));
    const args = ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '1', '-i', 'timeline.txt'];
    if (burn) args.push('-vf', 'subtitles=captions.srt', '-c:v', 'libx264', '-pix_fmt', 'yuv420p');
    else args.push('-c:v', 'copy');
    args.push('-c:a', 'copy', '-movflags', '+faststart', 'final.partial.mp4');
    run(ffmpeg, args, output);
    // Decode the entire final output as a local quality gate.
    run(ffmpeg, ['-v', 'error', '-xerror', '-i', 'final.partial.mp4', '-f', 'null', '-'], output);
    fs.renameSync(path.join(output, 'final.partial.mp4'), path.join(output, 'final.mp4'));
    state.status = 'awaiting_review';
    state.finishedAt = new Date().toISOString();
    state.output = 'final.mp4';
    state.captionMode = burn ? 'burned' : 'sidecar';
    save(stateFile, state);
    console.log(`Ready for review: ${path.join(output, 'final.mp4')}`);
  } catch (error) {
    state.status = 'failed';
    state.error = error.message;
    save(stateFile, state);
    throw error;
  } finally { fs.closeSync(lockFd); fs.unlinkSync(lock); }
}
function main() {
  const [command, file, ...flags] = process.argv.slice(2);
  if (command === 'init' && file) {
    const target = path.resolve(file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, JSON.stringify(template(flags.join(' ') || 'A funny English-language time-travel vlog in Chola Nadu'), null, 2), { flag: 'wx' });
    console.log(`Created storyboard: ${target}. Edit dialogue, captions and media paths before rendering.`);
  } else if (command === 'render' && file) render(file, { demo: flags.includes('--demo'), burn: flags.includes('--burn-captions') });
  else throw Error('Usage: npm run production -- init productions/my-story/project.json [topic]\n       npm run production -- render productions/my-story/project.json [--demo] [--burn-captions]');
}
if (require.main === module) { try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; } }
module.exports = { validate, template, subtitles, render, ffmpegPath };
