'use strict';
// The simulator state: one JSON document.
//
// File mode (default, Docker, local): data/db.json, created and seeded on first start. One
// process owns the file, so the state lives in memory and is saved after every change.
//
// Shared mode (hosted demo): used only when a Redis REST endpoint is set (Upstash or Vercel KV:
// UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN, or KV_REST_API_URL and KV_REST_API_TOKEN).
// A host like Vercel runs several short-lived instances, each with its own temporary disk, so a
// file there is not shared: a call made on one instance was "not found" on the next. In shared
// mode every API request loads the state from Redis, and a change is saved only if nobody else
// saved in between (compare-and-set on a version number); otherwise the change runs again on the
// fresh state. Each request gets its own copy of the state, since one instance can serve several
// requests at once. Nothing here needs an npm package: Redis is reached over HTTPS with fetch.
const fs = require('fs');
const path = require('path');
const { AsyncLocalStorage } = require('async_hooks');
const { seed } = require('./seed');
const T = require('./time');

// A fresh copy of the sample data, on the real-time clock unless CLOCK_MODE=simulated.
const fresh = () => seed(new Date(T.nowIso()), { realTime: T.realTimeMode() });

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const FILE = path.join(DATA_DIR, 'db.json');
let db = null;

// ---- shared mode settings
const REDIS_URL = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || '';
const REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || '';
const SHARED = !!(REDIS_URL && REDIS_TOKEN);
// Preview and production keep separate state, so testing a preview never touches the live demo.
const SCOPE = process.env.VERCEL_ENV || 'local';
// The prefix keeps this demo apart from other builds that share the same Redis database.
const PREFIX = process.env.STORE_PREFIX || 'demo:';
const KEY_DB = `${PREFIX}${SCOPE}:db`;
const KEY_VER = `${PREFIX}${SCOPE}:ver`;
// Save only if the version is still the one this request loaded; then bump it.
const CAS = `-- caretaker-cas
local v = redis.call('GET', KEYS[2]) or '0'
if v ~= ARGV[1] then return 0 end
redis.call('SET', KEYS[1], ARGV[2])
redis.call('SET', KEYS[2], tostring(tonumber(v) + 1))
return 1`;
const als = new AsyncLocalStorage();
let cache = null; // { version, json }: this instance's last copy, reused while the version matches

class StoreConflict extends Error {}

