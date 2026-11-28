const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const store = require('./store.cjs');
const { Muapi } = require('./muapi.cjs');
const assets = require('./assets.cjs');
const gemini = require('./gemini-cli.cjs');
const { render, ffmpegPath } = require('../../scripts/production.cjs');
function mediaDuration(file) {
  const result = spawnSync(ffmpegPath(), ['-hide_banner', '-i', file], { encoding: 'utf8', windowsHide: true });
  const match = result.stderr?.match(/Duration: (\d+):(\d+):(\d+\.\d+)/);
  if (!match) throw Error('Unable to read generated speech duration. Check FFmpeg and the downloaded audio.');
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
}
function makeSceneReview(directory, project, scene) {
  const reviewDirectory = path.join(directory, 'scene-reviews', scene.id);
  const manifest = path.join(reviewDirectory, 'project.json');
  store.write(manifest, { ...project, scenes: [{ ...scene, media: path.join(directory, scene.media), audio: scene.audio ? path.join(directory, scene.audio) : '' }] });
  render(manifest, { burn: true });
  const relative = `assets/${scene.id}-review.mp4`;
  fs.mkdirSync(path.join(directory, 'assets'), { recursive: true });
  fs.copyFileSync(path.join(reviewDirectory, 'render', 'final.mp4'), path.join(directory, relative));
  return relative;
}

