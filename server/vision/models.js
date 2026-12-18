'use strict';
// The outside readers, and which one is asked for which job.
//   Sarvam Document AI  reads the text off a page (strong on Indian scripts). Its text is a hint
//                        for the models and evidence for the checks, never the answer by itself.
//   Gemini, ChatGPT      look at the photo or PDF itself and fill the form in protocol.js.
// Every reader is optional, timed and allowed to fail: the caller always gets a list of steps
// saying who was asked, how long it took and what went wrong.
//
// Who is asked (see ROUTES):
//   a prescription sheet  both models at once when both keys are set, so the two readings can be
//                         compared line by line (handwriting is where one reader alone goes wrong);
//   a medicine pack       the first model, and the second only when the first was unsure or failed;
//   a lab report          the first model that answers (a long PDF is read once).
// VISION_FIRST=chatgpt asks ChatGPT first. VISION_SECOND_OPINION=always or never overrides the table.
const { has } = require('../adapters/keys');
const { parseJson } = require('./text');

const SARVAM_DOC = 'https://api.sarvam.ai/doc-ai/v1';
const wait = (n) => new Promise((r) => setTimeout(r, n));
const budget = (name, dflt) => Math.max(500, Number(process.env[name]) || dflt);
const liveOn = () => String(process.env.LLM_LIVE || '').trim().toLowerCase() !== 'off';
const short = (err) => String((err && err.message) || err).replace(/\s+/g, ' ').slice(0, 120);
// A reader that is being asked right now: told to a caller that is showing the read as it happens.
const tell = (steps, event) => { if (steps && typeof steps.tell === 'function') steps.tell(event); };

// A photo or PDF as it arrives from the browser: a data URL. Anything else is not a file.
const FILE_RE = /^data:(image\/(?:png|jpe?g|webp)|application\/pdf);base64,([A-Za-z0-9+/=]+)$/;
function fileParts(dataUrl) {
  const m = FILE_RE.exec(String(dataUrl || '').trim());
  return m ? { mime: m[1], b64: m[2] } : null;
}
const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/webp': 'webp', 'application/pdf': 'pdf' };

async function timedJson(url, init, ms) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), Math.max(1, ms));
  try {
    const res = await fetch(url, { ...init, signal: ctl.signal });
    if (!res.ok) {
      let why = '';
      try { const j = await res.json(); why = String((j.error && (j.error.message || j.error)) || j.message || '').slice(0, 160); } catch { why = ''; }
      throw Object.assign(new Error(`request failed with ${res.status}${why ? `: ${why}` : ''}`), { status: res.status });
    }
    return await res.json();
  } catch (err) {
    if (err.name === 'AbortError') throw Object.assign(new Error('no answer in time'), { timeout: true });
    throw err;
  } finally { clearTimeout(t); }
}

