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

module.exports = { load, save, reset, get, refresh, commit, change, middleware, migrate, setPartial, getPartials, getVoice, getVoiceByKey, setVoice, SHARED, StoreConflict, FILE, KEY_DB, KEY_VER };
