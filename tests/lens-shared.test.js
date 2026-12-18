'use strict';
// On the hosted demo the state is one document in a shared store, loaded and saved whole on every
// request. A photo must not ride inside it: it is kept under its own key, every instance can
// read it, and it is deleted from the store when its job is done.
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const fs = require('fs');
const path = require('path');
const { fork } = require('child_process');
const { fakeRedis } = require('./support/fake-redis');

const PHOTO = `data:image/jpeg;base64,${'QUJD'.repeat(400)}`;
const CLEAN = ['UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN', 'KV_REST_API_URL', 'KV_REST_API_TOKEN', 'VERCEL_ENV',
  'SARVAM_API_KEY', 'Sarvamapi', 'TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_FROM', 'LLM_API_KEY', 'GEMINI_API_KEY', 'Gemini_api_key', 'OPENAI_API_KEY', 'Chatgpt_api_key'];
function startInstance(extraEnv) {
  const env = { ...process.env };
  for (const k of CLEAN) delete env[k];
  Object.assign(env, { DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'ct-lens-inst-')) }, extraEnv);
  const child = fork(path.join(__dirname, 'support', 'instance.js'), [], { env, stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
  return new Promise((resolve, reject) => {
    child.once('message', (m) => resolve({ child, base: `http://127.0.0.1:${m.port}` }));
    child.once('error', reject);
  });
}
const req = async (base, method, p, body) => {
  const r = await fetch(base + p, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json() };
};

test('with the shared store a photo is kept apart from the state, read on any instance, and deleted when checked', async () => {
  const token = 'test-token';
  const fake = fakeRedis(token);
  await new Promise((r) => fake.server.listen(0, '127.0.0.1', r));
  const env = { UPSTASH_REDIS_REST_URL: `http://127.0.0.1:${fake.server.address().port}`, UPSTASH_REDIS_REST_TOKEN: token };
  const a = await startInstance(env);
  const b = await startInstance(env);
  const photoKeys = () => [...fake.data.keys()].filter((k) => k.includes(':photo:'));
  const stateHasPhoto = () => [...fake.data.entries()].some(([k, v]) => !k.includes(':photo:') && String(v).includes('QUJDQUJDQUJD'));
  try {
    const p = (await req(a.base, 'GET', '/api/patients')).body.find((x) => x.name.startsWith('Lakshmi'));

    // A sheet scanned on one instance.
    const scan = await req(a.base, 'POST', '/api/prescriptions/scan', { patientId: p.id, all: true, source: 'nurse_scan', image: PHOTO, fixture: 'handwritten', live: false });
    assert.equal(scan.status, 200, JSON.stringify(scan.body));
    assert.equal(photoKeys().length, 1, 'one entry for the photo');
    assert.equal(fake.data.get(photoKeys()[0]), PHOTO);
    assert.equal(stateHasPhoto(), false, 'the photo is not inside the state that every request loads and saves');

    // Read and checked on the other.
    const seen = await req(b.base, 'GET', `/api/scans/${scan.body.scanId}`);
    assert.equal(seen.body.image, PHOTO);
    for (const d of scan.body.drafts) assert.equal((await req(b.base, 'POST', `/api/verify/${d.id}`, { nurse: 'Asha', ack: true })).status, 200);
    assert.equal(photoKeys().length, 0, 'the photo is deleted from the store once the last line is checked');
    const gone = await req(a.base, 'GET', `/api/scans/${scan.body.scanId}`);
    assert.equal(gone.body.image, null);
    assert.equal(gone.body.hasImage, false);

    // A pack the patient showed: kept only because a nurse must see it, deleted when the flag closes.
    const strip = await req(a.base, 'POST', '/api/lens/strip', { patientId: p.id, image: PHOTO, fixture: 'cetirizine', live: false });
    assert.equal(strip.body.match, 'different');
    assert.equal(photoKeys().length, 1);
    assert.equal(stateHasPhoto(), false);
    const flag = (await req(b.base, 'GET', `/api/flags?status=open&patientId=${p.id}`)).body.find((f) => f.id === strip.body.flag.id);
    assert.equal((await req(b.base, 'GET', `/api/scans/${flag.scanId}`)).body.image, PHOTO);
    assert.equal((await req(b.base, 'POST', `/api/flags/${flag.id}/close`, { outcome: 'called_patient' })).status, 200);
    assert.equal(photoKeys().length, 0, 'deleted when its flag is closed');

    // A matching pack raises no flag, so no photo is kept at all.
    const ok = await req(a.base, 'POST', '/api/lens/strip', { patientId: p.id, image: PHOTO, fixture: 'amoxiclav', live: false });
    assert.equal(ok.body.match, 'matched');
    assert.equal(photoKeys().length, 0);
  } finally { a.child.disconnect(); b.child.disconnect(); fake.server.close(); }
});

test('with the shared store a report is kept in parts beside the state, read whole on any instance, and deleted with all its parts', async () => {
  const token = 'test-token';
  const fake = fakeRedis(token);
  await new Promise((r) => fake.server.listen(0, '127.0.0.1', r));
  const env = { UPSTASH_REDIS_REST_URL: `http://127.0.0.1:${fake.server.address().port}`, UPSTASH_REDIS_REST_TOKEN: token };
  const a = await startInstance(env);
  const b = await startInstance(env);
  const docKeys = () => [...fake.data.keys()].filter((k) => k.includes(':doc:'));
  // About 1.9 MB as a data URL: three parts of 800,000 characters at most.
  const body = Buffer.alloc(1400000, 'report-bytes ').toString('base64');
  const file = `data:application/pdf;base64,${body}`;
  try {
    const p = (await req(a.base, 'GET', '/api/patients')).body.find((x) => x.name.startsWith('Meena'));
    const up = await req(a.base, 'POST', '/api/documents', { patientId: p.id, file, name: 'scan.pdf', source: 'lens', fixture: 'panel_october' });
    assert.equal(up.status, 200, JSON.stringify(up.body).slice(0, 200));
    const parts = docKeys().filter((k) => /:\d+$/.test(k) && k.includes(up.body.id) === false);
    assert.equal(Math.ceil(file.length / 800000), 3);
    assert.ok(parts.every((k) => fake.data.get(k).length <= 800000), 'no single entry is larger than a store request allows');
    assert.equal([...fake.data.entries()].some(([k, v]) => !k.includes(':doc:') && String(v).includes(body.slice(0, 200))), false, 'the file is not inside the state');
    assert.ok(String(fake.data.get([...fake.data.keys()].find((k) => k.endsWith(':db')))).length < 200000, 'and the state stays small');

    // Read whole from the other instance: the bytes are the bytes that were sent.
    const res = await fetch(`${b.base}/api/documents/${up.body.id}/file`);
    assert.equal(res.status, 200);
    assert.equal(Buffer.from(await res.arrayBuffer()).toString('base64'), body);
    const open = await req(b.base, 'GET', `/api/documents/${up.body.id}`);
    assert.equal(open.body.read.results.length, 69, 'every row comes back from its own entry');

    // Removed on one instance: every part is gone for all of them.
    assert.equal((await req(b.base, 'DELETE', `/api/documents/${up.body.id}`)).status, 200);
    assert.deepEqual(docKeys(), []);
    assert.equal((await fetch(`${a.base}/api/documents/${up.body.id}/file`)).status, 404);
  } finally { a.child.disconnect(); b.child.disconnect(); fake.server.close(); }
});