// ---- Sarvam Document AI ----------------------------------------------------------------------
// The text of every block Sarvam returns, in reading order.
function ocrText(out, max = 6000) {
  const lines = [];
  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (Array.isArray(node.blocks)) {
      for (const blk of [...node.blocks].sort((x, y) => (x.reading_order ?? 0) - (y.reading_order ?? 0))) {
        if (blk && typeof blk.text === 'string' && blk.text.trim()) lines.push(blk.text.trim());
      }
    }
    for (const k of ['documents', 'pages', 'results', 'data', 'output']) if (node[k]) walk(node[k]);
  };
  walk(out);
  return lines.join('\n').slice(0, max);
}
async function sarvamOcr(file, language, ms, max) {
  const until = Date.now() + ms;
  const left = () => until - Date.now();
  const headers = { 'api-subscription-key': process.env.SARVAM_API_KEY };
  const form = new FormData();
  form.append('file', new Blob([Buffer.from(file.b64, 'base64')], { type: file.mime }), `page.${EXT[file.mime] || 'jpg'}`);
  form.append('language', language || 'en-IN');
  form.append('output_format', 'md');
  const job = await timedJson(`${SARVAM_DOC}/job/parse`, { method: 'POST', headers, body: form }, left());
  if (!job || !job.job_id) return '';
  const id = encodeURIComponent(job.job_id);
  let status = job.status;
  while (!['completed', 'partially_completed', 'failed', 'rejected'].includes(status)) {
    if (left() < 900) throw new Error('not ready in time');
    await wait(600);
    status = (await timedJson(`${SARVAM_DOC}/job/${id}/status`, { headers }, left())).status;
  }
  if (status !== 'completed' && status !== 'partially_completed') throw new Error(`job ${status}`);
  return ocrText(await timedJson(`${SARVAM_DOC}/job/${id}/results`, { headers }, left()), max);
}
// The text of every page, read side by side. One page failing leaves the others.
async function readText(files, { language = 'en-IN', ms = budget('VISION_OCR_MS', 4000), max = 6000, steps = [] } = {}) {
  if (!has('SARVAM_API_KEY') || !files.length || ms < 900) return '';
  const t0 = Date.now();
  tell(steps, { stage: 'sarvam-ocr', state: 'start' });
  const got = await Promise.all(files.map((f) => sarvamOcr(f, language, ms, max).catch((err) => ({ error: short(err) }))));
  const pages = got.map((x) => (typeof x === 'string' ? x : ''));
  const text = pages.filter(Boolean).length > 1 ? pages.map((x, n) => `[page ${n + 1}]\n${x}`).join('\n') : pages.join('');
  const failed = got.find((x) => x && x.error);
  steps.push({ stage: 'sarvam-ocr', ok: !!text.trim(), ms: Date.now() - t0, ...(failed ? { error: failed.error } : {}) });
  if (text.trim()) tell(steps, { stage: 'sarvam-ocr', state: 'text', text: text.trim().slice(0, 1500) });
  return text.trim();
}

// ---- Gemini and ChatGPT ----------------------------------------------------------------------
// Model names change often. Each reader has a short list: the one set for photos first, then
// names known to read images well, and last the model set for the call replies (GEMINI_MODEL,
// OPENAI_MODEL: chosen there for speed, so it is not the first choice for handwriting). A name
// that fails is skipped (see keyRefused below), and the one that answered is remembered.
const names = (...xs) => [...new Set(xs.flat().map((x) => String(x || '').trim()).filter(Boolean))];
const working = {};
// How long Gemini thinks before it answers. Reading a photo needs a little thought and a quick
// reply, so the reader asks for a low level. Newer models take a level, older ones a token budget,
// and a model refuses the form it does not know: each is tried in turn, and the one a model
// accepted is remembered. GEMINI_VISION_THINKING=minimal, medium or high changes the level, and
// default leaves the choice to the model.
const thinkLevel = () => String(process.env.GEMINI_VISION_THINKING || 'low').trim().toLowerCase();
const thinkForms = () => (thinkLevel() === 'default' ? [null] : [{ thinkingLevel: thinkLevel() }, { thinkingBudget: thinkLevel() === 'high' ? -1 : 0 }, null]);
const thinkAt = {};
// ChatGPT's newer models think before they answer too. The reader asks for little of it
// (OPENAI_VISION_EFFORT=medium or high asks for more, default leaves it to the model), and falls
// back to a plain request for a model that knows neither setting.
const chatEffort = () => String(process.env.OPENAI_VISION_EFFORT || 'low').trim().toLowerCase();
const chatForms = () => [...(chatEffort() === 'default' ? [] : [{ json: true, effort: chatEffort() }]), { json: true }, {}];
const chatAt = {};

