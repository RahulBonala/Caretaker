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
  // Made before by any server instance: no wait for the voice service.
  const shared = await require('../store').getVoice(id);
  if (shared && shared.audio) { remember(id, shared); return shared; }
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
  remember(id, out);
  await require('../store').setVoice(id, out);
  return out;
}
function remember(id, out) {
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
  cache.set(id, out);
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

module.exports = { tts, stt };