async function redis(args) {
  const res = await fetch(REDIS_URL, {
    method: 'POST',
    headers: { authorization: `Bearer ${REDIS_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify(args),
  });
  let body = null;
  try { body = await res.json(); } catch { body = null; }
  if (!res.ok || !body || body.error) throw new Error(`shared store ${res.status}: ${(body && body.error) || 'no response'}`);
  return body.result;
}

// ---- file mode

function load() {
  if (SHARED) return null; // shared mode loads per request
  try {
    if (fs.existsSync(FILE)) db = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch (err) {
    console.warn('data/db.json could not be read, seeding again:', err.message);
    db = null;
  }
  if (!db) { db = fresh(); save(); }
  migrate(db);
  return db;
}

// Files saved before health devices existed get empty lists. State saved on the simulated clock
// moves to real time once (its clock jumps to now), and back when CLOCK_MODE=simulated.
function migrate(d) {
  d.devices = d.devices || [];
  d.readings = d.readings || [];
  d.documents = d.documents || [];
  if (T.realTimeMode() && !d.realTime) { d.realTime = true; d.clock = T.nowIso(); }
  else if (!T.realTimeMode() && d.realTime) delete d.realTime;
  return d;
}

// On the real-time clock, every read sees the time now. The clock never goes back.
function sync(d) {
  if (d && d.realTime) { const now = T.nowIso(); if (!d.clock || now > d.clock) d.clock = now; }
  return d;
}

function save() {
  if (SHARED) return; // shared mode saves with commit()
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 1));
  fs.renameSync(tmp, FILE);
}

// ---- both modes

function get() {
  if (SHARED) {
    const ctx = als.getStore();
    if (!ctx || !ctx.db) throw new Error('Shared store used outside a request');
    return sync(ctx.db);
  }
  return sync(db || load());
}

function reset() {
  if (SHARED) { const ctx = als.getStore(); ctx.db = fresh(); return ctx.db; }
  db = fresh();
  save();
  return db;
}

// Loads the newest state into this request's context (shared mode only).
async function refresh() {
  const ctx = als.getStore();
  const version = await redis(['GET', KEY_VER]);
  if (version !== null && cache && cache.version === version) {
    ctx.db = migrate(JSON.parse(cache.json));
    ctx.version = version;
    return;
  }
  const [json, v] = await redis(['MGET', KEY_DB, KEY_VER]);
  if (json === null) {
    // First use: seed once. If another instance seeds at the same moment, its copy wins.
    const first = JSON.stringify(fresh());
    await redis(['EVAL', CAS, '2', KEY_DB, KEY_VER, '0', first]);
    const [j2, v2] = await redis(['MGET', KEY_DB, KEY_VER]);
    cache = { version: v2, json: j2 };
    ctx.db = migrate(JSON.parse(j2));
    ctx.version = v2;
    return;
  }
  cache = { version: v, json };
  ctx.db = migrate(JSON.parse(json));
  ctx.version = v;
}

// Saves this request's changes. Returns false if another request saved first (shared mode).
async function commit() {
  if (!SHARED) { save(); return true; }
  const ctx = als.getStore();
  const json = JSON.stringify(ctx.db);
  const ok = await redis(['EVAL', CAS, '2', KEY_DB, KEY_VER, String(ctx.version), json]);
  if (Number(ok) !== 1) return false;
  ctx.version = String(Number(ctx.version) + 1);
  cache = { version: ctx.version, json };
  return true;
}

// Express middleware for /api: gives each request its own copy of the shared state.
function middleware() {
  return (req, res, next) => {
    if (!SHARED) return next();
    const ctx = { db: null, version: null };
    als.run(ctx, () => {
      refresh().then(() => next(), (err) => {
        console.error(err);
        res.status(503).json({ error: `Shared store unavailable: ${err.message}` });
      });
    });
  };
}

// Runs a change and saves it, running it again on fresh state if another request saved first.
async function change(fn, tries = 5) {
  for (let i = 0; i < tries; i++) {
    const out = await fn();
    if (await commit()) return out;
    await refresh();
  }
  throw new StoreConflict('Busy, please try again');
}

// ---- live captions on a real call
// What the patient is saying right now (Twilio's partial results), one entry per call. It is kept
// apart from the state above and never saved in it, so a caption cannot change a call, a dose log
// or the flow, and never races a real change. Each entry expires after two minutes.
const PARTIAL_SECONDS = 120;
const partials = new Map();
const keyPartial = (callId) => `${PREFIX}${SCOPE}:partial:${callId}`;
async function setPartial(callId, entry) {
  if (SHARED) { await redis(['SET', keyPartial(callId), JSON.stringify(entry), 'EX', String(PARTIAL_SECONDS)]); return; }
  const now = Date.now();
  for (const [k, v] of partials) if (now - v.stored > PARTIAL_SECONDS * 1000) partials.delete(k);
  partials.set(callId, { ...entry, stored: now });
}
// The entries for these calls, by call id (calls with none are left out).
async function getPartials(callIds) {
  const out = {};
  if (!callIds.length) return out;
  if (SHARED) {
    const vals = await redis(['MGET', ...callIds.map(keyPartial)]);
    callIds.forEach((id, i) => { try { if (vals[i]) out[id] = JSON.parse(vals[i]); } catch { /* a broken entry shows nothing */ } });
    return out;
  }
  for (const id of callIds) {
    const v = partials.get(id);
    if (v && Date.now() - v.stored <= PARTIAL_SECONDS * 1000) out[id] = v;
  }
  return out;
}

// ---- shared voice cache
// A spoken line made by the voice service, kept in the shared store so every server instance can
// play it at once instead of making it again. Never part of the state above. Lines expire after
// 30 days. Without a shared store this does nothing (the voice adapter keeps its own copy).
const VOICE_SECONDS = 30 * 24 * 3600;
const voiceHash = (id) => require('crypto').createHash('sha256').update(id).digest('hex').slice(0, 40);
const keyVoice = (id) => `${PREFIX}voice:${voiceHash(id)}`;
async function getVoice(id) {
  if (!SHARED) return null;
  try { const v = await redis(['GET', keyVoice(id)]); return v ? JSON.parse(v) : null; } catch { return null; }
}
// The same line by its key alone (see sarvam.voiceKey), for the audio link Twilio plays.
async function getVoiceByKey(key) {
  if (!SHARED || !/^[0-9a-f]{40}$/.test(String(key))) return null;
  try { const v = await redis(['GET', `${PREFIX}voice:${key}`]); return v ? JSON.parse(v) : null; } catch { return null; }
}
async function setVoice(id, value) {
  if (!SHARED) return;
  try { await redis(['SET', keyVoice(id), JSON.stringify(value), 'EX', String(VOICE_SECONDS)]); } catch { /* a cache miss next time, nothing more */ }
}

// ---- photos
// A photo of a prescription sheet or a medicine pack is kept apart from the state above, one entry
// per photo under a random key. The state is loaded and saved whole on every request, so a photo
// inside it would travel with every call reply; kept apart, the state stays small however many
// photos are waiting. A photo is deleted when its job is done (see app.js) and in any case
// expires after seven days. In file mode photos live in data/photos, or in memory if that
// folder cannot be written.
const PHOTO_SECONDS = 7 * 24 * 3600;
const photos = new Map();
const PHOTO_DIR = path.join(DATA_DIR, 'photos');
const photoKeyOk = (key) => /^[0-9a-f-]{36}$/.test(String(key));
const keyPhoto = (key) => `${PREFIX}${SCOPE}:photo:${key}`;
async function setPhoto(key, dataUrl) {
  if (!photoKeyOk(key)) throw new Error('bad photo key');
  if (SHARED) { await redis(['SET', keyPhoto(key), dataUrl, 'EX', String(PHOTO_SECONDS)]); return; }
  photos.set(key, dataUrl);
  try { fs.mkdirSync(PHOTO_DIR, { recursive: true }); fs.writeFileSync(path.join(PHOTO_DIR, `${key}.txt`), dataUrl); } catch { /* kept in memory only */ }
}
async function getPhoto(key) {
  if (!photoKeyOk(key)) return null;
  if (SHARED) { try { return (await redis(['GET', keyPhoto(key)])) || null; } catch { return null; } }
  if (photos.has(key)) return photos.get(key);
  try { return fs.readFileSync(path.join(PHOTO_DIR, `${key}.txt`), 'utf8'); } catch { return null; }
}
async function delPhoto(key) {
  if (!photoKeyOk(key)) return;
  if (SHARED) { try { await redis(['DEL', keyPhoto(key)]); } catch { /* it expires by itself */ } return; }
  photos.delete(key);
  try { fs.rmSync(path.join(PHOTO_DIR, `${key}.txt`), { force: true }); } catch { /* nothing to delete */ }
}

// ---- documents
// A lab report or another paper a patient wants kept for the next doctor visit. It is kept the same
// way as a photo, apart from the state and under a random key, for much longer (180 days unless
// DOCUMENT_DAYS says otherwise). A report is larger than a photo, and a Redis REST request has a
// size limit, so in shared mode a document is kept in parts with the number of parts beside them.
const DOC_SECONDS = Math.max(1, Number(process.env.DOCUMENT_DAYS) || 180) * 24 * 3600;
const DOC_PART = 800000;
const docs = new Map();
const DOC_DIR = path.join(DATA_DIR, 'documents');
const keyDoc = (key, part) => `${PREFIX}${SCOPE}:doc:${key}:${part}`;
async function setDoc(key, dataUrl) {
  if (!photoKeyOk(key)) throw new Error('bad document key');
  if (SHARED) {
    const parts = [];
    for (let i = 0; i < dataUrl.length; i += DOC_PART) parts.push(dataUrl.slice(i, i + DOC_PART));
    await Promise.all(parts.map((part, n) => redis(['SET', keyDoc(key, n), part, 'EX', String(DOC_SECONDS)])));
    // The count is written last: a document with a count has every part.
    await redis(['SET', keyDoc(key, 'parts'), String(parts.length), 'EX', String(DOC_SECONDS)]);
    return;
  }
  docs.set(key, dataUrl);
  try { fs.mkdirSync(DOC_DIR, { recursive: true }); fs.writeFileSync(path.join(DOC_DIR, `${key}.txt`), dataUrl); } catch { /* kept in memory only */ }
}
async function getDoc(key) {
  if (!photoKeyOk(key)) return null;
  if (SHARED) {
    try {
      const count = Number(await redis(['GET', keyDoc(key, 'parts')]));
      if (!(count >= 1 && count <= 20)) return null;
      const parts = await redis(['MGET', ...Array.from({ length: count }, (_, n) => keyDoc(key, n))]);
      return parts.every((x) => typeof x === 'string') ? parts.join('') : null;
    } catch { return null; }
  }
  if (docs.has(key)) return docs.get(key);
  try { return fs.readFileSync(path.join(DOC_DIR, `${key}.txt`), 'utf8'); } catch { return null; }
}
async function delDoc(key) {
  if (!photoKeyOk(key)) return;
  if (SHARED) {
    try {
      const count = Math.min(20, Number(await redis(['GET', keyDoc(key, 'parts')])) || 0);
      await redis(['DEL', keyDoc(key, 'parts'), ...Array.from({ length: count }, (_, n) => keyDoc(key, n))]);
    } catch { /* it expires by itself */ }
    return;
  }
  docs.delete(key);
  try { fs.rmSync(path.join(DOC_DIR, `${key}.txt`), { force: true }); } catch { /* nothing to delete */ }
}

module.exports = { load, save, reset, get, refresh, commit, change, middleware, migrate, setPartial, getPartials, getVoice, getVoiceByKey, setVoice, setPhoto, getPhoto, delPhoto,
  setDoc, getDoc, delDoc, SHARED, StoreConflict, FILE, KEY_DB, KEY_VER };
