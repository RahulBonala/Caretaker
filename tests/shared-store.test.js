'use strict';
// The hosted demo runs several server instances. With only the file store each instance has its
// own state, so a call made on one is "not found" on another. With the shared store (Redis over
// REST) every instance sees the same state, and two changes at the same moment both survive.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const os = require('os');
const fs = require('fs');
const path = require('path');
const { fork } = require('child_process');

const { fakeRedis } = require('./support/fake-redis');

const CLEAN = ['UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN', 'KV_REST_API_URL', 'KV_REST_API_TOKEN', 'VERCEL_ENV',
  'SARVAM_API_KEY', 'TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_FROM', 'LLM_API_KEY'];
function startInstance(extraEnv) {
  const env = { ...process.env };
  for (const k of CLEAN) delete env[k];
  Object.assign(env, { DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'ct-inst-')) }, extraEnv);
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
const firstPatient = async (base, name) => (await req(base, 'GET', '/api/patients')).body.find((p) => p.name.startsWith(name));

test('without a shared store, a call made on one instance is not found on another (the hosted bug)', async () => {
  const a = await startInstance({});
  const b = await startInstance({});
  try {
    const meena = await firstPatient(a.base, 'Meena');
    const call = await req(a.base, 'POST', '/api/slots/next', { patientId: meena.id });
    assert.equal(call.status, 200);
    const answer = await req(b.base, 'POST', `/api/calls/${call.body.id}/answer`);
    assert.equal(answer.status, 400);
    assert.match(answer.body.error, /Call not found/);
  } finally { a.child.disconnect(); b.child.disconnect(); }
});

test('with the shared store, a call made on one instance is answered and logged on another', async () => {
  const token = 'test-token';
  const fake = fakeRedis(token);
  await new Promise((r) => fake.server.listen(0, '127.0.0.1', r));
  const env = { UPSTASH_REDIS_REST_URL: `http://127.0.0.1:${fake.server.address().port}`, UPSTASH_REDIS_REST_TOKEN: token };
  const a = await startInstance(env);
  const b = await startInstance(env);
  try {
    const meena = await firstPatient(a.base, 'Meena');
    const logsBefore = (await req(b.base, 'GET', `/api/report/${meena.id}`)).body.quotes.length;
    // Next slot on A, then every step of the call alternates between A and B.
    const call = await req(a.base, 'POST', '/api/slots/next', { patientId: meena.id });
    assert.equal(call.status, 200);
    const answered = await req(b.base, 'POST', `/api/calls/${call.body.id}/answer`);
    assert.equal(answered.status, 200, JSON.stringify(answered.body));
    assert.equal(answered.body.turn.say[0].lineId, 'greeting');
    const said = await req(a.base, 'POST', `/api/calls/${call.body.id}/reply`, { text: 'Yes, I took it' });
    assert.equal(said.status, 200);
    assert.equal(said.body.stage, 'confirm');
    const yes = await req(b.base, 'POST', `/api/calls/${call.body.id}/reply`, { text: 'Yes' });
    assert.equal(yes.status, 200);
    assert.equal(yes.body.outcome, 'taken');
    // Both instances see the same clock, language and call.
    const [ca, cb] = await Promise.all([req(a.base, 'GET', '/api/clock'), req(b.base, 'GET', '/api/clock')]);
    assert.equal(ca.body.clock, cb.body.clock);
    const onA = (await req(a.base, 'GET', `/api/calls?patientId=${meena.id}&limit=1`)).body[0];
    assert.equal(onA.id, call.body.id);
    assert.equal(onA.outcome, 'taken');
    assert.ok((await req(a.base, 'GET', `/api/report/${meena.id}`)).body.quotes.length > logsBefore);
    // Docker's file store is not touched in shared mode.
    assert.ok(fake.data.get('demo:local:ver') > '0');
  } finally { a.child.disconnect(); b.child.disconnect(); fake.server.close(); }
});

test('two changes at the same moment on two instances both survive', async () => {
  const token = 't2';
  const fake = fakeRedis(token);
  await new Promise((r) => fake.server.listen(0, '127.0.0.1', r));
  const env = { UPSTASH_REDIS_REST_URL: `http://127.0.0.1:${fake.server.address().port}`, UPSTASH_REDIS_REST_TOKEN: token };
  const a = await startInstance(env);
  const b = await startInstance(env);
  try {
    const arjun = await firstPatient(a.base, 'Arjun');
    const names = ['Asha', 'Bala', 'Chitra', 'Dev', 'Esha', 'Farid'];
    const results = await Promise.all(names.map((name, i) => req(i % 2 ? b.base : a.base, 'POST', '/api/devices', { patientId: arjun.id, kind: 'bp', name })));
    for (const r of results) assert.equal(r.status, 200, JSON.stringify(r.body));
    const devices = (await req(b.base, 'GET', `/api/devices?patientId=${arjun.id}`)).body;
    assert.deepEqual(devices.map((d) => d.name).filter((n) => names.includes(n)).sort(), names, 'no change was lost to a simultaneous write');
  } finally { a.child.disconnect(); b.child.disconnect(); fake.server.close(); }
});

test('a wrong token gives a clear 503, not wrong data', async () => {
  const fake = fakeRedis('right');
  await new Promise((r) => fake.server.listen(0, '127.0.0.1', r));
  const a = await startInstance({ UPSTASH_REDIS_REST_URL: `http://127.0.0.1:${fake.server.address().port}`, UPSTASH_REDIS_REST_TOKEN: 'wrong' });
  try {
    const r = await req(a.base, 'GET', '/api/patients');
    assert.equal(r.status, 503);
    assert.match(r.body.error, /Shared store unavailable/);
  } finally { a.child.disconnect(); fake.server.close(); }
});
