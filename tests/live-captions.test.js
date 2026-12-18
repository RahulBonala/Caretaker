'use strict';
// Live captions on a real call: while the patient is still speaking, Twilio sends partial results
// (partialResultCallback, UnstableSpeechResult). The page shows them greyed until the final line
// arrives. A partial result is a preview only: it never changes the call, its stage or a dose log.
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const fs = require('fs');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'caretaker-captions-'));
process.env.TWILIO_ACCOUNT_SID = 'ACtest';
process.env.TWILIO_AUTH_TOKEN = 'test-auth-token';
process.env.TWILIO_FROM = '+10000000000';
process.env.PUBLIC_URL = 'https://caretaker.example';
delete process.env.SARVAM_API_KEY;
delete process.env.Sarvamapi;
delete process.env.TWILIO_LIVE_CAPTIONS;
const phoneVoice = require('../server/adapters/phone-voice');
const { createApp } = require('../server/app');
const store = require('../server/store');
const flow = require('../server/flow');

let server; let base;
test.before(async () => {
  store.load();
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());

async function twilioPost(pathAndQuery, fields = {}, { sign = true } = {}) {
  const headers = { 'content-type': 'application/x-www-form-urlencoded' };
  if (sign) headers['x-twilio-signature'] = phoneVoice.signature(process.env.PUBLIC_URL + pathAndQuery, fields);
  const res = await fetch(base + pathAndQuery, { method: 'POST', headers, body: new URLSearchParams(fields) });
  return { status: res.status, xml: await res.text() };
}
function newCall(name, lang) {
  const d = store.get();
  const p = d.patients.find((x) => x.name.startsWith(name));
  if (lang) p.lang = lang;
  for (const c of d.calls) if (c.patientId === p.id && c.status !== 'ended') { c.status = 'ended'; c.outcome = 'missed'; }
  const c = flow.startNext(d, p.id);
  c.via = 'twilio';
  store.save();
  return c.id;
}
const callOf = async (id) => (await (await fetch(`${base}/api/calls?limit=50`)).json()).find((c) => c.id === id);
// The partial link in a Gather, as Twilio reads it (the XML escapes & as &amp;).
const partialLink = (xml) => {
  const m = xml.match(/partialResultCallback="([^"]+)"/);
  return m ? m[1].replace(/&amp;/g, '&').replace(process.env.PUBLIC_URL, '') : null;
};

test('a speech turn on the default recognizer asks Twilio for partial results, with the call token and turn', async () => {
  const id = newCall('Arjun');
  const xml = (await twilioPost(`/api/twilio/voice?callId=${id}`)).xml;
  const link = partialLink(xml);
  assert.ok(link, 'partialResultCallback is set');
  const seq = (await callOf(id)).turn.seq;
  assert.equal(link, `/api/twilio/partial?callId=${id}&t=${phoneVoice.callToken(id)}&seq=${seq}`);
  assert.match(xml, /speechTimeout="auto" bargeIn="false"/, 'the recognizer settings are unchanged');
  assert.doesNotMatch(xml, /partialResultCallbackMethod/, 'Twilio posts by default');
});

test('a speech-model turn asks for partial results too, and a keypad turn never does', async () => {
  const kn = newCall('Meena', 'kn');
  const first = (await twilioPost(`/api/twilio/voice?callId=${kn}`)).xml;
  assert.match(first, /speechModel="deepgram_nova-3"/);
  assert.ok(partialLink(first), 'asked for with a speech model as well: a recognizer that sends none costs nothing');
  assert.match(first, /speechTimeout="1" speechModel="deepgram_nova-3" bargeIn="false"/, 'the recognizer settings are unchanged');
  const plain = (await twilioPost(`/api/twilio/gather?callId=${kn}&silence=1`)).xml;
  assert.doesNotMatch(plain, /speechModel=/);
  assert.ok(partialLink(plain), 'the default recognizer after a silence has them');
  // More silences: the keypad turn.
  let keys = '';
  for (let i = 0; i < 4 && !/<Gather input="dtmf"/.test(keys); i++) keys = (await twilioPost(`/api/twilio/gather?callId=${kn}&silence=1`)).xml;
  assert.match(keys, /<Gather input="dtmf"/, 'the call reached the keypad');
  assert.equal(partialLink(keys), null, 'no partial results on a keypad turn');
});

test('a partial result shows on the call and changes nothing else', async () => {
  const id = newCall('Arjun', 'te');
  const link = partialLink((await twilioPost(`/api/twilio/voice?callId=${id}`)).xml);
  const before = await callOf(id);
  const logsBefore = JSON.stringify(store.get().doseLogs);
  const r = await twilioPost(link, { CallSid: 'CA1', UnstableSpeechResult: 'haa vesu' });
  assert.equal(r.status, 204);
  assert.equal(r.xml, '', 'Twilio takes no TwiML from a partial result');
  const after = await callOf(id);
  assert.deepEqual(after.partial && after.partial.text, 'haa vesu');
  const { partial, ...rest } = after;
  assert.deepEqual(rest, before, 'transcript, stage, turn and outcome are unchanged');
  assert.equal(JSON.stringify(store.get().doseLogs), logsBefore, 'no dose log');
  assert.equal(store.get().calls.find((c) => c.id === id).partial, undefined, 'never saved in the call record');
  // A newer partial replaces it.
  await twilioPost(link, { UnstableSpeechResult: 'haa vesukunnanu' });
  assert.equal((await callOf(id)).partial.text, 'haa vesukunnanu');
});

