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
const M = require('./model');
const { seal, open } = require('./sealed');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const FILE = path.join(DATA_DIR, 'db.json');
let db = null;

// ---- shared mode settings
const REDIS_URL = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || '';
const REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || '';
const SHARED = !!(REDIS_URL && REDIS_TOKEN);
// Preview and production keep separate state, so testing a preview never touches the live demo.
// STORE_PREFIX keeps this build's state apart from other builds sharing the same Redis database.
const SCOPE = process.env.VERCEL_ENV || 'local';
const PREFIX = process.env.STORE_PREFIX || 'research:';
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
  let plain = 0;
  try {
    if (fs.existsSync(FILE)) {
      db = JSON.parse(fs.readFileSync(FILE, 'utf8'));
      plain = open(db); // throws if a field was tampered with or sealed with another key
    }
  } catch (err) {
    if (err instanceof SyntaxError) {
      console.warn('data/db.json could not be read, seeding again:', err.message);
      db = null;
    } else throw err;
  }
  if (!db) { db = seed(); save(); }
  migrate(db);
  // Records saved before encryption are read as they are, then saved again encrypted.
  if (plain) save();
  return db;
}

// Files saved by older versions get the fields this version expects.
function migrate(d) {
  d.devices = d.devices || [];
  d.readings = d.readings || [];
  d.doseEvents = d.doseEvents || [];
  d.hospital = d.hospital || { name: 'Sample City Hospital' };
  for (const p of d.patients) {
    if (!p.sharing) {
      p.sharing = p.shareWithFamily && p.family && p.family.name
        ? [{ id: M.nextId(d, 'share'), name: p.family.name, relation: p.family.relation || '', contact: p.family.phone || '', addedAt: p.createdAt, addedBy: 'patient', revokedAt: null }]
        : [];
    }
    M.syncSharing(p);
    p.study = M.studyOf(p);
  }
  for (const l of d.doseLogs) l.source = l.source || M.SELF_REPORTED;
  return d;
}

function save() {
  if (SHARED) return; // shared mode saves with commit()
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(seal(db), null, 1));
  fs.renameSync(tmp, FILE);
}

// ---- both modes

function get() {
  if (SHARED) {
    const ctx = als.getStore();
    if (!ctx || !ctx.db) throw new Error('Shared store used outside a request');
    return ctx.db;
  }
  return db || load();
}

function reset() {
  if (SHARED) { const ctx = als.getStore(); ctx.db = seed(); return ctx.db; }
  db = seed();
  save();
  return db;
}

// Loads the newest state into this request's context (shared mode only).
async function refresh() {
  const ctx = als.getStore();
  const version = await redis(['GET', KEY_VER]);
  if (version !== null && cache && cache.version === version) {
    ctx.db = migrate(cache.open());
    ctx.version = version;
    return;
  }
  const [json, v] = await redis(['MGET', KEY_DB, KEY_VER]);
  if (json === null) {
    // First use: seed once. If another instance seeds at the same moment, its copy wins.
    const fresh = JSON.stringify(seal(seed()));
    await redis(['EVAL', CAS, '2', KEY_DB, KEY_VER, '0', fresh]);
    const [j2, v2] = await redis(['MGET', KEY_DB, KEY_VER]);
    cache = cached(v2, j2);
    ctx.db = migrate(cache.open());
    ctx.version = v2;
    return;
  }
  cache = cached(v, json);
  ctx.db = migrate(cache.open());
  ctx.version = v;
  // Records saved before encryption are read as they are, then saved again encrypted.
  if (cache.plain) await commit();
}

// This instance's last copy of the shared state, kept decrypted so a request whose version
// matches skips both the download and the decryption.
function cached(version, json) {
  const parsed = JSON.parse(json);
  const plain = open(parsed);
  const clear = JSON.stringify(parsed);
  return { version, plain, open: () => JSON.parse(clear) };
}

// Saves this request's changes. Returns false if another request saved first (shared mode).
async function commit() {
  if (!SHARED) { save(); return true; }
  const ctx = als.getStore();
  const clear = JSON.stringify(ctx.db);
  const ok = await redis(['EVAL', CAS, '2', KEY_DB, KEY_VER, String(ctx.version), JSON.stringify(seal(ctx.db))]);
  if (Number(ok) !== 1) return false;
  ctx.version = String(Number(ctx.version) + 1);
  cache = { version: ctx.version, plain: 0, open: () => JSON.parse(clear) };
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

module.exports = { load, save, reset, get, refresh, commit, change, middleware, migrate, SHARED, StoreConflict, FILE, KEY_DB, KEY_VER };