const PROVIDERS = {
  gemini: {
    key: 'GEMINI_API_KEY', label: 'Gemini',
    models: () => names(process.env.GEMINI_VISION_MODEL, 'gemini-flash-latest', 'gemini-3.6-flash', 'gemini-2.5-flash', process.env.GEMINI_MODEL),
    async ask(model, { system, text, files, ms, maxTokens }) {
      const until = Date.now() + ms;
      const send = (think) => timedJson(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
        body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: [...files.map((f) => ({ inlineData: { mimeType: f.mime, data: f.b64 } })), { text }] }],
          generationConfig: { responseMimeType: 'application/json', maxOutputTokens: maxTokens, ...(think ? { thinkingConfig: think } : {}) } }) }, until - Date.now());
      const forms = thinkForms();
      for (let n = Math.min(thinkAt[model] || 0, forms.length - 1); ; n += 1) {
        try {
          const j = await send(forms[n]);
          thinkAt[model] = n;
          return parseJson(((((j.candidates || [])[0] || {}).content || {}).parts || []).filter((x) => !x.thought).map((x) => x.text || '').join(''));
        } catch (err) {
          // Only a refusal of the thinking setting itself moves on to the next form.
          if (err.status !== 400 || !/think/i.test(err.message) || n >= forms.length - 1) throw err;
        }
      }
    },
  },
  chatgpt: {
    key: 'OPENAI_API_KEY', label: 'ChatGPT',
    // The quick model is asked first: a second reading that arrives late is no second reading.
    models: () => names(process.env.OPENAI_VISION_MODEL, 'gpt-6-luna', 'gpt-6.1-terra', process.env.OPENAI_MODEL, 'gpt-4o-mini'),
    async ask(model, { system, text, files, ms }) {
      const until = Date.now() + ms;
      const content = [{ type: 'text', text }, ...files.map((f) => (f.mime === 'application/pdf'
        ? { type: 'file', file: { filename: 'document.pdf', file_data: `data:application/pdf;base64,${f.b64}` } }
        : { type: 'image_url', image_url: { url: `data:${f.mime};base64,${f.b64}`, detail: 'high' } }))];
      const send = (form) => timedJson('https://api.openai.com/v1/chat/completions', {
        method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
        body: JSON.stringify({ model, messages: [{ role: 'system', content: system }, { role: 'user', content }],
          ...(form.json ? { response_format: { type: 'json_object' } } : {}), ...(form.effort ? { reasoning_effort: form.effort } : {}) }) }, until - Date.now());
      // A model that refuses the quick-answer setting, or JSON mode, is asked again without it: the
      // prompt already asks for JSON. What a model accepted is remembered.
      const forms = chatForms();
      for (let n = Math.min(chatAt[model] || 0, forms.length - 1); ; n += 1) {
        try {
          const j = await send(forms[n]);
          chatAt[model] = n;
          return parseJson((((j.choices || [])[0] || {}).message || {}).content || '');
        } catch (err) {
          if (err.status !== 400 || !/reasoning|effort|response_format|json|unsupported|unrecognized|unknown param/i.test(err.message) || n >= forms.length - 1) throw err;
        }
      }
    },
  },
};
// A wrong or missing key fails the same way for every model name, so the reader stops there. Any
// other failure (a name the service does not know, a model that takes no photos, a busy model,
// a used-up quota) may not happen with the next name on the list, so that one is tried.
const keyRefused = (err) => err.status === 401 || err.status === 403;

const ROUTES = {
  sheet: { second: 'always', times: 2, maxTokens: 16384, wanted: (j) => Array.isArray(j.items) || typeof j.kind === 'string' },
  pack: { second: 'unsure', times: 1, maxTokens: 8192, wanted: (j) => Array.isArray(j.packs) || typeof j.kind === 'string' },
  report: { second: 'never', times: 4, maxTokens: 32768, wanted: (j) => Array.isArray(j.results) || typeof j.kind === 'string' },
};
const available = () => (String(process.env.VISION_FIRST || '').trim().toLowerCase() === 'chatgpt' ? ['chatgpt', 'gemini'] : ['gemini', 'chatgpt']).filter((p) => has(PROVIDERS[p].key));
const anyModel = () => available().length > 0;
const anyReader = () => anyModel() || has('SARVAM_API_KEY');
function secondOpinion(kind) {
  const v = String(process.env.VISION_SECOND_OPINION || '').trim().toLowerCase();
  return ['always', 'never'].includes(v) ? v : ROUTES[kind].second;
}

