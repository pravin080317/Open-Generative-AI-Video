'use client';

import { useEffect, useRef, useState } from 'react';
import styles from './studio.module.css';

const recipes = { HISTORY_VLOG: 'Time-travel vlog', FAMILY_COMEDY: 'Family comedy', CORPORATE_EXPLAINER: 'Technology explainer', CINEMATIC_STORY: 'Cinematic story' };
const popularVoices = [
  { id: 'en-US-ChristopherNeural', label: 'Christopher (Deep & Authoritative - Top Viral Doc Voice)' },
  { id: 'en-US-GuyNeural', label: 'Guy (Casual & Energetic Explainer)' },
  { id: 'en-US-JennyNeural', label: 'Jenny (Warm & Natural Storyteller)' },
  { id: 'en-US-EricNeural', label: 'Eric (Young & Fast-Paced Dynamic Voice)' },
  { id: 'en-US-AriaNeural', label: 'Aria (Crisp & Professional Narration)' },
  { id: 'en-GB-RyanNeural', label: 'Ryan (British Documentary Voice)' },
  { id: 'ta-IN-PallaviNeural', label: 'Pallavi (Tamil Natural Voice)' }
];
export default function ProductionStudio() {
  const [projects, setProjects] = useState([]);
  const [selected, setSelected] = useState('');
  const [detail, setDetail] = useState(null);
  const [draft, setDraft] = useState(null);
  const [topic, setTopic] = useState('A time traveller accidentally invents the office meeting');
  const [recipe, setRecipe] = useState('HISTORY_VLOG');
  const [format, setFormat] = useState('9:16');
  const [key, setKey] = useState('');
  const [configured, setConfigured] = useState(false);
  const [geminiConfigured, setGeminiConfigured] = useState(false);
  const [planner, setPlanner] = useState('gemini');
  const [geminiCli, setGeminiCli] = useState({ available: false });
  const [requestLimit, setRequestLimit] = useState(3);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [dirty, setDirty] = useState(false);
  const [recoveryId, setRecoveryId] = useState('');
  const dirtyRef = useRef(false);
  async function api(route = '', body) {
    const response = await fetch(`/api/production${route}`, {
      ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json', ...(key ? { 'x-api-key': key } : {}) }, body: JSON.stringify(body) } : {}), cache: 'no-store'
    });
    const result = await response.json();
    if (!response.ok) throw Error(result.error || 'Unable to complete this operation.');
    return result;
  }
  async function refreshList() {
    const result = await api();
    setProjects(result.projects);
    setConfigured(result.configured);
    setGeminiConfigured(Boolean(result.geminiConfigured));
    setGeminiCli(result.geminiCli || { available: false });
    if (result.geminiConfigured) setPlanner('gemini');
  }
  async function load(id, force = false) {
    const result = await api(`/${id}`);
    setDetail(result);
    if (force || !dirtyRef.current) setDraft(result.project);
  }
  useEffect(() => {
    setKey(localStorage.getItem('muapi_key') || '');
    refreshList().catch(error => setError(error.message));
  }, []);
  useEffect(() => {
    if (!selected) return;
    setDetail(null); setDraft(null); setDirty(false); dirtyRef.current = false;
    let disposed = false;
    async function tick() {
      try {
        const result = await api(`/${selected}`);
        if (disposed) return;
        setDetail(result);
        if (!dirtyRef.current) setDraft(result.project);
      } catch (error) { if (!disposed) setError(error.message); }
    }
    tick();
    const timer = setInterval(tick, 2500);
    return () => { disposed = true; clearInterval(timer); };
  }, [selected]);
  function edit(change) { setDraft(current => change(structuredClone(current))); setDirty(true); dirtyRef.current = true; }
  const locked = Object.keys(detail?.tasks || {}).length > 0;
  const running = busy || detail?.job?.status === 'running';
  async function create() {
    setBusy(true); setError('');
    try { const result = await api('', { topic, recipe, format }); setSelected(result.id); await refreshList(); }
    catch (error) { setError(error.message); } finally { setBusy(false); }
  }
  async function operate(action, extra = {}) {
    setBusy(true); setError('');
    try {
      if (dirtyRef.current) {
        await api(`/${selected}`, { action: 'save', project: draft });
        dirtyRef.current = false; setDirty(false);
      }
      if (action !== 'save') await api(`/${selected}`, { action, requestLimit: Number(requestLimit), ...extra });
      await load(selected, true); await refreshList();
    } catch (error) { setError(error.message); } finally { setBusy(false); }
  }
  async function importAsset(sceneId, slot, file) {
    if (!file) return;
    setBusy(true); setError('');
    try {
      if (dirtyRef.current) { await api(`/${selected}`, { action: 'save', project: draft }); dirtyRef.current = false; setDirty(false); }
      const response = await fetch(`/api/production/${selected}/import/${sceneId}/${slot}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'x-file-name': encodeURIComponent(file.name) }, body: file });
      const result = await response.json(); if (!response.ok) throw Error(result.error);
      await load(selected, true);
    } catch (error) { setError(error.message); } finally { setBusy(false); }
  }
  async function importStoryboard(file) {
    if (!file) return;
    setBusy(true); setError('');
    try {
      if (file.size > 128 * 1024) throw Error('Maximum storyboard JSON size is 128 KB.');
      const imported = JSON.parse(await file.text());
      await api(`/${selected}`, { action: 'save', project: { ...imported, revision: draft.revision, language: 'en' } });
      dirtyRef.current = false; setDirty(false); await load(selected, true);
    } catch (error) { setError(error.message); } finally { setBusy(false); }
  }
  const fileUrl = relative => `/api/production/${selected}/file/${relative}`;
  const ready = detail?.sceneStatus?.filter(scene => scene.ready).length || 0;
  const reviewScene = detail?.resolved?.scenes?.find(scene => scene.media);
  const firstClip = reviewScene?.review || reviewScene?.media;
  const uncertain = Object.entries(detail?.tasks || {}).find(([, task]) => task.status === 'submitting' && !task.requestId);
  return <div className={styles.shell}>
    <aside className={styles.sidebar}>
      <a href="/production" className={styles.brand}><span className={styles.mark}>▶</span> STORY / STUDIO</a>
      <p className={styles.eyebrow}>LOCAL PRODUCTION WORKSPACE</p>
      <button className={styles.newProject} onClick={() => { setSelected(''); setDetail(null); setDraft(null); setError(''); }}>＋ New production</button>
      <div className={styles.projectList}>{projects.map(project => <button key={project.id} onClick={() => { if (!dirty || window.confirm('Discard unsaved storyboard edits?')) setSelected(project.id); }} className={`${styles.projectItem} ${selected === project.id ? styles.active : ''}`}><span>{project.topic}</span><small>{recipes[project.recipe]} · English</small></button>)}</div>
      <a href="/studio" className={styles.back}>↗ Open individual media studios</a>
      <div className={styles.local}><span /> Saved on this computer</div>
    </aside>
    <main className={styles.main}>
      <header className={styles.header}><div><p className={styles.eyebrow}>FROM IDEA TO FINAL CUT</p><h1>Production Studio<span>English first.</span></h1></div><span className={styles.badge}>LOCAL RENDERING</span></header>
      {error && <div role="alert" className={styles.error}>{error}</div>}
      <section className={styles.connection}><strong>Use your existing subscriptions. Finish locally.</strong><p>Export the production pack, create media in the tools available to you, then import each scene below. Local import, assembly and export need no paid API key.</p><label>Story planning<select value={planner} onChange={event => setPlanner(event.target.value)}><option value="gemini">Google Gemini AI (Active Free Key)</option><option value="manual">Write here / import storyboard JSON</option><option value="gemini-cli">Gemini CLI · Google sign-in</option><option value="muapi">MuAPI · separate paid credits</option></select></label>{planner === 'gemini' && <p>{geminiConfigured ? '🟢 Google Gemini AI connected. Enter your topic and click "Write with Google Gemini".' : 'GEMINI_API_KEY is not configured in .env.local.'}</p>}{planner === 'gemini-cli' && <p>{geminiCli.available ? 'CLI detected. Sign in with your Google account before requesting a storyboard. Subscription allowances apply.' : (geminiCli.reason || 'Gemini CLI is unavailable. Use manual storyboard import.')}</p>}<details><summary>Optional MuAPI generation settings</summary><label>MuAPI key<input type="password" autoComplete="off" placeholder={configured ? 'Server key configured' : 'Only needed for optional MuAPI actions'} value={key} onChange={event => setKey(event.target.value)} /></label><p>Newly entered keys stay in page memory. An existing studio key can be reused.</p></details></section>
      {!draft ? <section className={styles.start}>
        <div className={styles.intro}><span className={styles.step}>01 / THE IDEA</span><h2>Give your next story<br />a place to start.</h2><p>Create an original English video with a recurring character, a complete story and a local final cut.</p></div>
        <div className={styles.form}><label>What is your video about?<textarea rows={4} value={topic} onChange={event => setTopic(event.target.value)} maxLength={500} /></label><div className={styles.columns}><label>Story recipe<select value={recipe} onChange={event => setRecipe(event.target.value)}>{Object.entries(recipes).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label><label>Output format<select value={format} onChange={event => setFormat(event.target.value)}><option value="9:16">Vertical · Shorts / Reels</option><option value="16:9">Landscape · YouTube</option></select></label></div><button className={styles.primary} disabled={busy || !topic.trim()} onClick={create}>{busy ? 'Creating…' : 'Create storyboard →'}</button><p className={styles.hint}>Creates a free six-scene planning scaffold. AI writing and media generation are separate actions.</p></div>
      </section> : <>
        <div className={styles.projectHeading}><div><span className={styles.step}>01 / STORYBOARD</span><h2>{draft.topic}</h2><p>{recipes[draft.recipe]} · English · {draft.format} · {draft.scenes.reduce((sum, scene) => sum + scene.durationSeconds, 0)} seconds planned</p></div><div className={styles.actions}><button disabled={running || locked || planner === 'manual' || (planner === 'gemini' && !geminiConfigured) || (planner === 'gemini-cli' && !geminiCli.available)} onClick={() => operate('plan', { planner })}>{planner === 'gemini' ? 'Write with Google Gemini' : planner === 'gemini-cli' ? 'Write with Gemini CLI' : 'Write with MuAPI'}</button><button disabled={running} onClick={() => operate('narrate')}>🎙 Free Neural Voiceover</button><button disabled={running || !dirty} onClick={() => operate('save')}>{dirty ? 'Save changes' : 'Saved'}</button></div></div>
        <section className={styles.pack}><div><strong>Production pack</strong><p>Character bible, script, scene prompts and suggested exports for your existing tools. Save changes before downloading.</p></div><div className={styles.actions}><a aria-disabled={dirty} onClick={event => dirty && event.preventDefault()} href={`/api/production/${selected}/pack`} download>Download instructions ↓</a><a aria-disabled={dirty} onClick={event => dirty && event.preventDefault()} href={`/api/production/${selected}/pack-json`} download>Storyboard JSON ↓</a><label>Import storyboard JSON<input type="file" accept=".json,application/json" disabled={running || locked} onChange={event => { importStoryboard(event.target.files[0]); event.target.value = ''; }} /></label></div></section>
        {detail?.job && detail.job.status !== 'idle' && <div className={`${styles.status} ${detail.job.status === 'failed' || detail.job.status === 'interrupted' ? styles.attention : ''}`} role="status"><span>{detail.job.status === 'running' ? '◌' : detail.job.status === 'completed' ? '✓' : '!'}</span><div><strong>{detail.job.message}</strong><small>{detail.job.status === 'running' ? 'You can leave this page; the local worker continues.' : 'Your project and provider request IDs are saved locally.'}</small></div></div>}
        <section className={styles.character}><div><span className={styles.step}>YOUR RECURRING CHARACTER & VOICE</span><p>Select a free viral neural voice for YouTube Shorts & Reels, plus character consistency.</p></div>
        <div className={styles.columns}>
          <label>Narration voice (100% Free Edge Neural TTS)
            <select disabled={running || locked} value={draft.characters[0]?.voice || 'en-US-ChristopherNeural'} onChange={event => edit(project => { project.characters[0].voice = event.target.value; return project; })}>
              {popularVoices.map(v => <option key={v.id} value={v.id}>{v.label}</option>)}
            </select>
          </label>
          <label>Character continuity rules
            <input disabled={running || locked} value={draft.characters[0]?.continuity || ''} onChange={event => edit(project => { project.characters[0].continuity = event.target.value; return project; })} />
          </label>
        </div>
        <label>Character description<textarea disabled={running || locked} rows={2} value={draft.characters[0]?.identity || ''} onChange={event => edit(project => { project.characters[0].identity = event.target.value; return project; })} /></label>
        <details><summary>Reference image URL (optional)</summary><label>Reference image URL (optional)<input disabled={running || locked} placeholder="https://… — or generate a reference automatically" value={draft.characters[0]?.references?.[0] || ''} onChange={event => edit(project => { project.characters[0].references = event.target.value ? [event.target.value] : []; return project; })} /></label></details></section>
        <div className={styles.scenes}>{draft.scenes.map((scene, index) => { const imported = detail?.sceneStatus?.find(item => item.id === scene.id); const binding = imported?.binding || { audioMode: 'separate', timingPolicy: 'strict' }; return <article key={scene.id} className={styles.scene}>
          <div className={styles.sceneNumber}><span>{String(index + 1).padStart(2, '0')}</span><small>{scene.durationSeconds}s</small></div><div className={styles.sceneBody}><h3>{scene.direction || `Scene ${index + 1}`}</h3><label>Narration / captions<textarea disabled={running || locked} rows={2} placeholder="Write the English narration, or import a complete storyboard." value={scene.dialogue} onChange={event => edit(project => { project.scenes[index].dialogue = event.target.value; project.scenes[index].caption = event.target.value; return project; })} /></label><details><summary>Visual direction & camera motion</summary><textarea aria-label={`Scene ${index + 1} visual prompt`} disabled={running || locked} rows={3} value={scene.prompt} onChange={event => edit(project => { project.scenes[index].prompt = event.target.value; return project; })} /><div className={styles.columns}><label>Camera motion (for still images)<select disabled={running} value={scene.motion || 'zoom-in'} onChange={event => edit(project => { project.scenes[index].motion = event.target.value; return project; })}><option value="zoom-in">Cinematic Zoom In (Shorts/Reels)</option><option value="zoom-out">Cinematic Zoom Out</option><option value="static">Static (No Motion)</option></select></label><div style={{display:'flex',alignItems:'flex-end'}}><button style={{width:'100%',padding:'10px 14px',fontSize:'11px'}} disabled={running} onClick={() => operate('narrate', { sceneId: scene.id })}>🎙 Voice this scene</button></div></div></details><div className={styles.imports}><label>Import clip or still<input type="file" disabled={running} accept=".mp4,.webm,.mov,.png,.jpg,.jpeg,.webp" onChange={event => { importAsset(scene.id, 'media', event.target.files[0]); event.target.value = ''; }} /></label><label>Import narration (optional)<input type="file" disabled={running} accept=".mp3,.wav,.m4a" onChange={event => { importAsset(scene.id, 'audio', event.target.files[0]); event.target.value = ''; }} /></label></div>{imported?.source === 'imported' && <div className={styles.binding}><p>{imported.media?.originalName || 'No visual media'} {imported.media?.durationSeconds ? `· ${imported.media.durationSeconds.toFixed(1)}s` : ''}{imported.audio ? ` · Narration: ${imported.audio.durationSeconds.toFixed(1)}s` : ''}</p><div className={styles.columns}><label>Audio source<select disabled={running} value={binding.audioMode} onChange={event => operate('bind', { sceneId: scene.id, ...binding, audioMode: event.target.value })}><option value="embedded">Use clip audio</option><option value="separate">Separate narration</option><option value="silent">Intentionally silent</option></select></label><label>If footage is too short<select disabled={running} value={binding.timingPolicy} onChange={event => operate('bind', { sceneId: scene.id, ...binding, timingPolicy: event.target.value })}><option value="strict">Stop and ask for a choice</option><option value="freeze">Hold the last frame</option><option value="loop">Allow looping</option></select></label></div>{imported.error && <p className={styles.issue}>{imported.error}</p>}<div className={styles.actions}><button disabled={running || !imported.ready} onClick={() => operate('assemble', { sceneId: scene.id })}>Assemble scene review</button><button disabled={running || !imported.resolved?.review || imported.accepted} onClick={() => operate('accept', { sceneId: scene.id })}>{imported.accepted ? '✓ Scene accepted' : 'Accept after watching'}</button></div>{imported.resolved?.review && <video className={styles.sceneVideo} key={`${scene.id}-${imported.resolved.inputHash}`} controls preload="metadata" src={fileUrl(imported.resolved.review)} />}<p className={styles.hint}>Check the voice, character, continuity and caption accuracy. Captions come from your storyboard; speech transcription is not automatic.</p></div>}</div>
        </article>; })}</div>
        <section className={styles.produce}><div><span className={styles.step}>02 / LOCAL FINISHING</span><h2>Review each scene. Finish the story.</h2><p>{ready}/{draft.scenes.length} scenes have usable media and an audio choice. Imported assets stay on this computer.</p></div><div className={styles.actions}><button disabled={running} onClick={() => operate('preview')}>Free colour-card preview</button><button disabled={running || !detail?.sceneStatus?.some(scene => scene.source === 'imported' && scene.ready)} onClick={() => operate('assemble')}>Assemble imported scene reviews</button><button className={styles.primary} disabled={running || ready !== draft.scenes.length} onClick={() => operate('render')}>Render draft MP4 locally</button></div>{detail?.finalStale && <p className={styles.issue}>The previous export is out of date. Render again to include your latest edits and media.</p>}<details className={styles.optional}><summary>Optional paid MuAPI media generation</summary><p>These actions use separate MuAPI credits. Imported media and local finishing do not require them.</p><div className={styles.actions}><button disabled={running || !(key || configured)} onClick={() => operate('generate', { firstOnly: true })}>Generate / resume first scene</button><button disabled={running || !(key || configured)} onClick={() => operate('generate', { firstOnly: false })}>Generate / resume all scenes</button></div><label className={styles.limit}>Maximum new media requests per run<input type="number" min={1} max={40} disabled={running} value={requestLimit} onChange={event => setRequestLimit(event.target.value)} /></label><p className={styles.hint}>Up to 3 requests for the first scene and 13 for six scenes. This is a request limit, not a dollar budget. Saved tasks are reused on resume.</p></details></section>
        {uncertain && <section className={styles.error}><h3>Reconcile an uncertain submission</h3><p>Find {uncertain[0]} in MuAPI history. Attach its request ID to continue without submitting it again.</p><input aria-label="Existing MuAPI request ID" value={recoveryId} onChange={event => setRecoveryId(event.target.value)} /><button disabled={running || !recoveryId} onClick={() => operate('reconcile', { taskKey: uncertain[0], requestId: recoveryId })}>Attach request ID</button></section>}
        {(firstClip || detail?.hasPreview || detail?.hasFinal) && <section className={styles.review}><div><span className={styles.step}>03 / REVIEW THE CUT</span><h2>{detail.hasFinal ? 'Current draft export' : firstClip ? 'First generated scene' : 'Colour-card preview'}</h2><p>Review storytelling, continuity and audio before publishing. Nothing is uploaded automatically.</p>{detail.hasFinal && <a href={fileUrl('render/final.mp4')} download="production.mp4">Download MP4 ↓</a>}{detail.hasFinal && <a href={fileUrl('render/captions.srt')} download="captions.srt">Download captions ↓</a>}</div><video key={`${selected}-${detail.job?.updatedAt}-${ready}`} controls preload="metadata" src={fileUrl(detail.hasFinal ? 'render/final.mp4' : firstClip || 'preview/final.mp4')} /></section>}
        {Object.keys(detail?.tasks || {}).length > 0 && <details className={styles.taskList}><summary>Generation history · {Object.keys(detail.tasks).length} tasks</summary>{Object.entries(detail.tasks).map(([name, task]) => <div key={name}><strong>{name}</strong><span>{task.status}</span><code>{task.requestId || 'Awaiting reconciliation'}</code></div>)}</details>}
      </>}
      <footer className={styles.footer}>English production workflow · Local projects and rendering · Languages can be extended later</footer>
    </main>
  </div>;
}
