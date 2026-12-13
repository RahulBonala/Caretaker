'use strict';
// Phone mode: signed Twilio webhooks only, the same call logic and safeguards, the natural voice
// with Twilio's voice as the fallback, and the live silence rule.
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const fs = require('fs');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'caretaker-phone-'));
process.env.TWILIO_ACCOUNT_SID = 'ACtest';
process.env.TWILIO_AUTH_TOKEN = 'test-auth-token';
process.env.TWILIO_FROM = '+10000000000';
process.env.PUBLIC_URL = 'https://caretaker.example';
delete process.env.SARVAM_API_KEY;
delete process.env.Sarvamapi;
const sarvam = require('../server/adapters/sarvam');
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

// Posts to a Twilio webhook the way Twilio does, signed unless told not to.
async function twilioPost(pathAndQuery, fields = {}, { sign = true } = {}) {
  const headers = { 'content-type': 'application/x-www-form-urlencoded' };
  if (sign) headers['x-twilio-signature'] = phoneVoice.signature(process.env.PUBLIC_URL + pathAndQuery, fields);
  const res = await fetch(base + pathAndQuery, { method: 'POST', headers, body: new URLSearchParams(fields) });
  return { status: res.status, xml: await res.text() };
}

function newCall(name) {
  const d = store.get();
  const p = d.patients.find((x) => x.name.startsWith(name));
  const open = d.calls.find((c) => c.patientId === p.id && c.status !== 'ended');
  if (open) { open.status = 'ended'; open.outcome = 'missed'; }
  const c = flow.startNext(d, p.id);
  c.via = 'twilio';
  store.save();
  return c.id;
}
const callOf = async (id) => (await (await fetch(`${base}/api/calls?limit=50`)).json()).find((c) => c.id === id);

