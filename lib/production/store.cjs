const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { validate, template } = require('../../scripts/production.cjs');
const root = () => path.resolve(process.env.PRODUCTION_DIR || path.join(process.cwd(), 'productions', 'studio'));
function folder(id) {
  if (!/^[a-f0-9-]{36}$/.test(id)) throw Error('Invalid project ID.');
  return path.join(root(), id);
}
function read(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); }
  catch (error) { if (error.code === 'ENOENT' && fallback !== undefined) return fallback; throw error; }
}
function write(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${randomUUID()}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(value, null, 2));
  fs.renameSync(temp, file);
}
function load(id) { return read(path.join(folder(id), 'project.json')); }
function job(id) { return read(path.join(folder(id), 'worker.json'), { status: 'idle' }); }
function safeProject(input) {
  const project = {
    version: 1, revision: Number.isInteger(input.revision) ? input.revision : 1, topic: String(input.topic || '').trim().slice(0, 500), recipe: input.recipe,
    language: input.language || 'en', format: input.format || '9:16',
    characters: (input.characters || []).slice(0, 4).map((character, i) => ({
      id: `HOST-${i + 1}`, identity: String(character.identity || '').slice(0, 1500),
      continuity: String(character.continuity || '').slice(0, 1500),
      voice: String(character.voice || '21m00Tcm4TlvDq8ikWAM').slice(0, 100),
      references: (character.references || []).filter(url => typeof url === 'string' && /^https:\/\//.test(url)).slice(0, 4)
    })),
    locations: (input.locations || []).slice(0, 10).map((location, i) => ({ id: `LOCATION-${i + 1}`, description: String(location.description || '').slice(0, 1500) })),
    scenes: (input.scenes || []).map((scene, i) => ({
      id: scene.id || `scene-${i + 1}`, durationSeconds: Number(scene.durationSeconds),
      direction: String(scene.direction || '').slice(0, 1500), prompt: String(scene.prompt || '').slice(0, 4000),
      dialogue: String(scene.dialogue || '').slice(0, 2000),
      // Fall back to dialogue when the AI planner omits a separate caption field.
      caption: String(typeof scene.caption === 'string' ? scene.caption : (scene.dialogue || '')).slice(0, 600),
      characters: ['HOST-1'], location: 'LOCATION-1', media: '', audio: '',
      motion: ['zoom-in', 'zoom-out', 'static'].includes(scene.motion) ? scene.motion : 'zoom-in'
    }))
  };
  validate(project);
  if (project.scenes.some(scene => !/^scene-\d{1,4}$/.test(scene.id)) || new Set(project.scenes.map(scene => scene.id)).size !== project.scenes.length) throw Error('Scene IDs must be unique stable scene numbers.');
  if (!project.characters.length || !project.characters[0].identity) throw Error('Describe at least one character.');
  if (project.scenes.some(scene => !scene.prompt.trim())) throw Error('Every scene needs a visual prompt.');
  return project;
}
function create(input) {
  const project = template(input.topic || 'A time traveller discovers the world’s first office meeting', input.recipe || 'HISTORY_VLOG');
  if (input.format) project.format = input.format;
  project.characters[0].voice = '21m00Tcm4TlvDq8ikWAM';
  const id = randomUUID();
  write(path.join(folder(id), 'project.json'), safeProject(project));
  return id;
}
function update(id, input) {
  if (job(id).status === 'running') throw Error('Wait for the current operation to finish before editing.');
  const ledger = read(path.join(folder(id), 'generation.json'), { tasks: {} });
  if (Object.keys(ledger.tasks).length) throw Error('Generation has started. Create a new project to change the storyboard without mixing old and new assets.');
  const project = safeProject(input);
  if ((input.revision || 1) !== (load(id).revision || 1)) { const error = Error('This project was updated in another tab. Reload before saving.'); error.code = 'ECONFLICT'; throw error; }
  project.revision = (load(id).revision || 1) + 1;
  write(path.join(folder(id), 'project.json'), project);
  return project;
}
function list() {
  fs.mkdirSync(root(), { recursive: true });
  return fs.readdirSync(root()).filter(id => /^[a-f0-9-]{36}$/.test(id)).flatMap(id => {
    try {
      const project = load(id);
      return [{ id, topic: project.topic, language: project.language, recipe: project.recipe, ...job(id) }];
    } catch { return []; }
  }).sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
}
module.exports = { root, folder, read, write, load, job, safeProject, create, update, list };
