'use strict';
// Phone mode: one call turn spoken on a real phone, with the same voice as live browser calls.
// Fixed lines play the recorded .mp3, other lines play Sarvam's natural voice, and Twilio's own
// voice speaks a line whenever Sarvam is not set or fails, so the call never goes silent.
// Every Twilio webhook is checked against Twilio's signature, so nobody else can answer for a patient.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { has } = require('./keys');
const sarvam = require('./sarvam');

const AUDIO_DIR = path.join(__dirname, '..', '..', 'public', 'audio');
const TTS_WAIT_MS = 4000;

const base = () => String(process.env.PUBLIC_URL || '').replace(/\/$/, '');
function esc(s) { return String(s).replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c])); }

// Twilio's request signature: HMAC-SHA1 of the full URL followed by the sorted POST fields.
function signature(url, params = {}) {
  const data = url + Object.keys(params).sort().map((k) => k + params[k]).join('');
  return crypto.createHmac('sha1', process.env.TWILIO_AUTH_TOKEN || '').update(data, 'utf8').digest('base64');
}

function validRequest(req) {
  if (!has('TWILIO_AUTH_TOKEN', 'PUBLIC_URL')) return false;
  const given = Buffer.from(String(req.get('x-twilio-signature') || ''));
  const expected = Buffer.from(signature(base() + req.originalUrl, req.method === 'POST' ? req.body || {} : {}));
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

// A short token in each audio link, so only Twilio, given the link, can fetch a line.
function lineToken(callId, seq, i) {
  return crypto.createHmac('sha256', process.env.TWILIO_AUTH_TOKEN || '').update(`${callId}:${seq}:${i}`).digest('hex').slice(0, 24);
}
function validLineToken(callId, seq, i, token) {
  const a = Buffer.from(String(token || ''));
  const b = Buffer.from(lineToken(callId, seq, i));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function clipUrl(line) {
  if (!line.fixed || !line.lineId || !/^[a-z]{2}$/.test(line.lang || '')) return null;
  return fs.existsSync(path.join(AUDIO_DIR, line.lang, `${line.lineId}.mp3`)) ? `${base()}/audio/${line.lang}/${line.lineId}.mp3` : null;
}

const within = (promise, ms) => Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error('voice service too slow')), ms))]);

// TwiML verbs for every line of the call's current turn. The natural voice is made before the
// reply goes to Twilio, so a voice error is known now and that line falls back to Twilio's voice.
async function turnVerbs(call, langInfo, { waitMs = TTS_WAIT_MS } = {}) {
  const lines = call.turn ? call.turn.say : [];
  let fellBack = null;
  const twilioSay = (l) => `<Say voice="${esc(langInfo.twilioVoice || 'alice')}" language="${esc(langInfo.speechCode)}">${esc(l.text)}</Say>`;
  const verbs = await Promise.all(lines.map(async (l, i) => {
    const clip = clipUrl(l);
    if (clip) return `<Play>${esc(clip)}</Play>`;
    if (!has('SARVAM_API_KEY')) return twilioSay(l);
    try {
      await within(sarvam.tts(l.text, langInfo.speechCode), waitMs);
      const q = `callId=${encodeURIComponent(call.id)}&seq=${call.turn.seq}&i=${i}&t=${lineToken(call.id, call.turn.seq, i)}`;
      return `<Play>${esc(`${base()}/api/twilio/audio?${q}`)}</Play>`;
    } catch (err) {
      fellBack = err.message;
      return twilioSay(l);
    }
  }));
  return { verbs: verbs.join(''), fellBack };
}

// The mp3 for one line of the current turn, for Twilio's <Play>.
async function lineAudio(call, langInfo, { seq, i, t }) {
  if (!call.turn || String(call.turn.seq) !== String(seq)) return null;
  if (!validLineToken(call.id, call.turn.seq, Number(i), t)) return null;
  const line = call.turn.say[Number(i)];
  if (!line) return null;
  const out = await sarvam.tts(line.text, langInfo.speechCode);
  return Buffer.from(out.audio, 'base64');
}

module.exports = { signature, validRequest, lineToken, validLineToken, turnVerbs, lineAudio };
