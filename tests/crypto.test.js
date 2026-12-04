'use strict';
// Encryption at rest: round trip, tamper detection, wrong key, fail fast on missing keys,
// pseudonymous IDs, old plain records re-saved encrypted, and the Redis key prefix.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { fork, spawnSync } = require('child_process');
const { randomBytes } = require('node:crypto');
const { fakeRedis } = require('./support/fake-redis');

const ROOT = path.join(__dirname, '..');
const CRYPTO = path.join(ROOT, 'server', 'crypto.js');
const newKey = () => randomBytes(32).toString('base64');

// Loads server/crypto.js afresh with the given keys, then puts the environment back.
function cryptoWith(env) {
  const saved = { DATA_ENC_KEY: process.env.DATA_ENC_KEY, ID_HASH_KEY: process.env.ID_HASH_KEY };
  Object.assign(process.env, env);
  delete require.cache[require.resolve(CRYPTO)];
  try { return require(CRYPTO); } finally {
    Object.assign(process.env, saved);
    delete require.cache[require.resolve(CRYPTO)];
  }
}

test('encrypt and decrypt round trip, with a fresh IV each time', () => {
  const c = cryptoWith({});
  for (const text of ['Lakshmi Devi', '+91 90000 00001', 'Amoxiclav', 'వేసుకున్నాను', '', 'a:b:c']) {
    const blob = c.encrypt(text);
    assert.ok(c.isEncrypted(blob));
    assert.ok(!blob.includes(text) || text === '');
    assert.equal(c.decrypt(blob), text);
  }
  assert.notEqual(c.encrypt('same'), c.encrypt('same'));
});

test('a changed tag or ciphertext throws instead of returning wrong text', () => {
  const c = cryptoWith({});
  const [v, iv, tag, ct] = c.encrypt('Amoxiclav 625 mg').split(':');
  const flip = (b64) => { const b = Buffer.from(b64, 'base64'); b[0] ^= 1; return b.toString('base64'); };
  assert.throws(() => c.decrypt([v, iv, flip(tag), ct].join(':')));
  assert.throws(() => c.decrypt([v, iv, tag, flip(ct)].join(':')));
  assert.throws(() => c.decrypt(['v2', iv, tag, ct].join(':')), /Unknown ciphertext format/);
});

test('text sealed with one key cannot be opened with another', () => {
  const a = cryptoWith({ DATA_ENC_KEY: newKey() });
  const b = cryptoWith({ DATA_ENC_KEY: newKey() });
  assert.throws(() => b.decrypt(a.encrypt('Lakshmi Devi')));
});

test('missing or wrong-length keys fail fast, and the server will not start', () => {
  assert.throws(() => cryptoWith({ DATA_ENC_KEY: '' }), /DATA_ENC_KEY must be 32 bytes/);
  assert.throws(() => cryptoWith({ ID_HASH_KEY: randomBytes(16).toString('base64') }), /ID_HASH_KEY must be 32 bytes/);
  const env = { ...process.env, PORT: '0', DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'ct-nokey-')) };
  delete env.DATA_ENC_KEY;
  const run = spawnSync(process.execPath, [path.join(ROOT, 'server', 'index.js')], { env, encoding: 'utf8', timeout: 10000 });
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /DATA_ENC_KEY must be 32 bytes/);
});

test('pseudoId is stable, 16 hex characters, and depends on the key', () => {
  const a = cryptoWith({ ID_HASH_KEY: newKey() });
  const b = cryptoWith({ ID_HASH_KEY: newKey() });
  assert.match(a.pseudoId('pat_1'), /^[0-9a-f]{16}$/);
  assert.equal(a.pseudoId('pat_1'), a.pseudoId('pat_1'));
  assert.notEqual(a.pseudoId('pat_1'), a.pseudoId('pat_2'));
  assert.notEqual(a.pseudoId('pat_1'), b.pseudoId('pat_1'));
});