test('the final line replaces the greyed preview', async () => {
  const id = newCall('Arjun', 'te');
  const link = partialLink((await twilioPost(`/api/twilio/voice?callId=${id}`)).xml);
  await twilioPost(link, { UnstableSpeechResult: 'avunu' });
  assert.ok((await callOf(id)).partial);
  await twilioPost(`/api/twilio/gather?callId=${id}`, { SpeechResult: 'avunu', Confidence: '0.9' });
  const c = await callOf(id);
  assert.equal(c.partial, undefined, 'the turn moved on, so the old preview is gone');
  assert.equal(c.transcript.filter((t) => t.who === 'patient').pop().text, 'avunu');
  // A late partial for the old turn is not shown either.
  await twilioPost(link, { UnstableSpeechResult: 'avu' });
  assert.equal((await callOf(id)).partial, undefined);
});

test('partial results never log a dose, even when they sound like yes at the read-back', async () => {
  const id = newCall('Arjun', 'te');
  await twilioPost(`/api/twilio/voice?callId=${id}`);
  const r = await twilioPost(`/api/twilio/gather?callId=${id}`, { SpeechResult: 'vesukunnanu', Confidence: '0.9' });
  assert.equal((await callOf(id)).stage, 'confirm');
  const link = partialLink(r.xml);
  for (const words of ['ha', 'haa', 'avunu', 'yes']) await twilioPost(link, { UnstableSpeechResult: words });
  const c = await callOf(id);
  assert.equal(c.stage, 'confirm');
  assert.equal(c.outcome, null);
  assert.ok(!store.get().doseLogs.some((l) => l.slotId === c.slotId), 'nothing logged');
});

test('a partial result needs Twilio\'s signature or the call token', async () => {
  const id = newCall('Arjun', 'te');
  await twilioPost(`/api/twilio/voice?callId=${id}`);
  const turn = (await callOf(id)).turn.seq;
  const bare = await twilioPost(`/api/twilio/partial?callId=${id}&seq=${turn}`, { UnstableSpeechResult: 'forged' }, { sign: false });
  assert.equal(bare.status, 403);
  const wrong = await twilioPost(`/api/twilio/partial?callId=${id}&t=nope&seq=${turn}`, { UnstableSpeechResult: 'forged' }, { sign: false });
  assert.equal(wrong.status, 403);
  assert.equal((await callOf(id)).partial, undefined);
  const ok = await twilioPost(`/api/twilio/partial?callId=${id}&t=${phoneVoice.callToken(id)}&seq=${turn}`, { UnstableSpeechResult: 'by token' }, { sign: false });
  assert.equal(ok.status, 204);
  assert.equal((await callOf(id)).partial.text, 'by token');
});

test('an ended call shows no preview, and an empty or overlong result is handled', async () => {
  const id = newCall('Arjun', 'te');
  const link = partialLink((await twilioPost(`/api/twilio/voice?callId=${id}`)).xml);
  assert.equal((await twilioPost(link, { UnstableSpeechResult: '   ' })).status, 204);
  assert.equal((await callOf(id)).partial, undefined, 'blank text shows nothing');
  await twilioPost(link, { UnstableSpeechResult: 'a'.repeat(1000) });
  assert.ok((await callOf(id)).partial.text.length <= 200, 'kept short');
  store.get().calls.find((c) => c.id === id).status = 'ended';
  store.save();
  assert.equal((await callOf(id)).partial, undefined);
});

test('TWILIO_LIVE_CAPTIONS=plain keeps partial results to the default recognizer', async () => {
  process.env.TWILIO_LIVE_CAPTIONS = 'plain';
  try {
    const kn = newCall('Meena', 'kn');
    assert.equal(partialLink((await twilioPost(`/api/twilio/voice?callId=${kn}`)).xml), null, 'a speech-model turn has none');
    const te = newCall('Arjun', 'te');
    assert.ok(partialLink((await twilioPost(`/api/twilio/voice?callId=${te}`)).xml), 'the default recognizer still has them');
  } finally { delete process.env.TWILIO_LIVE_CAPTIONS; }
});

test('what Twilio heard shows as a caption at once, before the reply is worked out, and goes when the turn moves on', async () => {
  const id = newCall('Arjun', 'te');
  await twilioPost(`/api/twilio/voice?callId=${id}`);
  const seq = (await callOf(id)).turn.seq;
  // The store is asked what it holds while the turn is being processed: a reply that is not
  // understood keeps the call on the same question, so the turn number moves on with the re-ask.
  await twilioPost(`/api/twilio/gather?callId=${id}`, { SpeechResult: 'ఆ... ఎవరు', Confidence: '0.9' });
  const kept = await store.getPartials([id]);
  assert.deepEqual([kept[id].seq, kept[id].text, kept[id].heard], [seq, 'ఆ... ఎవరు', true], 'the words are kept for the turn they answered, marked as heard in full');
  assert.equal((await callOf(id)).partial, undefined, 'the call has moved to its next turn, so the caption is no longer shown');
});

test('TWILIO_LIVE_CAPTIONS=off turns partial results off', async () => {
  process.env.TWILIO_LIVE_CAPTIONS = 'off';
  try {
    const id = newCall('Arjun', 'te');
    assert.equal(partialLink((await twilioPost(`/api/twilio/voice?callId=${id}`)).xml), null);
  } finally { delete process.env.TWILIO_LIVE_CAPTIONS; }
});
