'use strict';
// Sarvam AI text to speech and speech to text for Indian languages. Runs only with SARVAM_API_KEY.
const { has, KeyNotSet } = require('./keys');
const BASE = 'https://api.sarvam.ai';

// Each line is made once per language and kept, so repeated lines cost nothing and start faster.
const cache = new Map();
const CACHE_MAX = 300;

async function tts(text, speechCode, opts = {}) {
  if (!has('SARVAM_API_KEY')) throw new KeyNotSet('SARVAM_API_KEY');
  const model = process.env.SARVAM_TTS_MODEL || 'bulbul:v3';
  const speaker = (process.env.SARVAM_SPEAKER || '').trim().toLowerCase() || undefined;
  const pace = Number(process.env.SARVAM_PACE) || Number(opts.pace) || undefined;
  const id = `${model}|${speaker || ''}|${pace || ''}|${speechCode}|${text}`;
  if (cache.has(id)) return cache.get(id);
  const res = await fetch(`${BASE}/text-to-speech`, {
    method: 'POST',
    headers: { 'api-subscription-key': process.env.SARVAM_API_KEY, 'content-type': 'application/json' },
    body: JSON.stringify({ text, language_code: speechCode, model, speaker, pace, output_audio_codec: 'mp3', enable_preprocessing: true }),
  });
  if (!res.ok) throw new Error(`Sarvam TTS failed with ${res.status}`);
  const json = await res.json();
  const parts = (json.audios || []).map((a) => Buffer.from(a, 'base64'));
  if (!parts.length) throw new Error('Sarvam TTS returned no audio');
  const out = { audio: Buffer.concat(parts).toString('base64'), mime: 'audio/mpeg' };
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
  cache.set(id, out);
  return out;
}

async function stt(buffer, mime, speechCode) {
  if (!has('SARVAM_API_KEY')) throw new KeyNotSet('SARVAM_API_KEY');
  const form = new FormData();
  form.append('file', new Blob([buffer], { type: mime || 'audio/webm' }), 'reply.webm');
  form.append('language_code', speechCode);
  form.append('model', process.env.SARVAM_STT_MODEL || 'saarika:v2');
  const res = await fetch(`${BASE}/speech-to-text`, { method: 'POST', headers: { 'api-subscription-key': process.env.SARVAM_API_KEY }, body: form });
  if (!res.ok) throw new Error(`Sarvam STT failed with ${res.status}`);
  const json = await res.json();
  return { text: json.transcript || '', confidence: null, languageCode: json.language_code || null };
}

// Reads a prescription photo or PDF with Sarvam Document AI (Sarvam Vision), a job based API:
// POST /doc-ai/v1/job/parse (multipart: file, language, output_format, content_type), then
// GET /doc-ai/v1/job/{job_id}/status until a terminal status, then GET /doc-ai/v1/job/{job_id}/results.
// Docs: https://docs.sarvam.ai/api-reference/doc-ai/job/parse and .../doc-ai/job/status
const DOC_TERMINAL = ['completed', 'partially_completed', 'failed', 'rejected'];
const DOC_TYPES = ['application/pdf', 'image/png', 'image/jpeg'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The text of every block, page by page, in reading order.
function docText(results) {
  const docs = (results && results.documents) || [];
  const lines = [];
  for (const d of docs) {
    for (const page of d.pages || []) {
      const blocks = [...(page.blocks || [])].sort((a, b) => (a.reading_order ?? 0) - (b.reading_order ?? 0));
      for (const b of blocks) if (b && typeof b.text === 'string' && b.text.trim()) lines.push(b.text.trim());
    }
  }
  return lines.join('\n');
}

async function readDocument(buffer, mime, filename, { fetchImpl = fetch, pollMs = 2000, timeoutMs } = {}) {
  if (!has('SARVAM_API_KEY')) throw new KeyNotSet('SARVAM_API_KEY');
  const type = String(mime || '').split(';')[0].trim().toLowerCase();
  if (!DOC_TYPES.includes(type)) throw Object.assign(new Error('Upload a PDF, PNG or JPG file'), { userError: true });
  const key = process.env.SARVAM_API_KEY;
  const limit = timeoutMs || Number(process.env.SARVAM_DOC_TIMEOUT_MS) || 50000;
  const form = new FormData();
  form.append('file', new Blob([buffer], { type }), filename || (type === 'application/pdf' ? 'prescription.pdf' : 'prescription.jpg'));
  form.append('language', process.env.SARVAM_DOC_LANGUAGE || 'en-IN');
  form.append('output_format', 'json');
  // Prescriptions are often part printed, part handwritten.
  form.append('content_type', 'mixed');
  const sub = await fetchImpl(`${BASE}/doc-ai/v1/job/parse`, { method: 'POST', headers: { 'api-subscription-key': key }, body: form });
  if (!sub.ok) throw new Error(`Sarvam document read failed with ${sub.status}`);
  const job = await sub.json();
  if (!job || !job.job_id) throw new Error('Sarvam document read gave no job id');
  const started = Date.now();
  let status = job.status;
  while (!DOC_TERMINAL.includes(status)) {
    if (Date.now() - started > limit) throw new Error('Sarvam is still reading the document. Try again, or type the prescription.');
    await sleep(pollMs);
    const st = await fetchImpl(`${BASE}/doc-ai/v1/job/${encodeURIComponent(job.job_id)}/status`, { headers: { 'api-subscription-key': key } });
    if (!st.ok) throw new Error(`Sarvam document status failed with ${st.status}`);
    status = (await st.json()).status;
  }
  if (status === 'failed' || status === 'rejected') throw new Error(`Sarvam could not read the document (${status})`);
  const res = await fetchImpl(`${BASE}/doc-ai/v1/job/${encodeURIComponent(job.job_id)}/results`, { headers: { 'api-subscription-key': key } });
  if (!res.ok) throw new Error(`Sarvam document results failed with ${res.status}`);
  return { text: docText(await res.json()), jobId: job.job_id, status, source: 'sarvam' };
}

module.exports = { tts, stt, readDocument, docText, DOC_TYPES };