// Runs a snippet in a child process with its own data folder, so the store module loads fresh.
function inChild(dataDir, code) {
  const run = spawnSync(process.execPath, ['-e', code], { cwd: ROOT, env: { ...process.env, DATA_DIR: dataDir }, encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  return run.stdout;
}

test('personal fields are encrypted in the saved file, and old plain records are read then re-saved encrypted', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-seal-'));
  const file = path.join(dir, 'db.json');
  // A fresh start writes the seed sealed.
  inChild(dir, "require('./server/store').load()");
  const sealed = fs.readFileSync(file, 'utf8');
  for (const word of ['Lakshmi', '+91 90000', 'Amoxiclav', 'Lives alone', 'వేసుకున్నాను']) assert.ok(!sealed.includes(word), `${word} is in the file`);
  const raw = JSON.parse(sealed);
  assert.ok(raw.patients[0].name.startsWith('v1:'));
  assert.ok(raw.prescriptions[0].medicine.startsWith('v1:'));
  assert.equal(raw.patients[0].lang, 'te', 'non-personal fields stay readable');

  // Turn the file back into a plain one, as an older version saved it.
  const plain = JSON.parse(inChild(dir, "process.stdout.write(JSON.stringify(require('./server/store').load()))"));
  fs.writeFileSync(file, JSON.stringify(plain));
  assert.ok(fs.readFileSync(file, 'utf8').includes('Lakshmi'));
  const names = inChild(dir, "process.stdout.write(require('./server/store').load().patients.map((p) => p.name).join(','))");
  assert.equal(names, 'Lakshmi Devi,Arjun,Meena', 'plain records are read');
  assert.ok(!fs.readFileSync(file, 'utf8').includes('Lakshmi'), 'and saved again encrypted');
});

test('a tampered field in the saved file stops the load instead of serving wrong data', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-tamper-'));
  const file = path.join(dir, 'db.json');
  inChild(dir, "require('./server/store').load()");
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const [v, iv, tag, ct] = raw.patients[0].name.split(':');
  raw.patients[0].name = [v, iv, tag, Buffer.from('Someone else').toString('base64')].join(':');
  fs.writeFileSync(file, JSON.stringify(raw));
  const run = spawnSync(process.execPath, ['-e', "require('./server/store').load()"], { cwd: ROOT, env: { ...process.env, DATA_DIR: dir }, encoding: 'utf8' });
  assert.notEqual(run.status, 0);
});

test('a file sealed with another key does not load', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-wrongkey-'));
  inChild(dir, "require('./server/store').load()");
  const run = spawnSync(process.execPath, ['-e', "require('./server/store').load()"],
    { cwd: ROOT, env: { ...process.env, DATA_DIR: dir, DATA_ENC_KEY: newKey() }, encoding: 'utf8' });
  assert.notEqual(run.status, 0);
});

// The shared store: keys carry STORE_PREFIX (default research:) and the stored JSON is sealed.
function startInstance(env) {
  const clean = { ...process.env };
  for (const k of ['UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN', 'KV_REST_API_URL', 'KV_REST_API_TOKEN', 'VERCEL_ENV', 'STORE_PREFIX']) delete clean[k];
  const child = fork(path.join(__dirname, 'support', 'instance.js'), [], {
    env: { ...clean, DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'ct-inst-')), ...env }, stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
  return new Promise((resolve, reject) => {
    child.once('message', (m) => resolve({ child, base: `http://127.0.0.1:${m.port}` }));
    child.once('error', reject);
  });
}

test('Redis keys use STORE_PREFIX, default research:, and hold sealed data', async () => {
  const fake = fakeRedis('tok');
  await new Promise((r) => fake.server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${fake.server.address().port}`;
  const a = await startInstance({ UPSTASH_REDIS_REST_URL: url, UPSTASH_REDIS_REST_TOKEN: 'tok' });
  const b = await startInstance({ UPSTASH_REDIS_REST_URL: url, UPSTASH_REDIS_REST_TOKEN: 'tok', STORE_PREFIX: 'study2:' });
  try {
    const r = await fetch(`${a.base}/api/patients`);
    assert.equal(r.status, 200);
    assert.ok((await r.json()).some((p) => p.name === 'Lakshmi Devi'));
    assert.ok(fake.data.has('research:local:db'));
    assert.ok(!fake.data.get('research:local:db').includes('Lakshmi'));
    await fetch(`${b.base}/api/patients`);
    assert.ok(fake.data.has('study2:local:db'));
    assert.ok(![...fake.data.keys()].some((k) => k.startsWith('caretaker:')), 'the hackathon keys are never touched');

    // A plain record left by an older build is read, then saved again sealed.
    const plain = JSON.parse(fake.data.get('research:local:db'));
    const cleared = JSON.parse(JSON.stringify(plain));
    const { decrypt, isEncrypted } = require(CRYPTO);
    const unseal = (o) => { for (const k of Object.keys(o || {})) { if (isEncrypted(o[k])) o[k] = decrypt(o[k]); else if (o[k] && typeof o[k] === 'object') unseal(o[k]); } };
    unseal(cleared);
    fake.data.set('research:local:db', JSON.stringify(cleared));
    fake.data.set('research:local:ver', String(Number(fake.data.get('research:local:ver')) + 1));
    const again = await (await fetch(`${a.base}/api/patients`)).json();
    assert.ok(again.some((p) => p.name === 'Lakshmi Devi'));
    assert.ok(!fake.data.get('research:local:db').includes('Lakshmi'), 're-saved encrypted');
  } finally { a.child.disconnect(); b.child.disconnect(); fake.server.close(); }
});
