'use strict';
// Sarvam AI text to speech and speech to text for Indian languages. Runs only with SARVAM_API_KEY.
const crypto = require('crypto');
const { has, KeyNotSet } = require('./keys');
const BASE = 'https://api.sarvam.ai';

// Each line is made once per language and kept, so repeated lines cost nothing and start faster.
const cache = new Map();
const CACHE_MAX = 300;

// Everything that changes the sound of a line: the model, the speaker, the pace, the language, the words.
function voiceParts(text, speechCode, opts = {}) {
  const model = process.env.SARVAM_TTS_MODEL || 'bulbul:v3';
  const speaker = (process.env.SARVAM_SPEAKER || '').trim().toLowerCase() || undefined;
  const pace = Number(process.env.SARVAM_PACE) || Number(opts.pace) || undefined;
  return { model, speaker, pace, id: `${model}|${speaker || ''}|${pace || ''}|${speechCode}|${text}` };
}
// A line's own address: the same words in the same voice always have the same key, so Twilio and
// the CDN can keep the sound, and a call never waits for it twice.
const keyOfId = (id) => crypto.createHash('sha256').update(id).digest('hex').slice(0, 40);
const voiceKey = (text, speechCode, opts) => keyOfId(voiceParts(text, speechCode, opts).id);
const byKey = new Map();
function keep(key, out) {
  if (byKey.size >= CACHE_MAX) byKey.delete(byKey.keys().next().value);
  byKey.set(key, out);
}
// The sound for a key: this instance's copy, else the shared store's. Null when it is not made yet.
async function byVoiceKey(key) {
  if (byKey.has(key)) return byKey.get(key);
  const shared = await require('../store').getVoiceByKey(key);
  if (shared && shared.audio) { keep(key, shared); return shared; }
  return null;
}

async function tts(text, speechCode, opts = {}) {
  if (!has('SARVAM_API_KEY')) throw new KeyNotSet('SARVAM_API_KEY');
  const { model, speaker, pace, id } = voiceParts(text, speechCode, opts);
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

module.exports = { tts, stt, voiceKey, keep, byVoiceKey };
