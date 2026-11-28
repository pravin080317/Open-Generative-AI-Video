import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { Readable } from 'node:stream';
import store from '@/lib/production/store.cjs';
import assets from '@/lib/production/assets.cjs';
import gemini from '@/lib/production/gemini-cli.cjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
function local(request, mutate = false) {
  // Next may use localhost internally even when the browser connects to 127.0.0.1.
  const internal = new URL(request.url);
  const url = new URL(`${internal.protocol}//${request.headers.get('host') || internal.host}`);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw Error('Production Studio is available only on localhost.');
  if (mutate && request.headers.get('origin') !== url.origin) throw Error('A same-origin browser request is required.');
}
function failure(error) { return Response.json({ error: error.code === 'ENOENT' ? 'Project or asset not found.' : error.message }, { status: error.code === 'ECONFLICT' ? 409 : 400 }); }
function workerStatus(id) {
  const state = store.job(id);
  const lockFile = path.join(store.folder(id), 'worker.lock');
  let owner;
  try { owner = store.read(lockFile, null); } catch { owner = null; }
  if (Number.isInteger(owner?.pid) && owner.pid > 0) {
    try { process.kill(owner.pid, 0); }
    catch (error) { if (error.code === 'ESRCH') fs.rmSync(lockFile, { force: true }); }
  }
  if (state.status === 'running' && state.pid) {
    try { process.kill(state.pid, 0); }
    catch (error) {
      if (error.code !== 'ESRCH') return state;
      state.status = 'interrupted'; state.message = 'Worker stopped. Resume to recover saved provider requests.';
      store.write(path.join(store.folder(id), 'worker.json'), state);
      fs.rmSync(path.join(store.folder(id), 'worker.lock'), { force: true });
    }
  }
  return state;
}
function asset(request, file) {
  const stat = fs.statSync(file);
  const contentType = ({ '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' })[path.extname(file)] || 'text/plain; charset=utf-8';
  const headers = { 'Content-Type': contentType, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
  const range = request.headers.get('range');
  if (range) {
    const match = range.match(/^bytes=(\d+)-(\d*)$/);
    if (!match) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${stat.size}` } });
    const start = Number(match[1]); const end = match[2] ? Math.min(Number(match[2]), stat.size - 1) : stat.size - 1;
    if (start > end || start >= stat.size) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${stat.size}` } });
    return new Response(Readable.toWeb(fs.createReadStream(file, { start, end })), { status: 206, headers: { ...headers, 'Content-Length': String(end - start + 1), 'Content-Range': `bytes ${start}-${end}/${stat.size}` } });
  }
  return new Response(Readable.toWeb(fs.createReadStream(file)), { headers: { ...headers, 'Content-Length': String(stat.size) } });
}
export async function GET(request, context) {
  try {
    local(request);
    const parts = (await context.params).path || [];
    if (!parts.length) {
      const cli = gemini.readiness();
      return Response.json({
        projects: store.list().map(item => ({ ...item, ...workerStatus(item.id) })),
        configured: Boolean(process.env.MUAPI_API_KEY),
        geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
        geminiCli: { available: cli.available, installed: cli.installed, reason: cli.reason, code: cli.code }
      });
    }
    const id = parts[0]; const directory = store.folder(id);
    if (parts[1] === 'pack') return new Response(assets.productionPack(id), { headers: { 'Content-Type': 'text/markdown; charset=utf-8', 'Content-Disposition': 'attachment; filename="production-pack.md"', 'Cache-Control': 'no-store' } });
    if (parts[1] === 'pack-json') return Response.json(store.load(id), { headers: { 'Content-Disposition': 'attachment; filename="storyboard.json"' } });
    if (parts[1] === 'file') {
      const relative = parts.slice(2).join('/');
      const imported = Object.values(assets.manifest(id).assets).some(asset => asset.path === relative);
      if (!imported && !/^(assets\/(character\.png|scene-\d+(?:-review)?\.(mp4|mp3))|(preview|render)\/(final\.mp4|captions\.srt))$/.test(relative)) throw Error('Invalid asset path.');
      if (relative.startsWith('render/') && !assets.status(id).finalCurrent) throw Error('This export is stale. Render the current project before downloading it.');
      return asset(request, path.join(directory, relative));
    }
    const ledger = store.read(path.join(directory, 'generation.json'), { tasks: {} });
    const production = assets.status(id);
    return Response.json({
      id, project: store.load(id), job: workerStatus(id), tasks: ledger.tasks,
      resolved: store.read(path.join(directory, 'resolved.json'), null),
      sceneStatus: production.scenes,
      hasPreview: fs.existsSync(path.join(directory, 'preview', 'final.mp4')) && store.read(path.join(directory, 'preview.json'), {}).fingerprint === assets.hash(store.load(id)),
      hasFinal: production.finalCurrent,
      finalStale: fs.existsSync(path.join(directory, 'render', 'final.mp4')) && !production.finalCurrent
    });
  } catch (error) { return failure(error); }
}
export async function POST(request, context) {
  try {
    local(request, true);
    const parts = (await context.params).path || [];
    if (parts[0] && parts[1] === 'import') {
      const id = parts[0]; const directory = store.folder(id); store.load(id); workerStatus(id);
      const lockFile = path.join(directory, 'worker.lock'); let descriptor;
      try { descriptor = fs.openSync(lockFile, 'wx'); } catch { throw Error('Wait for the current operation to finish before importing.'); }
      fs.writeSync(descriptor, JSON.stringify({ pid: process.pid, action: 'import' }));
      fs.closeSync(descriptor);
      try {
        if (Number(request.headers.get('content-length')) > assets.MAX_BYTES) throw Error('Maximum upload size is 128 MB per asset.');
        const result = await assets.upload(id, parts[2], parts[3], decodeURIComponent(request.headers.get('x-file-name') || ''), request.body);
        return Response.json({ asset: result }, { status: 201 });
      } finally { fs.rmSync(lockFile, { force: true }); }
    }
    const text = await request.text();
    if (Buffer.byteLength(text) > 128 * 1024) throw Error('Project request is too large.');
    const body = JSON.parse(text);
    if (!parts.length) return Response.json({ id: store.create(body) }, { status: 201 });
    const id = parts[0]; const directory = store.folder(id);
    store.load(id);
    workerStatus(id);
    const lockFile = path.join(directory, 'worker.lock');
    let descriptor;
    try { descriptor = fs.openSync(lockFile, 'wx'); }
    catch { throw Error('This project already has an operation running.'); }
    fs.writeSync(descriptor, JSON.stringify({ pid: process.pid, action: 'starting' }));
    fs.closeSync(descriptor);
    let launched = false;
    try {
      if (body.action === 'save') return Response.json({ project: store.update(id, body.project) });
      if (body.action === 'bind') { assets.bind(id, body.sceneId, body); return Response.json({ saved: true }); }
      if (body.action === 'accept') { assets.accept(id, body.sceneId); return Response.json({ saved: true }); }
      if (!['plan', 'generate', 'preview', 'render', 'reconcile', 'assemble', 'narrate'].includes(body.action)) throw Error('Unknown production action.');
      const key = request.headers.get('x-api-key') || process.env.MUAPI_API_KEY || '';
      const isGeminiPlan = body.action === 'plan' && ['gemini', 'gemini-api', 'gemini-cli'].includes(body.planner);
      if ((['generate', 'reconcile'].includes(body.action) || (body.action === 'plan' && !isGeminiPlan)) && !key.trim()) throw Error('Enter your MuAPI key or set MUAPI_API_KEY in .env.local.');
      if (body.action === 'plan' && body.planner === 'gemini-cli' && !gemini.readiness().available) throw Error(gemini.readiness().reason);
      if (body.action === 'plan' && (body.planner === 'gemini' || body.planner === 'gemini-api') && !process.env.GEMINI_API_KEY) throw Error('Set GEMINI_API_KEY in .env.local.');
      const worker = spawn(process.execPath, [path.join(process.cwd(), 'lib', 'production', 'worker.cjs')], {
        cwd: process.cwd(), detached: true, windowsHide: true, stdio: ['pipe', 'ignore', 'ignore']
      });
      worker.on('error', () => {
        store.write(path.join(directory, 'worker.json'), { status: 'failed', message: 'Unable to start the production worker.' });
        fs.rmSync(lockFile, { force: true });
      });
      const state = { status: 'running', action: body.action, pid: worker.pid, message: 'Starting', updatedAt: new Date().toISOString() };
      store.write(lockFile, { pid: worker.pid, action: body.action });
      store.write(path.join(directory, 'worker.json'), state);
      worker.stdin.on('error', () => {});
      worker.stdin.end(JSON.stringify({ id, action: body.action, key, firstOnly: body.firstOnly !== false, requestLimit: body.requestLimit ?? 3, model: body.model, taskKey: body.taskKey, requestId: body.requestId, sceneId: body.sceneId, planner: body.planner, voice: body.voice }));
      worker.unref(); launched = true;
      return Response.json(state, { status: 202 });
    } finally { if (!launched) fs.rmSync(lockFile, { force: true }); }
  } catch (error) { return failure(error); }
}
