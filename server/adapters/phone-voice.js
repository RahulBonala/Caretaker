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
const { style } = require('../script/dose-call');

const AUDIO_DIR = path.join(__dirname, '..', '..', 'public', 'audio');
const TTS_WAIT_MS = 4000;

// PUBLIC_URL as pasted into a host can carry a space, quote or line break: trim it all away.
function publicBase() {
  const raw = String(process.env.PUBLIC_URL || '').replace(/[\s"'`]+/g, '').replace(/\/+$/, '');
  if (!raw) return '';
  const u = new URL(raw); // throws on a malformed address
  if (u.protocol !== 'https:' && u.hostname !== 'localhost' && u.hostname !== '127.0.0.1') throw new Error('PUBLIC_URL must start with https://');
  return `${u.protocol}//${u.host}${u.pathname.replace(/\/+$/, '')}`;
}
const base = () => publicBase();

// A per-call token in every webhook address we give Twilio. Twilio does not always sign the
// request for the call script (seen on a trial: no X-Twilio-Signature header), so a webhook is
// accepted when it is signed OR carries the token for its call. Both need our auth token.
function callToken(callId) {
  return crypto.createHmac('sha256', process.env.TWILIO_AUTH_TOKEN || '').update(`webhook:${callId}`).digest('hex').slice(0, 32);
}
function esc(s) { return String(s).replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c])); }

// Twilio's request signature: HMAC-SHA1 of the full URL followed by the sorted POST fields.
function signature(url, params = {}) {
  const data = url + Object.keys(params).sort().map((k) => k + params[k]).join('');
  return crypto.createHmac('sha1', process.env.TWILIO_AUTH_TOKEN || '').update(data, 'utf8').digest('base64');
}

// The same signature from the raw form body, keeping repeated fields (Twilio signs each value).
function signatureFromPairs(url, pairs) {
  const data = url + [...pairs].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0)).map(([k, v]) => k + v).join('');
  return crypto.createHmac('sha1', process.env.TWILIO_AUTH_TOKEN || '').update(data, 'utf8').digest('base64');
}

const same = (a, b) => { const x = Buffer.from(String(a)); const y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

// Checks the signature against the address Twilio was given (PUBLIC_URL) and the address the
// request arrived on, with the parsed and the raw form fields. Every check needs our auth token.
// Returns why a request was refused, never a value from it.
function checkRequest(req) {
  if (!has('TWILIO_AUTH_TOKEN', 'PUBLIC_URL')) return { ok: false, why: 'keys not set' };
  const given = String(req.get('x-twilio-signature') || '');
  const callId = String((req.query && req.query.callId) || '');
  const tokenOk = !!callId && !!req.query.t && same(String(req.query.t), callToken(callId));
  if (given) {
    const host = req.get('x-forwarded-host') || req.get('host');
    const urls = [...new Set([base() + req.originalUrl, host ? `https://${host}${req.originalUrl}` : null].filter(Boolean))];
    const post = req.method === 'POST';
    const pairs = post && typeof req.rawBody === 'string' ? [...new URLSearchParams(req.rawBody)] : null;
    for (const url of urls) {
      if (same(given, signature(url, post ? req.body || {} : {}))) return { ok: true, by: 'signature' };
      if (pairs && same(given, signatureFromPairs(url, pairs))) return { ok: true, by: 'signature' };
    }
    if (tokenOk) return { ok: true, by: 'call token (signature did not match)' };
    return { ok: false, why: 'signature mismatch', fields: Object.keys(post ? req.body || {} : {}).sort().join(','), hosts: urls.map((u) => new URL(u).host).join(',') };
  }
  if (tokenOk) return { ok: true, by: 'call token (no signature header)' };
  return { ok: false, why: 'no signature header and no valid call token', headers: Object.keys(req.headers || {}).sort().join(',') };
}
function validRequest(req) { return checkRequest(req).ok; }

// A short token in each audio link, so only Twilio, given the link, can fetch a line.
function lineToken(callId, seq, i) {
  return crypto.createHmac('sha256', process.env.TWILIO_AUTH_TOKEN || '').update(`${callId}:${seq}:${i}`).digest('hex').slice(0, 24);
}
// The same for a line's own address: only a link this server gave out plays.
function voiceToken(key) {
  return crypto.createHmac('sha256', process.env.TWILIO_AUTH_TOKEN || '').update(`voice:${key}`).digest('hex').slice(0, 24);
}
function validVoiceToken(key, token) {
  const a = Buffer.from(String(token || ''));
  const b = Buffer.from(voiceToken(key));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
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
// Voice style (server/script/dose-call.js): slightly slow, no dead air between lines, and a question
// asked again after silence is slower still. A slow line never plays a recorded clip.
const paceOf = (l) => (l.slow ? style.slowPace : style.pace);
function sayVerb(l, langInfo) {
  const rate = `${Math.round(paceOf(l) * 100)}%`;
  return `<Say voice="${esc(langInfo.twilioVoice || 'alice')}" language="${esc(langInfo.speechCode)}"><prosody rate="${rate}">${esc(l.text)}</prosody></Say>`;
}
// Twilio pauses in whole seconds only, so no pause verb unless the style asks for one.
const PAUSE = () => (style.pauseSeconds >= 1 ? `<Pause length="${Math.round(style.pauseSeconds)}"/>` : '');

async function turnVerbs(call, langInfo, { waitMs = TTS_WAIT_MS } = {}) {
  const lines = call.turn ? call.turn.say : [];
  let fellBack = null;
  const twilioSay = (l) => sayVerb(l, langInfo);
  const verbs = await Promise.all(lines.map(async (l, i) => {
    const clip = l.slow ? null : clipUrl(l);
    if (clip) return `<Play>${esc(clip)}</Play>`;
    if (!has('SARVAM_API_KEY')) return twilioSay(l);
    try {
      const out = await within(sarvam.tts(l.text, langInfo.speechCode, { pace: paceOf(l) }), waitMs);
      // The line's own address (no call state to load), which Twilio and the CDN may keep.
      const key = sarvam.voiceKey(l.text, langInfo.speechCode, { pace: paceOf(l) });
      sarvam.keep(key, out);
      return `<Play>${esc(`${base()}/api/twilio/line/${key}.mp3?t=${voiceToken(key)}`)}</Play>`;
    } catch (err) {
      fellBack = err.message;
      return twilioSay(l);
    }
  }));
  return { verbs: verbs.join(PAUSE()), fellBack };
}

// The mp3 for a line's own address, or null. Never loads the call state.
async function voiceLine(key, token) {
  if (!/^[0-9a-f]{40}$/.test(String(key)) || !validVoiceToken(key, token)) return null;
  const out = await sarvam.byVoiceKey(key);
  return out && out.audio ? Buffer.from(out.audio, 'base64') : null;
}

// The mp3 for one line of the current turn, for Twilio's <Play> (links given out before the
// line addresses above; kept so a call in progress during an update still plays).
async function lineAudio(call, langInfo, { seq, i, t }) {
  if (!call.turn || String(call.turn.seq) !== String(seq)) return null;
  if (!validLineToken(call.id, call.turn.seq, Number(i), t)) return null;
  const line = call.turn.say[Number(i)];
  if (!line) return null;
  const out = await sarvam.tts(line.text, langInfo.speechCode, { pace: paceOf(line) });
  return Buffer.from(out.audio, 'base64');
}

module.exports = { sayVerb, PAUSE, publicBase, callToken, signature, signatureFromPairs, checkRequest, validRequest, lineToken, validLineToken, turnVerbs, lineAudio, voiceLine, voiceToken };
