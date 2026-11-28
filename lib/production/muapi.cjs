const fs = require('node:fs');
const { createHash } = require('node:crypto');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const BASE = 'https://api.muapi.ai';
class Muapi {
  constructor(key, { fetchImpl = fetch, sleep = wait, attempts = 900 } = {}) {
    if (!key?.trim()) throw Error('Enter a MuAPI key or configure MUAPI_API_KEY in .env.local.');
    this.key = key; this.fetch = fetchImpl; this.sleep = sleep; this.attempts = attempts;
  }
  async json(route, payload, bearer = false) {
    const response = await this.fetch(`${BASE}${route}`, {
      method: payload ? 'POST' : 'GET', signal: AbortSignal.timeout(120000),
      headers: { 'Content-Type': 'application/json', ...(bearer ? { Authorization: `Bearer ${this.key}` } : { 'x-api-key': this.key }) },
      ...(payload ? { body: JSON.stringify(payload) } : {})
    });
    if (!response.ok) throw Error(`MuAPI HTTP ${response.status}. Check your key, credit balance and selected model.`);
    return response.json();
  }
  async plan(project, model) {
    const output = await this.json('/v1/chat/completions', {
      model, max_tokens: 6000, messages: [
        { role: 'system', content: 'You are a film director writing original English short videos. Return only a JSON object, no markdown. Use the supplied project schema. Preserve recipe, language, format, character identity and number of scenes. Write a complete story with a hook, escalation and payoff. Each scene needs direction, detailed visual prompt, spoken dialogue and caption. Target 12-17 spoken words per 8-second scene. Make captions exactly match dialogue. This first workflow uses one narrator and one recurring host; do not write multi-speaker dialogue or require lip sync. Specify consistent clothing, face and visual style. Historical scenes are fictional time travel; avoid presenting invented historical claims as facts. Do not output media or audio paths.' },
        { role: 'user', content: JSON.stringify(project) }
      ]
    }, true);
    const content = output.choices?.[0]?.message?.content;
    if (typeof content !== 'string') throw Error('The script model returned no storyboard.');
    try { return JSON.parse(content.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')); }
    catch { throw Error('The script model returned invalid JSON. Your saved storyboard was kept.'); }
  }
  async task(endpoint, payload, record, persist) {
    const fingerprint = createHash('sha256').update(JSON.stringify({ endpoint, payload })).digest('hex');
    if (record.fingerprint && record.fingerprint !== fingerprint) throw Error('This saved generation has different inputs. Create a new project for the revised storyboard.');
    if (record.status === 'submitting' && !record.requestId) throw Error('Submission outcome unknown. Look up this task in MuAPI history and attach its request ID before resuming. It will not be submitted again automatically.');
    if (record.status === 'failed') throw Error('This provider task failed. Review it in MuAPI before creating a replacement project.');
    if (record.status === 'completed') return record;
    if (!record.requestId) {
      Object.assign(record, { fingerprint, endpoint, status: 'submitting', submittedAt: new Date().toISOString() });
      persist(); // Persist before a paid POST; never retry an ambiguous submission.
      const response = await this.json(`/api/v1/${endpoint}`, payload);
      record.requestId = response.request_id || response.id;
      if (!record.requestId) throw Error('No request ID was returned. Reconcile this submission through MuAPI history.');
      record.status = 'pending'; persist();
    }
    for (let attempt = 0; attempt < this.attempts; attempt++) {
      let result;
      try { result = await this.json(`/api/v1/predictions/${encodeURIComponent(record.requestId)}/result`); }
      catch (error) {
        if (!/HTTP (429|5\d\d)|fetch failed|timeout/i.test(error.message)) throw error;
        await this.sleep(2000); continue;
      }
      if (['completed', 'succeeded', 'success'].includes(result.status?.toLowerCase())) {
        const output = result.outputs?.[0] || result.url || result.output?.url;
        const url = typeof output === 'string' ? output : output?.url;
        if (!url) throw Error('The provider completed this task without a downloadable URL.');
        Object.assign(record, { status: 'completed', url, cost: result.cost || null }); persist(); return record;
      }
      if (['failed', 'error', 'cancelled', 'canceled'].includes(result.status?.toLowerCase())) {
        record.status = 'failed'; record.cost = result.cost || null; persist();
        throw Error(`Provider task ${record.requestId} failed. Review its details in MuAPI history.`);
      }
      await this.sleep(2000);
    }
    throw Error('Generation is still pending. Resume to continue polling the saved request ID.');
  }
  async download(url, target) {
    const parsed = new URL(url);
    // Generated files are retrieved from the provider CDN, without sending API credentials.
    if (parsed.protocol !== 'https:' || !(parsed.hostname === 'muapi.ai' || parsed.hostname.endsWith('.muapi.ai'))) throw Error('Output is outside the supported MuAPI CDN. Download it manually from MuAPI history.');
    const response = await this.fetch(url, { signal: AbortSignal.timeout(300000), redirect: 'error' });
    if (!response.ok) throw Error(`Media download HTTP ${response.status}. Resume to retry the download.`);
    const limit = 512 * 1024 * 1024;
    if (Number(response.headers.get('content-length')) > limit) throw Error('Generated asset exceeds the 512 MB local download limit.');
    let size = 0;
    const file = fs.openSync(`${target}.partial`, 'w');
    try {
      for await (const chunk of response.body) {
        size += chunk.length;
        if (size > limit) throw Error('Generated asset exceeds the 512 MB local download limit.');
        fs.writeSync(file, chunk);
      }
    } finally { fs.closeSync(file); }
    if (!size) throw Error('The provider returned an empty asset.');
    fs.renameSync(`${target}.partial`, target);
  }
}
module.exports = { Muapi };
