'use strict';
// The real-time clock (12 Dec): the demo shows the time now, "Next slot" calls now instead of moving
// the clock, and a call-back the patient asks for ("call me in 1 minute") rings by itself when due,
// on the real phone again if they asked on a real call. A dose's own time never rings by itself.
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const fs = require('fs');
const path = require('path');

process.env.CLOCK_MODE = 'real';
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'caretaker-realtime-'));
process.env.TWILIO_ACCOUNT_SID = 'ACtest';
process.env.TWILIO_AUTH_TOKEN = 'test-auth-token';
process.env.TWILIO_FROM = '+10000000000';
process.env.PUBLIC_URL = 'https://caretaker.example';
delete process.env.VOICE_MODE;
delete process.env.DEMO_CALL_TO;
delete process.env.SARVAM_API_KEY;
delete process.env.Sarvamapi;
const T = require('../server/time');
const { createApp } = require('../server/app');
const store = require('../server/store');
const flow = require('../server/flow');
const M = require('../server/model');
const { seed } = require('../server/seed');
const phoneVoice = require('../server/adapters/phone-voice');

// The clock here is under the test's control: now() moves only when the test moves it.
let now = Date.parse('2026-12-12T16:30:00Z'); // 10:00 pm IST
const realNowIso = T.nowIso;
T.nowIso = () => new Date(now).toISOString();
const later = (seconds) => { now += seconds * 1000; };