// One reader, asked once: its model names are tried in turn until one answers or the time is up.
// While another name is left to try, a little time is kept back for it, and a name that gave no
// answer in time is tried last from then on.
const RESERVE_MS = 8000;
const slow = {};
async function askOne(name, kind, job, until, steps) {
  const p = PROVIDERS[name];
  const route = ROUTES[kind];
  const all = names(working[name], p.models());
  const list = [...all.filter((m) => m !== slow[name]), ...all.filter((m) => m === slow[name])];
  for (const [n, model] of list.entries()) {
    const left = until() - Date.now();
    const more = n < list.length - 1 && left > RESERVE_MS * 2;
    const ms = Math.min(budget('VISION_TIMEOUT_MS', 12000) * route.times, more ? left - RESERVE_MS : left);
    if (ms < 800) { steps.push({ stage: name, ok: false, ms: 0, error: 'no time left' }); return null; }
    const t0 = Date.now();
    tell(steps, { stage: name, model, state: 'start' });
    try {
      const j = await p.ask(model, { ...job, ms, maxTokens: route.maxTokens });
      const ok = !!(j && typeof j === 'object' && route.wanted(j));
      steps.push({ stage: name, model, ok, ms: Date.now() - t0, ...(ok ? {} : { error: 'the answer was not the form asked for' }) });
      if (ok) { working[name] = model; if (slow[name] === model) delete slow[name]; }
      return ok ? j : null;
    } catch (err) {
      steps.push({ stage: name, model, ok: false, ms: Date.now() - t0, error: short(err) });
      if (err.timeout) slow[name] = model;
      if (keyRefused(err)) return null;
    }
  }
  return null;
}

// Asks the readers for one job, as the table above says. unsure(json) says whether a first answer
// should be checked by the second reader. Returns [{ provider, json }], best first, maybe empty.
// When both are asked at once and one has answered, the other is waited for a little longer
// (VISION_GRACE_MS) and no more: a nurse at a desk is not kept waiting for the slower of the two.
async function readWithModels(kind, job, { until, steps, unsure = () => false }) {
  const readers = available();
  if (!readers.length || !liveOn()) return [];
  const mode = secondOpinion(kind);
  let end = until;
  const stop = () => end;
  if (mode === 'always' && readers.length > 1) {
    const got = new Array(readers.length).fill(undefined);
    await new Promise((resolve) => {
      let left = readers.length;
      let timer = null;
      readers.forEach((r, i) => askOne(r, kind, job, stop, steps).then((j) => j, () => null).then((j) => {
        got[i] = j;
        left -= 1;
        if (!left) { clearTimeout(timer); resolve(); return; }
        if (j && !timer) {
          end = Math.min(end, Date.now() + budget('VISION_GRACE_MS', 9000));
          timer = setTimeout(resolve, Math.max(0, end - Date.now()));
        }
      }));
    });
    readers.forEach((r, i) => { if (got[i] === undefined) steps.push({ stage: r, ok: false, ms: 0, error: 'not waited for: the other reader had answered' }); });
    return readers.map((r, i) => (got[i] ? { provider: r, json: got[i] } : null)).filter(Boolean);
  }
  const out = [];
  for (const r of readers) {
    const json = await askOne(r, kind, job, stop, steps);
    if (!json) continue;
    out.push({ provider: r, json });
    if (out.length > 1 || mode !== 'unsure' || !unsure(json)) break;
  }
  return out;
}

// Forgets which model names and thinking forms worked (for tests, and after the keys change).
function forget() { for (const o of [working, thinkAt, chatAt, slow]) for (const k of Object.keys(o)) delete o[k]; }

module.exports = { fileParts, readText, readWithModels, ocrText, anyReader, liveOn, budget, forget, tell, PROVIDERS, ROUTES };