async function execute({ id, action, key, firstOnly = true, requestLimit = 3, model, taskKey, requestId, sceneId, planner = 'muapi', voice }, injected = {}) {
  const directory = store.folder(id);
  const statusFile = path.join(directory, 'worker.json');
  const state = { ...store.job(id), status: 'running', action, updatedAt: new Date().toISOString(), message: 'Starting', newRequests: 0 };
  const status = message => { state.message = message; state.updatedAt = new Date().toISOString(); store.write(statusFile, state); };
  const projectFile = path.join(directory, 'project.json');
  const ledgerFile = path.join(directory, 'generation.json');
  const ledger = store.read(ledgerFile, { tasks: {} });
  const persist = () => store.write(ledgerFile, ledger);
  try {
    const project = store.load(id);
    if (action === 'assemble') {
      const current = assets.status(id);
      const selected = current.scenes.filter(scene => scene.source === 'imported' && (!sceneId || scene.id === sceneId));
      if (!selected.length) throw Error('Import a scene’s media before assembling it.');
      const preparedFile = path.join(directory, 'prepared.json');
      const prepared = store.read(preparedFile, { scenes: [] });
      for (const item of selected) {
        if (!item.ready) throw Error(`${item.id}: ${item.error}`);
        status(`Assembling ${item.id} from imported media`);
        const scene = item.resolved;
        scene.review = await (injected.review || makeSceneReview)(directory, project, scene);
        prepared.scenes = prepared.scenes.filter(existing => existing.id !== scene.id).concat(scene);
        store.write(preparedFile, prepared);
      }
    } else if (action === 'preview' || action === 'render') {
      status(action === 'preview' ? 'Rendering colour-card preview' : 'Rendering and checking final MP4');
      if (action === 'render') {
        const current = assets.status(id);
        if (current.scenes.some(scene => !scene.ready)) throw Error('Supply playable media and an audio choice for every scene before rendering.');
        const resolved = { ...project, scenes: current.scenes.map(scene => scene.resolved) };
        store.write(path.join(directory, 'render-project.json'), resolved);
      }
      render(action === 'render' ? path.join(directory, 'render-project.json') : projectFile, { demo: action === 'preview', burn: true });
      if (action === 'render') store.write(path.join(directory, 'cut.json'), { fingerprint: assets.status(id).fingerprint, renderedAt: new Date().toISOString() });
      else store.write(path.join(directory, 'preview.json'), { fingerprint: assets.hash(project) });
    } else if (action === 'narrate') {
      const tts = require('./local-tts.cjs');
      const selected = sceneId ? project.scenes.filter(s => s.id === sceneId) : project.scenes;
      const selectedVoice = voice || project.characters[0]?.voice || 'en-US-ChristopherNeural';
      const assetsDir = path.join(directory, 'assets');
      fs.mkdirSync(assetsDir, { recursive: true });

      const resolvedFile = path.join(directory, 'resolved.json');
      const resolved = store.read(resolvedFile, { ...project, scenes: project.scenes.map(s => ({ ...s })) });

      for (const scene of selected) {
        if (!scene.dialogue || !scene.dialogue.trim()) continue;
        status(`Synthesizing voiceover for ${scene.id} (${selectedVoice})`);
        const target = path.join(assetsDir, `${scene.id}.mp3`);
        await (injected.tts || tts.synthesize)(scene.dialogue, target, { voice: selectedVoice });
        const relative = `assets/${scene.id}.mp3`;
        const speechDuration = (injected.duration || mediaDuration)(target);

        let resolvedScene = resolved.scenes.find(s => s.id === scene.id);
        if (!resolvedScene) {
          resolvedScene = { ...scene };
          resolved.scenes.push(resolvedScene);
        }
        resolvedScene.audio = relative;
        resolvedScene.caption = scene.dialogue;
        resolvedScene.durationSeconds = Math.max(scene.durationSeconds, Math.ceil(speechDuration + 0.2));
        store.write(resolvedFile, resolved);
      }
      status('Free local voiceover synthesized for selected scenes');
    } else {
      const isGeminiApi = planner === 'gemini' || planner === 'gemini-api' || (!planner && process.env.GEMINI_API_KEY);
      const provider = injected.provider || (
        action === 'plan' && planner === 'gemini-cli' ? gemini :
        action === 'plan' && isGeminiApi ? require('./gemini-api.cjs') :
        new Muapi(key)
      );
      if (action === 'plan') {
        if (Object.keys(ledger.tasks).length) throw Error('Create a new project before replacing a storyboard that already has generated assets.');
        if (project.language !== 'en') throw Error('AI storyboard generation currently targets English.');
        status('Writing the English script and storyboard with Gemini AI');
        const planned = isGeminiApi
          ? await (injected.gemini || require('./gemini-api.cjs')).plan(project)
          : planner === 'gemini-cli'
            ? await provider.plan(project)
            : await provider.plan(project, model || process.env.MUAPI_SCRIPT_MODEL || 'qwen-3-8-27b-obliterated');
        if (!Array.isArray(planned.scenes) || planned.scenes.length !== project.scenes.length) throw Error('The generated storyboard changed the number of scenes. Your saved plan was kept.');
        const validated = store.safeProject({ ...planned, topic: project.topic, recipe: project.recipe, language: project.language, format: project.format, characters: project.characters, scenes: planned.scenes.map((scene, index) => ({ ...scene, id: project.scenes[index].id })) });
        validated.revision = (project.revision || 1) + 1;
        if (validated.scenes.length !== project.scenes.length) throw Error('The generated storyboard changed the number of scenes. Please try another script model.');
        if (validated.scenes.some(scene => !scene.dialogue.trim())) throw Error('The generated storyboard is missing narration. The previous version was kept.');
        store.write(projectFile, validated);
      } else if (action === 'reconcile') {
        if (!/^[-\w]{1,100}$/.test(requestId || '')) throw Error('Enter a valid provider request ID.');
        const task = ledger.tasks[taskKey];
        if (!task || task.status !== 'submitting' || task.requestId) throw Error('Only an uncertain submission can be reconciled.');
        task.requestId = requestId; task.status = 'pending'; persist();
        status('Request ID attached. Resume generation to poll the existing task.');
      } else if (action === 'generate') {
        if (project.language !== 'en') throw Error('The initial speech adapter supports English. Other language adapters can be added later.');
        if (!injected.duration) {
          const available = spawnSync(ffmpegPath(), ['-version'], { encoding: 'utf8', windowsHide: true });
          if (available.error || available.status !== 0) throw Error('Install or configure FFmpeg before starting paid generation.');
        }
        const selected = firstOnly ? project.scenes.slice(0, 1) : project.scenes;
        for (const scene of selected) {
          if (!scene.dialogue.trim()) throw Error('Write or generate narration before generating media.');
          if (!Number.isInteger(scene.durationSeconds) || scene.durationSeconds < 4 || scene.durationSeconds > 12) throw Error('Generation requires integer scene durations from 4 to 12 seconds.');
          if (scene.dialogue.split(/\s+/).length > scene.durationSeconds * 2.5) throw Error(`Shorten narration for ${scene.id}: target at most 2.5 words per planned second.`);
        }
        if (!Number.isInteger(requestLimit) || requestLimit < 1 || requestLimit > 40) throw Error('Request limit must be between 1 and 40.');
        const assets = path.join(directory, 'assets');
        fs.mkdirSync(assets, { recursive: true });
        const task = async (name, endpoint, payload, file) => {
          let record = ledger.tasks[name];
          if (!record) {
            if (state.newRequests >= requestLimit) throw Error('This run reached its new-request limit. Review the results and resume when ready.');
            record = ledger.tasks[name] = {}; state.newRequests++; status(`Generating ${name}`);
          }
          const completed = await provider.task(endpoint, payload, record, persist);
          const target = path.join(assets, file);
          if (!fs.existsSync(target)) { status(`Downloading ${name}`); await provider.download(completed.url, target); }
          return { url: completed.url, relative: `assets/${file}` };
        };
        const character = project.characters[0];
        let reference = character.references[0];
        if (!reference) {
          const image = await task('character-reference', 'flux-schnell-image', {
            prompt: `${character.identity}. ${character.continuity}. Full character reference portrait, clear face, consistent costume, clean composition, no lettering.`, width: 768, height: 1024, num_images: 1
          }, 'character.png');
          reference = image.url;
          // Store separately; generated URLs must not change the original storyboard.
        }
        for (const scene of selected) {
          status(`Producing ${scene.id}`);
          const narration = await task(`${scene.id}-speech`, 'elevenlabs-tts-turbo-2-5', {
            prompt: scene.dialogue, voice_id: character.voice || '21m00Tcm4TlvDq8ikWAM', language_code: 'en', speed: 1
          }, `${scene.id}.mp3`);
          const video = await task(`${scene.id}-video`, 'seedance-v1.5-pro-i2v', {
            image_url: reference,
            prompt: `${character.identity}. ${character.continuity}. ${scene.prompt}. ${scene.direction}. Keep the reference character's identity and costume. No subtitles or text. Visual action only; voiceover is added separately.`,
            duration: scene.durationSeconds, aspect_ratio: project.format, resolution: '480p', generate_audio: false
          }, `${scene.id}.mp4`);
          // Store resolved inputs in a render manifest, leaving the plan immutable for retries.
          const resolvedFile = path.join(directory, 'resolved.json');
          const resolved = store.read(resolvedFile, { ...project, scenes: project.scenes.map(scene => ({ ...scene })) });
          const resolvedScene = resolved.scenes.find(item => item.id === scene.id);
          const speechDuration = (injected.duration || mediaDuration)(path.join(directory, narration.relative));
          if (speechDuration > 119) throw Error('Generated speech exceeds the maximum local scene duration.');
          Object.assign(resolvedScene, { media: video.relative, audio: narration.relative, caption: scene.dialogue, durationSeconds: Math.max(scene.durationSeconds, speechDuration + 0.2) });
          status(`Assembling ${scene.id} with narration and captions`);
          resolvedScene.review = await (injected.review || makeSceneReview)(directory, project, resolvedScene);
          store.write(resolvedFile, resolved);
        }
      } else throw Error('Unknown production action.');
    }
    state.status = 'completed'; status(action === 'generate' || action === 'assemble' ? 'Selected scenes are ready for review' : action === 'narrate' ? 'Free neural voiceover is ready' : action === 'render' ? 'Final video is ready for review' : action === 'preview' ? 'Colour-card preview is ready' : action === 'reconcile' ? 'Request ID attached. Resume generation to poll the saved task.' : 'Storyboard saved');
  } catch (error) {
    state.status = 'failed'; status(error.message.replaceAll(key || '\0', '[redacted]'));
    if (injected.rethrow) throw error;
  }
  return state;
}
if (require.main === module) {
  let input = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', chunk => { input += chunk; });
  process.stdin.on('end', async () => {
    let request;
    try {
      request = JSON.parse(input);
      await execute(request);
    } finally {
      if (request?.id) fs.rmSync(path.join(store.folder(request.id), 'worker.lock'), { force: true });
    }
  });
}
module.exports = { execute };