let server; let base;
test.before(async () => {
  store.reset();
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => { server.close(); T.nowIso = realNowIso; });

const json = async (method, url, body) => {
  const res = await fetch(base + url, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: await res.json() };
};
const patient = (name) => store.get().patients.find((p) => p.name.startsWith(name));
const callOf = (id) => store.get().calls.find((c) => c.id === id);
const run = async () => (await json('POST', '/api/callbacks/run')).body.started;
function endOpenCalls() {
  for (const c of store.get().calls) if (c.status !== 'ended') { c.status = 'ended'; c.outcome = 'missed'; }
  store.save();
}
// A call on the page asked to call back in a few minutes.
async function askToCallBack(name, words) {
  endOpenCalls();
  const p = patient(name);
  const c = (await json('POST', '/api/slots/next', { patientId: p.id })).body;
  await json('POST', `/api/calls/${c.id}/answer`);
  let r = await json('POST', `/api/calls/${c.id}/reply`, { text: words });
  // Some patients are asked who is speaking first: answer yes until the call takes the request.
  for (let i = 0; i < 3 && r.body.status !== 'ended'; i++) {
    r = await json('POST', `/api/calls/${c.id}/reply`, { text: i === 0 ? 'yes' : words });
    if (r.body.status !== 'ended') r = await json('POST', `/api/calls/${c.id}/reply`, { text: words });
  }
  return callOf(c.id);
}

test('the clock shows the time now and keeps up with it', async () => {
  const c1 = (await json('GET', '/api/clock')).body;
  assert.equal(c1.realTime, true);
  assert.equal(c1.time, '22:00');
  assert.equal(c1.date, '2026-12-12');
  later(5 * 60);
  assert.equal((await json('GET', '/api/clock')).body.time, '22:05');
});

test('"Next slot" calls now: the clock does not jump to the dose time', async () => {
  endOpenCalls();
  const before = (await json('GET', '/api/clock')).body.clock;
  const c = (await json('POST', '/api/slots/next', { patientId: patient('Meena').id })).body;
  assert.equal(c.status, 'ringing');
  assert.equal(c.startedAt, before);
  assert.equal((await json('GET', '/api/clock')).body.clock, before);
});

test('"call me in 1 minute" rings by itself a minute later, once', async () => {
  const c = await askToCallBack('Meena', 'call me in 1 minute');
  assert.equal(c.outcome, 'postponed');
  assert.ok(c.transcript.some((t) => t.who === 'bot' && /call you again in 1 minute\./.test(t.en)), 'says 1 minute');
  assert.deepEqual(await run(), [], 'not yet');
  later(30);
  assert.deepEqual(await run(), [], 'still not yet');
  later(31);
  const started = await run();
  assert.equal(started.length, 1);
  assert.equal(started[0].via, 'browser');
  const back = callOf(started[0].id);
  assert.equal(back.status, 'ringing');
  assert.equal(back.slotId, c.slotId, 'the same dose');
  assert.match(back.transcript[0].text, /Calling back as asked/);
  assert.deepEqual(await run(), [], 'rings once only');
});

test('a dose\'s own time never rings by itself', async () => {
  endOpenCalls();
  later(24 * 60 * 60); // a whole day passes, many doses come due
  const started = await run();
  assert.deepEqual(started.map((s) => callOf(s.id).transcript[0].text), []);
});

test('a call-back is not rung for a patient who stopped calls, or who is already on a call', async () => {
  const c = await askToCallBack('Meena', 'call me in 2 minutes');
  assert.equal(c.outcome, 'postponed');
  const p = patient('Meena');
  p.callsStopped = true;
  store.save();
  later(3 * 60);
  assert.deepEqual(await run(), []);
  p.callsStopped = false;
  store.save();
  const other = (await json('POST', '/api/slots/next', { patientId: p.id })).body;
  assert.equal(other.slotId, c.slotId, 'Next slot takes the postponed dose itself');
  assert.deepEqual(await run(), [], 'already ringing: no second call');
});

// Real calls: the call-back rings the demo phone again, never the sample patient number.
function fakeTwilio(reply) {
  const real = global.fetch;
  const sent = [];
  global.fetch = async (url, opts) => {
    if (/^https:\/\/api\.twilio\.com\//.test(String(url))) {
      sent.push(Object.fromEntries(new URLSearchParams(String(opts.body))));
      return new Response(JSON.stringify(reply.body), { status: reply.status, headers: { 'content-type': 'application/json' } });
    }
    return real(url, opts);
  };
  return { sent, restore: () => { global.fetch = real; } };
}
async function realCallAsksToCallBack() {
  endOpenCalls();
  const p = patient('Arjun');
  let tw = fakeTwilio({ status: 201, body: { sid: 'CAfirst' } });
  const c = (await json('POST', `/api/twilio/call/${p.id}`)).body;
  tw.restore();
  assert.equal(c.via, 'twilio');
  const sign = (url, fields) => phoneVoice.signature(process.env.PUBLIC_URL + url, fields);
  const post = (url, fields = {}) => fetch(base + url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-twilio-signature': sign(url, fields) }, body: new URLSearchParams(fields) });
  await post(`/api/twilio/voice?callId=${c.id}`);
  for (let i = 0; i < 4 && callOf(c.id).status !== 'ended'; i++) {
    const stage = callOf(c.id).stage;
    await post(`/api/twilio/gather?callId=${c.id}`, { SpeechResult: stage === 'identity' || stage === 'consent' ? 'haan' : 'paanch minute baad call karo', Confidence: '0.9' });
  }
  assert.equal(callOf(c.id).outcome, 'postponed');
  return c;
}

test('asked on a real call, the call-back rings the real phone again by itself', async () => {
  process.env.VOICE_MODE = 'phone';
  process.env.DEMO_CALL_TO = '+919999999999';
  try {
    const first = await realCallAsksToCallBack();
    later(4 * 60);
    assert.deepEqual(await run(), [], 'five minutes have not passed');
    later(61);
    const tw = fakeTwilio({ status: 201, body: { sid: 'CAcallback' } });
    let started;
    try { started = await run(); } finally { tw.restore(); }
    assert.equal(started.length, 1);
    assert.equal(started[0].ok, true);
    assert.equal(started[0].via, 'twilio');
    assert.equal(tw.sent.length, 1);
    assert.equal(tw.sent[0].To, '+919999999999', 'only the demo phone');
    const back = callOf(started[0].id);
    assert.equal(back.via, 'twilio');
    assert.equal(back.phone.sid, 'CAcallback');
    assert.equal(back.slotId, first.slotId);
    assert.deepEqual(await run(), []);
  } finally { delete process.env.VOICE_MODE; delete process.env.DEMO_CALL_TO; }
});

test('a call-back the real phone refuses is taken back, said once, and not tried again by itself', async () => {
  process.env.VOICE_MODE = 'phone';
  process.env.DEMO_CALL_TO = '+919999999999';
  try {
    const first = await realCallAsksToCallBack();
    later(6 * 60);
    const tw = fakeTwilio({ status: 400, body: { code: 21219, message: 'The number +91 99999 99999 is unverified.' } });
    let started;
    try { started = await run(); } finally { tw.restore(); }
    assert.equal(started.length, 1);
    assert.equal(started[0].ok, false);
    assert.match(started[0].error, /could not ring the phone/);
    assert.doesNotMatch(started[0].error, /9999/);
    assert.equal(callOf(started[0].id), undefined, 'the call that never rang is taken back');
    assert.equal(flow.activeCall(store.get(), first.patientId), null);
    assert.equal(store.get().slots.find((s) => s.id === first.slotId).status, 'postponed', 'the dose waits for the next call');
    later(60);
    assert.deepEqual(await run(), [], 'not tried again by itself');
  } finally { delete process.env.VOICE_MODE; delete process.env.DEMO_CALL_TO; }
});

test('asked on a real call but real calls are off: the phone on the page rings, with a note', async () => {
  process.env.VOICE_MODE = 'phone';
  process.env.DEMO_CALL_TO = '+919999999999';
  await realCallAsksToCallBack();
  delete process.env.VOICE_MODE;
  delete process.env.DEMO_CALL_TO;
  later(6 * 60);
  const started = await run();
  assert.equal(started.length, 1);
  assert.equal(started[0].via, 'browser');
  assert.ok(callOf(started[0].id).transcript.some((t) => /Real calls are not set up here/.test(t.text)));
});

test('a medicine confirmed in the evening can be rung at once: a dose time passed in the last four hours is kept as the first one', async () => {
  endOpenCalls();
  // 10:00 pm in India when this file starts, and later by now: dinner (8:30 pm) has just passed,
  // breakfast (9:00 am) and lunch (1:30 pm) passed long ago.
  const hourNow = Number(new Date(now).toLocaleString('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' }));
  assert.ok(hourNow >= 21 || hourNow === 0, 'the test clock is in the late evening');
  const made = (await json('POST', '/api/patients', { name: 'Kiran Test', age: 30, lang: 'en', phone: '+91 90000 00077', phoneType: 'smart', consent: { calls: true, stopInfo: true, recordedBy: 'Nurse Asha' } })).body;
  const rx = (await json('POST', '/api/prescriptions', { patientId: made.id, medicine: 'Follijuv', dose: '', slots: ['breakfast', 'lunch', 'dinner'], days: 2 })).body;
  const rxId = rx.id || rx.prescriptionId || store.get().prescriptions.find((r) => r.patientId === made.id).id;
  assert.equal((await json('POST', `/api/verify/${rxId}`, { nurse: 'Nurse Asha' })).status, 200);
  const mine = store.get().slots.filter((x) => x.prescriptionId === rxId).sort((a, b) => a.due.localeCompare(b.due));
  const today = T.dateOf(T.nowIso());
  const todays = Object.fromEntries(mine.filter((x) => x.date === today).map((x) => [x.slot, x.status]));
  assert.deepEqual(todays, { breakfast: 'cancelled', lunch: 'cancelled', dinner: 'pending' }, 'the dose time just gone is kept, the ones long gone are not asked about');
  const c = (await json('POST', '/api/slots/next', { patientId: made.id })).body;
  assert.equal(M.slot(store.get(), c.slotId).slot, 'dinner', 'Next slot rings about tonight\'s dose, not tomorrow\'s');
  endOpenCalls();
});

test('state saved on the simulated clock moves to the time now', () => {
  const old = seed(new Date('2026-12-12T03:00:00Z'));
  assert.equal(old.realTime, undefined);
  const moved = store.migrate(JSON.parse(JSON.stringify(old)));
  assert.equal(moved.realTime, true);
  assert.equal(moved.clock, T.nowIso());
});

test('on the simulated clock nothing rings by itself and Next slot still moves the clock', () => {
  const db = seed(new Date('2026-11-28T03:00:00Z'));
  assert.equal(db.realTime, undefined);
  const p = db.patients.find((x) => x.name.startsWith('Arjun'));
  const before = db.clock;
  const c = flow.startNext(db, p.id);
  assert.ok(db.clock > before, 'the simulated clock moved to the dose time');
  flow.answer(db, c);
  db.slots.find((s) => s.id === c.slotId).status = 'postponed';
  db.slots.find((s) => s.id === c.slotId).callBack = { at: db.clock, via: 'browser' };
  db.calls.find((x) => x.id === c.id).status = 'ended';
  assert.deepEqual(flow.dueCallbacks(db), []);
});