test('unsigned or wrongly signed webhooks are refused', async () => {
  const id = newCall('Arjun');
  assert.equal((await twilioPost(`/api/twilio/voice?callId=${id}`, {}, { sign: false })).status, 403);
  const forged = await fetch(`${base}/api/twilio/gather?callId=${id}`, { method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-twilio-signature': 'bm90IHJpZ2h0' }, body: 'SpeechResult=yes' });
  assert.equal(forged.status, 403);
  assert.equal((await callOf(id)).status, 'ringing', 'nothing happened to the call');
});

test('a phone call without Sarvam uses Twilio voice, and taken is logged only after yes', async () => {
  const id = newCall('Arjun');
  const ans = await twilioPost(`/api/twilio/voice?callId=${id}`);
  assert.equal(ans.status, 200);
  assert.match(ans.xml, /<Gather input="speech dtmf" numDigits="1" timeout="6" speechTimeout="auto" bargeIn="false"/);
  assert.match(ans.xml, /<Say voice=/);
  const r1 = await twilioPost(`/api/twilio/gather?callId=${id}`, { SpeechResult: 'haan le li', Confidence: '0.9' });
  assert.equal((await callOf(id)).stage, 'confirm', 'read back first');
  assert.match(r1.xml, /<Gather/);
  await twilioPost(`/api/twilio/gather?callId=${id}`, { SpeechResult: 'haan', Confidence: '0.9' });
  // Day 15 of the course: the weekly tablet count follows the logged dose.
  assert.equal((await callOf(id)).stage, 'tabletCount');
  await twilioPost(`/api/twilio/gather?callId=${id}`, { SpeechResult: '46 बची हैं', Confidence: '0.9' });
  const c = await callOf(id);
  assert.equal(c.outcome, 'taken');
});

test('a double dose on the phone goes to a nurse', async () => {
  const id = newCall('Arjun');
  await twilioPost(`/api/twilio/voice?callId=${id}`);
  const r = await twilioPost(`/api/twilio/gather?callId=${id}`, { SpeechResult: 'double dose', Confidence: '0.9' });
  assert.match(r.xml, /<Hangup\/>/);
  assert.equal((await callOf(id)).outcome, 'urgent');
});

test('silence on the phone: asked again slower, then the keypad, then ends as unreachable', async () => {
  const id = newCall('Meena');
  await twilioPost(`/api/twilio/voice?callId=${id}`);
  const first = await twilioPost(`/api/twilio/gather?callId=${id}&silence=1`);
  assert.match(first.xml, /<Gather input="speech dtmf"/);
  assert.match(first.xml, /timeout="6"/, 'six seconds of silence');
  assert.match(first.xml, /<prosody rate="/, 'the question again, slower');
  const second = await twilioPost(`/api/twilio/gather?callId=${id}&silence=1`);
  assert.match(second.xml, /<Gather input="dtmf"/, 'then the keypad');
  const third = await twilioPost(`/api/twilio/gather?callId=${id}&silence=1`);
  assert.match(third.xml, /<Hangup\/>/);
  const c = await callOf(id);
  assert.equal(c.outcome, 'missed');
});

test('with Sarvam, lines play the natural voice through signed audio links', async () => {
  const real = sarvam.tts;
  process.env.SARVAM_API_KEY = 'test';
  sarvam.tts = async () => ({ audio: Buffer.from('mp3-bytes').toString('base64'), mime: 'audio/mpeg' });
  try {
    const id = newCall('Lakshmi');
    const ans = await twilioPost(`/api/twilio/voice?callId=${id}`);
    const links = [...ans.xml.matchAll(/<Play>([^<]+)<\/Play>/g)].map((m) => m[1].replace(/&amp;/g, '&'));
    assert.ok(links.length >= 2, ans.xml);
    assert.ok(!/<Say/.test(ans.xml));
    const u = new URL(links[0]);
    assert.equal(u.origin, process.env.PUBLIC_URL);
    assert.match(u.pathname, /^\/api\/twilio\/line\/[0-9a-f]{40}\.mp3$/, 'each line has its own address, no call state needed');
    const audio = await fetch(base + u.pathname + u.search);
    assert.equal(audio.status, 200);
    assert.equal(audio.headers.get('content-type'), 'audio/mpeg');
    assert.match(audio.headers.get('cache-control'), /immutable/, 'Twilio and the CDN may keep the sound');
    assert.equal(Buffer.from(await audio.arrayBuffer()).toString(), 'mp3-bytes');
    // The same words on another call have the same address, so Twilio fetches them once.
    const again = await twilioPost(`/api/twilio/voice?callId=${newCall('Lakshmi')}`);
    const links2 = [...again.xml.matchAll(/<Play>([^<]+)<\/Play>/g)].map((m) => m[1].replace(/&amp;/g, '&'));
    assert.equal(links2[0], links[0]);
    const other = await fetch(base + u.pathname.replace(/[0-9a-f]{40}/, 'a'.repeat(40)) + u.search);
    assert.equal(other.status, 404, 'a token is good for its own line only');
    const wrong = await fetch(base + u.pathname + u.search.replace(/t=[0-9a-f]+/, 't=000000000000000000000000'));
    assert.equal(wrong.status, 404, 'a link without the right token plays nothing');
  } finally {
    sarvam.tts = real;
    delete process.env.SARVAM_API_KEY;
  }
});

test('when Sarvam fails, the line falls back to Twilio voice and the call goes on, with a note', async () => {
  const real = sarvam.tts;
  process.env.SARVAM_API_KEY = 'test';
  sarvam.tts = async () => { throw new Error('Sarvam TTS failed with 500'); };
  try {
    const id = newCall('Lakshmi');
    const ans = await twilioPost(`/api/twilio/voice?callId=${id}`);
    assert.equal(ans.status, 200);
    assert.match(ans.xml, /<Say voice=/);
    assert.match(ans.xml, /<Gather/);
    const c = await callOf(id);
    assert.ok(c.transcript.some((t) => t.who === 'system' && /Natural voice unavailable \(Sarvam TTS failed with 500\)/.test(t.text)));
  } finally {
    sarvam.tts = real;
    delete process.env.SARVAM_API_KEY;
  }
});

test('a real call can be placed only when VOICE_MODE=phone', async () => {
  delete process.env.VOICE_MODE;
  const res = await fetch(`${base}/api/twilio/call/pat_51`, { method: 'POST' });
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /VOICE_MODE=phone/);
});

// Twilio's API, faked: records what a real call would send and answers as told.
function fakeTwilio(reply) {
  const real = global.fetch;
  const sent = []; const raw = []; const urls = [];
  global.fetch = async (url, opts) => {
    if (/^https:\/\/(api|monitor)\.twilio\.com\//.test(String(url))) {
      urls.push(String(url));
      if (typeof reply.route === 'function') { const r = reply.route(String(url)); return new Response(JSON.stringify(r.body), { status: r.status, headers: { 'content-type': 'application/json' } }); }
      raw.push(new URLSearchParams(String(opts.body)));
      sent.push(Object.fromEntries(new URLSearchParams(String(opts.body))));
      return new Response(JSON.stringify(reply.body), { status: reply.status, headers: { 'content-type': 'application/json' } });
    }
    return real(url, opts);
  };
  return { sent, raw, urls, restore: () => { global.fetch = real; } };
}

test('a real call rings only DEMO_CALL_TO, never the sample patient number', async () => {
  process.env.VOICE_MODE = 'phone';
  delete process.env.DEMO_CALL_TO;
  try {
    const off = await fetch(`${base}/api/twilio/call/pat_1`, { method: 'POST' });
    assert.equal(off.status, 503);
    assert.match((await off.json()).error, /DEMO_CALL_TO/);

    process.env.DEMO_CALL_TO = '+919999999999';
    const tw = fakeTwilio({ status: 201, body: { sid: 'CAtest' } });
    try {
      const res = await fetch(`${base}/api/twilio/call/pat_1`, { method: 'POST' });
      assert.equal(res.status, 200);
      assert.equal(tw.sent.length, 1);
      assert.equal(tw.sent[0].To, '+919999999999');
      assert.equal(tw.sent[0].From, '+10000000000');
      assert.equal((await res.json()).via, 'twilio');
    } finally { tw.restore(); }
  } finally {
    delete process.env.VOICE_MODE;
    delete process.env.DEMO_CALL_TO;
  }
});

test('a refused real call shows Twilio\'s reason without the number, and leaves no call open', async () => {
  process.env.VOICE_MODE = 'phone';
  process.env.DEMO_CALL_TO = '+919999999999';
  const tw = fakeTwilio({ status: 400, body: { code: 21219, message: "The number +91 99999 99999 is unverified. Trial accounts may only make calls to verified numbers." } });
  try {
    const openBefore = flow.activeCall(store.get(), 'pat_127');
    assert.equal(openBefore, null);
    const res = await fetch(`${base}/api/twilio/call/pat_127`, { method: 'POST' });
    assert.equal(res.status, 400);
    const { error } = await res.json();
    assert.match(error, /code 21219/);
    assert.match(error, /unverified/);
    assert.doesNotMatch(error, /9999/);
    assert.equal(flow.activeCall(store.get(), 'pat_127'), null);
  } finally {
    tw.restore();
    delete process.env.VOICE_MODE;
    delete process.env.DEMO_CALL_TO;
  }
});

test('a real call cannot be answered or declined from the page', async () => {
  const id = newCall('Arjun');
  for (const action of ['answer', 'decline']) {
    const res = await fetch(`${base}/api/calls/${id}/${action}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.equal(res.status, 400);
    assert.match((await res.json()).error, /real phone/);
  }
  const c = await callOf(id);
  assert.equal(c.status, 'ringing', 'the real phone is still ringing');
  assert.equal(c.rings, 1);
});

test('a real call declined or hung up on the phone ends as missed, never taken', async () => {
  const id = newCall('Arjun');
  assert.equal((await twilioPost(`/api/twilio/status?callId=${id}`, { CallStatus: 'busy' }, { sign: false })).status, 403);
  assert.equal((await callOf(id)).status, 'ringing', 'an unsigned report changes nothing');
  assert.equal((await twilioPost(`/api/twilio/status?callId=${id}`, { CallStatus: 'busy' })).status, 204);
  let c = await callOf(id);
  assert.equal(c.status, 'ended');
  assert.equal(c.outcome, 'missed');
  assert.ok(c.transcript.some((t) => t.text === 'Declined on the phone'));

  const id2 = newCall('Arjun');
  await twilioPost(`/api/twilio/voice?callId=${id2}`);
  await twilioPost(`/api/twilio/gather?callId=${id2}`, { SpeechResult: 'haan le li', Confidence: '0.9' });
  await twilioPost(`/api/twilio/status?callId=${id2}`, { CallStatus: 'completed' });
  c = await callOf(id2);
  assert.equal(c.outcome, 'missed', 'a hang-up during the read-back is not a yes');
  assert.ok(c.transcript.some((t) => t.text === 'Hung up before confirming'));
});

test('a completed report after a confirmed dose keeps it taken', async () => {
  const id = newCall('Arjun');
  await twilioPost(`/api/twilio/voice?callId=${id}`);
  await twilioPost(`/api/twilio/gather?callId=${id}`, { SpeechResult: 'haan le li', Confidence: '0.9' });
  await twilioPost(`/api/twilio/gather?callId=${id}`, { SpeechResult: 'haan', Confidence: '0.9' });
  await twilioPost(`/api/twilio/status?callId=${id}`, { CallStatus: 'completed' });
  assert.equal((await callOf(id)).outcome, 'taken');
});

test('a placed call asks Twilio to report when it ends', async () => {
  process.env.VOICE_MODE = 'phone';
  process.env.DEMO_CALL_TO = '+919999999999';
  const tw = fakeTwilio({ status: 201, body: { sid: 'CAtest' } });
  try {
    const d = store.get();
    for (const c of d.calls) if (c.patientId === 'pat_51' && c.status !== 'ended') { c.status = 'ended'; c.outcome = 'missed'; }
    store.save();
    const res = await fetch(`${base}/api/twilio/call/pat_51`, { method: 'POST' });
    assert.equal(res.status, 200);
    const { id } = await res.json();
    const t = phoneVoice.callToken(id);
    assert.equal(tw.sent[0].StatusCallback, `https://caretaker.example/api/twilio/status?callId=${id}&t=${t}`);
    assert.equal(tw.sent[0].Url, `https://caretaker.example/api/twilio/voice?callId=${id}&t=${t}`);
    // Exactly the set this trial accepted on 5 Dec: nothing else.
    assert.deepEqual([...new Set([...tw.raw[0].keys()])], ['To', 'From', 'Url', 'StatusCallback', 'StatusCallbackEvent']);
    assert.deepEqual(tw.raw[0].getAll('StatusCallbackEvent'), ['initiated', 'ringing', 'answered', 'completed']);
    assert.ok(!('MachineDetection' in tw.sent[0]), 'no paid answering-machine detection');
    assert.equal((await callOf(id)).phone.sid, 'CAtest');
  } finally {
    tw.restore();
    delete process.env.VOICE_MODE;
    delete process.env.DEMO_CALL_TO;
  }
});

test('a call Twilio completes without ever asking for our script is shown as such, with Twilio facts', async () => {
  const id = newCall('Arjun');
  await twilioPost(`/api/twilio/status?callId=${id}`, { CallStatus: 'initiated', CallSid: 'CAabc123456' });
  await twilioPost(`/api/twilio/status?callId=${id}`, { CallStatus: 'ringing' });
  let c = await callOf(id);
  assert.equal(c.status, 'ringing', 'a progress report does not end the call');
  await twilioPost(`/api/twilio/status?callId=${id}`, { CallStatus: 'completed', CallDuration: '5', SipResponseCode: '200', To: '+919999999999' });
  c = await callOf(id);
  assert.equal(c.outcome, 'missed');
  assert.equal(c.phone.script, null, 'Twilio never asked for the call script');
  assert.deepEqual(c.phone.events.map((e) => e.status), ['initiated', 'ringing', 'completed']);
  assert.ok(c.transcript.some((t) => t.text === 'Answered on the phone, but Twilio could not get the call script'));
  assert.ok(c.transcript.some((t) => t.text === 'Twilio: completed, 5 s, SIP 200, answered by not reported'));
  assert.ok(!JSON.stringify(c).includes('9999999999'), 'no phone number is kept');
});

test('an answered call records that Twilio asked for the script', async () => {
  const id = newCall('Arjun');
  await twilioPost(`/api/twilio/voice?callId=${id}`, { CallStatus: 'in-progress', AnsweredBy: 'human' });
  await twilioPost(`/api/twilio/status?callId=${id}`, { CallStatus: 'completed', CallDuration: '12', SipResponseCode: '200' });
  const c = await callOf(id);
  assert.equal(c.phone.script.answeredBy, 'human');
  assert.ok(c.transcript.some((t) => t.text === 'Hung up before confirming'));
});

test('Twilio call facts come from the REST API with phone numbers hidden', async () => {
  const tw = fakeTwilio({ route: (url) => {
    if (/monitor\.twilio\.com\/v1\/Alerts\?/.test(url)) return { status: 200, body: { alerts: [{ sid: 'NOa1' }] } };
    if (/monitor\.twilio\.com\/v1\/Alerts\/NOa1/.test(url)) return { status: 200, body: { sid: 'NOa1', error_code: '11200', log_level: 'error', alert_text: 'Msg=HTTP+retrieval+failure+%2B919999999999', request_url: 'https://caretaker-seven.vercel.app/api/twilio/voice?callId=call_1', request_method: 'POST', response_body: '<Response><Hangup/></Response>' } };
    if (/Notifications\.json/.test(url)) return { status: 200, body: { notifications: [{ error_code: '13227', log: '0', message_text: 'Msg=Cannot+call+%2B919999999999' }] } };
    if (/Calls\.json\?PageSize/.test(url)) return { status: 200, body: { calls: [{ sid: 'CAzzz999888' }] } };
    return { status: 200, body: { sid: 'CAzzz999888', status: 'completed', duration: '5', answered_by: null, direction: 'outbound-api', to: '+919999999999', from: '+15550001111', start_time: 'Sat, 05 Dec 2026 08:08:09 +0000' } };
  } });
  try {
    const res = await fetch(`${base}/api/twilio/recent?limit=1`);
    assert.equal(res.status, 200);
    const out = await res.json();
    const text = JSON.stringify(out);
    assert.equal(out.calls[0].status, 'completed');
    assert.equal(out.calls[0].duration, 5);
    assert.equal(out.calls[0].sid, '...999888');
    assert.equal(out.calls[0].notifications[0].errorCode, '13227');
    assert.equal(out.calls[0].alerts[0].errorCode, '11200');
    assert.equal(out.calls[0].alerts[0].requestUrl, 'caretaker-seven.vercel.app/api/twilio/voice');
    assert.match(out.calls[0].alerts[0].responseBody, /Hangup/);
    assert.ok(!/9999999999|5550001111/.test(text), 'no phone number leaves the server');
  } finally { tw.restore(); }
});

test('the signature check accepts the raw form body and the arrival host, and logs a refusal', async () => {
  const id = newCall('Arjun');
  const fields = [['CallSid', 'CA1'], ['CallStatus', 'in-progress'], ['StirVerstat', 'TN-Validation-Passed-A'], ['CallToken', 'a+b/c=']];
  const body = new URLSearchParams(fields);
  const url = `${process.env.PUBLIC_URL}/api/twilio/voice?callId=${id}`;
  const sig = phoneVoice.signatureFromPairs(url, fields);
  const res = await fetch(`${base}/api/twilio/voice?callId=${id}`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-twilio-signature': sig }, body });
  assert.equal(res.status, 200);
  assert.match(await res.text(), /<Gather/);
  assert.equal((await callOf(id)).answered, true);

  const logged = [];
  const real = console.error;
  console.error = (...a) => logged.push(a.join(' '));
  try {
    const bad = await fetch(`${base}/api/twilio/voice?callId=${id}`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-twilio-signature': 'bm9wZQ==' }, body: 'CallSid=CA1&To=%2B919999999999' });
    assert.equal(bad.status, 403);
  } finally { console.error = real; }
  assert.ok(logged.some((l) => /twilio refused \/api\/twilio\/voice .*signature mismatch .*fields=CallSid,To/.test(l)), logged.join('\n'));
  assert.ok(!logged.join(' ').includes('9999999999'), 'no number in the log');
});

test('a refused Twilio key shows the exact Twilio code and message, with no number or account id', async () => {
  process.env.VOICE_MODE = 'phone';
  process.env.DEMO_CALL_TO = '+919999999999';
  const tw = fakeTwilio({ status: 401, body: { code: 20003, message: 'Authenticate', more_info: 'https://www.twilio.com/docs/errors/20003', status: 401 } });
  const tw2 = { restore: () => {} };
  const realErr = console.error; const logged = []; console.error = (...a) => logged.push(a.join(' '));
  try {
    const d = store.get();
    for (const c of d.calls) if (c.patientId === 'pat_51' && c.status !== 'ended') { c.status = 'ended'; c.outcome = 'missed'; }
    store.save();
    const res = await fetch(`${base}/api/twilio/call/pat_51`, { method: 'POST' });
    assert.equal(res.status, 400);
    const { error } = await res.json();
    assert.match(error, /Twilio call failed with 401 \(code 20003: Authenticate\)/);
    assert.match(error, /TWILIO_AUTH_TOKEN/);
    assert.ok(logged.some((l) => /code 20003/.test(l)));
  } finally { console.error = realErr; tw.restore(); tw2.restore(); delete process.env.VOICE_MODE; delete process.env.DEMO_CALL_TO; }
  const twilio = require('../server/adapters/twilio');
  const fakeId = 'AC' + 'ab'.repeat(16);
  assert.equal(twilio.hideNumbers(`Account ${fakeId} call +91 99999 99999`), 'Account AC... call the number');
});

test('Twilio asks for the call script without a signature: the call token lets it in, nothing else does', async () => {
  const id = newCall('Arjun');
  const post = (q) => fetch(`${base}/api/twilio/voice?${q}`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'CallSid=CA1&CallStatus=in-progress' });
  assert.equal((await post(`callId=${id}`)).status, 403, 'no signature, no token');
  assert.equal((await post(`callId=${id}&t=${'0'.repeat(32)}`)).status, 403, 'wrong token');
  assert.equal((await post(`callId=call_other&t=${phoneVoice.callToken(id)}`)).status, 403, 'another call\'s token');
  assert.equal((await callOf(id)).status, 'ringing');
  const ok = await post(`callId=${id}&t=${phoneVoice.callToken(id)}`);
  assert.equal(ok.status, 200);
  const xml = await ok.text();
  assert.match(xml, /<Gather /);
  assert.ok(xml.includes(`gather?callId=${id}&amp;t=${phoneVoice.callToken(id)}`), 'the next step carries the token too');
  assert.equal((await callOf(id)).answered, true);
});

test('PUBLIC_URL with a stray space, quote, line break or slash still makes one clean address', () => {
  const keep = process.env.PUBLIC_URL;
  try {
    for (const v of [' https://caretaker.example/ ', '"https://caretaker.example"', 'https://caretaker.example\n', 'https://caretaker.example//\r\n']) {
      process.env.PUBLIC_URL = v;
      assert.equal(phoneVoice.publicBase(), 'https://caretaker.example', JSON.stringify(v));
    }
  } finally { process.env.PUBLIC_URL = keep; }
});

// Twilio stub that refuses some parameter names the way a trial does, and answers call lookups.
function trialTwilio(refused, callStatus = 'completed') {
  const real = global.fetch; const tries = [];
  global.fetch = async (url, opts) => {
    const u = String(url);
    if (!/^https:\/\/(api|monitor)\.twilio\.com\//.test(u)) return real(url, opts);
    const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    if (opts && opts.method === 'POST') {
      const names = [...new Set([...new URLSearchParams(String(opts.body)).keys()])];
      tries.push(names);
      if (names.some((n) => refused.includes(n))) return json(400, { code: 21650, message: 'Invalid or disallowed parameters provided - trial accounts have limited parameter access, upgrade your account to unlock full functionality', status: 400 });
      return json(201, { sid: 'CAtrial' });
    }
    if (/Notifications\.json|monitor/.test(u)) return json(200, { notifications: [], alerts: [] });
    return json(200, { sid: 'CAtrial', status: callStatus, duration: '7', direction: 'outbound-api' });
  };
  return { tries, restore: () => { global.fetch = real; } };
}
async function placeReal() {
  const d = store.get();
  for (const c of d.calls) if (c.patientId === 'pat_51' && c.status !== 'ended') { c.status = 'ended'; c.outcome = 'missed'; }
  store.save();
  return fetch(`${base}/api/twilio/call/pat_51`, { method: 'POST' });
}

test('a trial that refuses status events gets the call with fewer parameters, never Method', async () => {
  process.env.VOICE_MODE = 'phone'; process.env.DEMO_CALL_TO = '+919999999999';
  const tw = trialTwilio(['StatusCallbackEvent']);
  try {
    const res = await placeReal();
    assert.equal(res.status, 200);
    assert.deepEqual(tw.tries, [['To', 'From', 'Url', 'StatusCallback', 'StatusCallbackEvent'], ['To', 'From', 'Url', 'StatusCallback']]);
    const c = await res.json();
    assert.equal(c.phone.poll, false, 'Twilio still reports the end');
  } finally { tw.restore(); delete process.env.VOICE_MODE; delete process.env.DEMO_CALL_TO; }
});

test('a trial that refuses StatusCallback too: the call is placed bare and its end comes from polling Twilio', async () => {
  process.env.VOICE_MODE = 'phone'; process.env.DEMO_CALL_TO = '+919999999999';
  const tw = trialTwilio(['StatusCallback', 'StatusCallbackEvent'], 'completed');
  try {
    const res = await placeReal();
    assert.equal(res.status, 200);
    const c = await res.json();
    assert.deepEqual(tw.tries.at(-1), ['To', 'From', 'Url']);
    assert.equal(c.phone.poll, true);
    const polled = await (await fetch(`${base}/api/twilio/calls/${c.id}/poll`, { method: 'POST' })).json();
    assert.equal(polled.status, 'ended');
    assert.equal(polled.outcome, 'missed', 'a poll never logs taken');
  } finally { tw.restore(); delete process.env.VOICE_MODE; delete process.env.DEMO_CALL_TO; }
});

test('a refusal that is not about parameters is not retried', async () => {
  process.env.VOICE_MODE = 'phone'; process.env.DEMO_CALL_TO = '+919999999999';
  const tw = fakeTwilio({ status: 400, body: { code: 21219, message: 'The number is unverified', status: 400 } });
  try {
    const res = await placeReal();
    assert.equal(res.status, 400);
    assert.match((await res.json()).error, /code 21219/);
    assert.equal(tw.sent.length, 1);
  } finally { tw.restore(); delete process.env.VOICE_MODE; delete process.env.DEMO_CALL_TO; }
});

test('voice style on the phone: no dead air between lines, and a slightly slow pace', async () => {
  const id = newCall('Meena');
  const ans = await twilioPost(`/api/twilio/voice?callId=${id}`);
  assert.match(ans.xml, /<\/Say><Say/, 'the identity question follows the greeting with no added gap');
  assert.doesNotMatch(ans.xml, /<Pause/, 'no whole-second pause verbs');
  assert.match(ans.xml, /<prosody rate="90%">/);
});

test('on the phone every key is accepted: a key with no meaning asks again', async () => {
  const id = newCall('Meena');
  await twilioPost(`/api/twilio/voice?callId=${id}`);
  const r = await twilioPost(`/api/twilio/gather?callId=${id}`, { Digits: '5' });
  assert.equal(r.status, 200);
  assert.match(r.xml, /<Gather/);
  assert.equal((await callOf(id)).status, 'active');
});

test('a call that runs past two minutes ends on the next turn', async () => {
  const id = newCall('Meena');
  await twilioPost(`/api/twilio/voice?callId=${id}`);
  const c = store.get().calls.find((x) => x.id === id);
  c.phone.script.at = new Date(Date.now() - 125000).toISOString();
  store.save();
  const r = await twilioPost(`/api/twilio/gather?callId=${id}`, { SpeechResult: 'yes', Confidence: '0.9' });
  assert.match(r.xml, /<Hangup\/>/);
  assert.equal((await callOf(id)).outcome, 'missed');
});

test('declining a real call on the page ends it through the Calls API', async () => {
  const id = newCall('Arjun');
  const c = store.get().calls.find((x) => x.id === id);
  c.phone = { sid: 'CA' + 'cd'.repeat(16), events: [], script: null };
  store.save();
  const tw = fakeTwilio({ status: 200, body: { status: 'completed' } });
  try {
    const t0 = Date.now();
    const res = await fetch(`${base}/api/calls/${id}/hangup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.equal(res.status, 200);
    assert.ok(Date.now() - t0 < 1000, 'under a second');
    assert.equal(tw.sent.length, 1);
    assert.equal(tw.sent[0].Status, 'canceled', 'a ringing call is canceled, not completed');
    assert.match(tw.urls[0], /\/Calls\/CA[0-9a-f]{32}\.json$/);
    const after = await callOf(id);
    assert.equal(after.status, 'ended');
    assert.equal(after.outcome, 'missed');
  } finally { tw.restore(); }
});

test('the gather log line shows the confidence Twilio heard', async () => {
  const id = newCall('Meena');
  await twilioPost(`/api/twilio/voice?callId=${id}`);
  await twilioPost(`/api/twilio/gather?callId=${id}`, { SpeechResult: 'yes', Confidence: '0.86' });
  const c = await callOf(id);
  const said = c.transcript.filter((t) => t.who === 'patient').at(-1);
  assert.equal(said.confidence, 0.86);
  assert.equal(said.label, 'Yes');
});

// Speech in every language: Twilio's default recognizer hears Telugu and Hindi, but heard Kannada
// as silence. Languages with a "gather" entry use that model; one silence falls back to the default.
test('Kannada uses the speech model from its language file, and falls back after a silence', async () => {
  store.get().patients.find((x) => x.name.startsWith('Meena')).lang = 'kn';
  store.save();
  const id = newCall('Meena');
  const first = (await twilioPost(`/api/twilio/voice?callId=${id}`)).xml;
  assert.match(first, /<Gather input="speech dtmf" numDigits="1" timeout="6" speechTimeout="1" speechModel="deepgram_nova-3" bargeIn="false" language="kn"/);
  const second = (await twilioPost(`/api/twilio/gather?callId=${id}&silence=1`)).xml;
  assert.match(second, /speechTimeout="auto"/, 'after a silence: the default recognizer');
  assert.doesNotMatch(second, /speechModel=/);
  assert.match(second, /language="kn-IN"/);
});

test('Telugu and Hindi keep the default recognizer that works on live calls', async () => {
  for (const name of ['Arjun', 'Lakshmi']) {
    const xml = (await twilioPost(`/api/twilio/voice?callId=${newCall(name)}`)).xml;
    assert.match(xml, /speechTimeout="auto" bargeIn="false"/, name);
    assert.doesNotMatch(xml, /speechModel=/, name);
  }
});

test('every speech model in a language file is one Twilio accepts, with a language code', () => {
  const lang = require('../server/lang');
  const allowed = /^(default|numbers_and_commands|phone_call|experimental_conversations|experimental_utterances|googlev2_(long|short|telephony|telephony_short|chirp_3)|deepgram_nova-[23])$/;
  const withModel = lang.codes().filter((c) => lang.get(c).gather);
  assert.deepEqual(withModel.sort(), ['bn', 'en', 'gu', 'kn', 'ml', 'mr', 'or', 'pa', 'ta']);
  for (const c of withModel) {
    const g = lang.get(c).gather;
    assert.match(g.speechModel, allowed, c);
    // multi: one recognizer for English and Hindi together, Deepgram Nova-3 only.
    assert.match(g.language, g.language === 'multi' ? /^multi$/ : /^[a-z]{2}(-[A-Za-z]+)*$/, c);
    if (g.language === 'multi') assert.equal(g.speechModel, 'deepgram_nova-3', c);
  }
});

// Feedback, 13 Dec: a "no" said again during the pause after a reply was taken as the answer to
// the next question. A spoken question has no barge-in, and an open question waits two seconds.
test('no barge-in on spoken questions; a yes or no question waits one second, a time question two', async () => {
  store.get().patients.find((x) => x.name.startsWith('Meena')).lang = 'ta';
  store.save();
  const id = newCall('Meena');
  const first = (await twilioPost(`/api/twilio/voice?callId=${id}`)).xml;
  assert.match(first, /bargeIn="false"/);
  assert.match(first, /speechTimeout="1"/, 'identity is a yes or no question');
  await twilioPost(`/api/twilio/gather?callId=${id}`, { SpeechResult: 'ஆமாம்', Confidence: '0.9' });
  const when = (await twilioPost(`/api/twilio/gather?callId=${id}`, { SpeechResult: 'இல்லை நான் பிஸியாக இருக்கிறேன்', Confidence: '0.9' })).xml;
  assert.match(when, /speechTimeout="2"/, 'a time takes longer to say');
  assert.match(when, /bargeIn="false"/);
});

// 13 Dec: a patient on an English call steps out and answers in Hindi. The English call listens for
// English and Hindi together, so the Hindi is heard; the call goes on in Hindi; the patient's own
// language changes only on a second Hindi reply, or at once when they name the language.
test('an English call hears Hindi, moves to Hindi, and saves Hindi only on a second Hindi reply', async () => {
  const meena = () => store.get().patients.find((x) => x.name.startsWith('Meena'));
  meena().lang = 'en';
  store.save();
  const id = newCall('Meena');
  const first = (await twilioPost(`/api/twilio/voice?callId=${id}`)).xml;
  assert.match(first, /speechModel="deepgram_nova-3" bargeIn="false" language="multi"/, 'English and Hindi in one recognizer');
  await twilioPost(`/api/twilio/gather?callId=${id}`, { SpeechResult: 'yes', Confidence: '0.9' });
  const switched = (await twilioPost(`/api/twilio/gather?callId=${id}`, { SpeechResult: 'मैं अभी बाहर हूँ, बाद में कॉल करो', Confidence: '0.9' })).xml;
  let c = await callOf(id);
  assert.equal(c.lang, 'hi', 'the call is in Hindi now');
  assert.equal(c.turn.say.at(-1).lineId, 'askCallbackWhen', 'busy with no time: asks when');
  assert.match(switched, /language="hi-IN"/, 'the next question listens in Hindi');
  assert.doesNotMatch(switched, /speechModel=/, 'with the Hindi recognizer that works on live calls');
  assert.equal(meena().lang, 'en', 'one Hindi line does not change the patient yet');
  await twilioPost(`/api/twilio/gather?callId=${id}`, { SpeechResult: 'दस मिनट बाद कॉल करना', Confidence: '0.9' });
  c = await callOf(id);
  assert.equal(c.outcome, 'postponed');
  assert.equal(meena().lang, 'hi', 'a second Hindi reply: Hindi from now on');
  assert.ok(c.transcript.some((t) => /Hindi saved as the patient's language/.test(t.text || '')));
});

test('one Hindi line and then English keeps the patient in English; naming Hindi saves it at once', async () => {
  const meena = () => store.get().patients.find((x) => x.name.startsWith('Meena'));
  meena().lang = 'en';
  store.save();
  const id = newCall('Meena');
  await twilioPost(`/api/twilio/voice?callId=${id}`);
  await twilioPost(`/api/twilio/gather?callId=${id}`, { SpeechResult: 'haan main hi hoon, bolo', Confidence: '0.9' });
  assert.equal((await callOf(id)).lang, 'hi');
  assert.equal(meena().lang, 'en', 'not saved after one line');
  const named = newCall('Meena');
  await twilioPost(`/api/twilio/voice?callId=${named}`);
  assert.equal((await callOf(named)).lang, 'en', 'the next call starts in the patient\'s own language');
  await twilioPost(`/api/twilio/gather?callId=${named}`, { SpeechResult: 'Hindi mein baat karo', Confidence: '0.9' });
  assert.equal(meena().lang, 'hi', 'asked for Hindi by name: saved at once');
  meena().lang = 'ta';
  store.save();
});
