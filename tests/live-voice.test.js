'use strict';
// Live voice: the VoiceAdapter rules, its fallback to the simulated voice, the live silence rule,
// fixed lines for recorded clips, VOICE_MODE and the Sarvamapi key name.
const test = require('node:test');
const assert = require('node:assert/strict');
const { seed } = require('../server/seed');
const flow = require('../server/flow');
const lang = require('../server/lang');
const keys = require('../server/adapters/keys');

const adapter = import('../public/js/voice-adapter.mjs');
const fresh = () => seed(new Date('2026-11-28T03:00:00Z'));
const pid = (db, name) => db.patients.find((p) => p.name.startsWith(name)).id;
const { toDose } = require('./helpers');
// Answered, and past the identity and consent questions: the dose question is next.
const ringAndAnswer = (db, name) => toDose(flow, db, flow.answer(db, flow.startNext(db, pid(db, name))));

test('?voice=browser works only when the server allows live voice', async () => {
  const { resolveMode } = await adapter;
  assert.deepEqual(resolveMode('simulated', ''), { mode: 'simulated', notice: '' });
  assert.equal(resolveMode('simulated', '?voice=browser').mode, 'simulated');
  assert.match(resolveMode('simulated', '?voice=browser').notice, /Live voice is off/);
  assert.equal(resolveMode('browser', '').mode, 'browser');
  assert.equal(resolveMode('browser', '?voice=browser').mode, 'browser');
  assert.equal(resolveMode('browser', '?voice=simulated').mode, 'simulated');
  assert.equal(resolveMode('phone', '').mode, 'browser', 'phone mode includes live voice in the browser');
  assert.equal(resolveMode('phone', '?voice=simulated').mode, 'simulated');
});

test('VOICE_MODE defaults to simulated and ignores unknown values', () => {
  const before = process.env.VOICE_MODE;
  try {
    delete process.env.VOICE_MODE;
    assert.equal(keys.voiceMode(), 'simulated');
    process.env.VOICE_MODE = ' Browser ';
    assert.equal(keys.voiceMode(), 'browser');
    process.env.VOICE_MODE = 'loud';
    assert.equal(keys.voiceMode(), 'simulated');
  } finally {
    if (before === undefined) delete process.env.VOICE_MODE; else process.env.VOICE_MODE = before;
  }
});

test('only fixed lines are marked for recorded clips', () => {
  assert.equal(lang.line('en', 'testCall').fixed, true);
  assert.equal(lang.line('te', 'nurseComing').fixed, true);
  assert.equal(lang.line('en', 'goodbye').fixed, true);
  assert.equal(lang.line('en', 'hello', { hospital: 'City Hospital' }).fixed, false, 'the hospital name is spoken fresh');
  assert.equal(lang.line('en', 'confirmed', { name: 'Meena', medicine: 'Cefuroxime' }).fixed, false, 'a medicine name is spoken fresh');
  assert.equal(lang.line('en', 'askIdentity', { name: 'Meena' }).fixed, false);
  assert.equal(lang.line('te', 'readback', { slot: 'breakfast', time: '08:30' }).fixed, false);
  assert.equal(lang.line('en', 'aboutDose', { slot: 'lunch', medicine: 'Cefuroxime' }).fixed, false);
  assert.equal(lang.line('en', 'unclear').fixed, true);
});

test('live voice plays a clip only for a fixed line with an .mp3', async () => {
  const { liveClip } = await adapter;
  const fixed = lang.line('te', 'goodbye');
  assert.equal(liveClip(fixed, ['goodbye.mp3']), '/audio/te/goodbye.mp3');
  assert.equal(liveClip(fixed, ['goodbye.mp4']), null, 'old .mp4 clips are for the simulated voice only');
  assert.equal(liveClip(lang.line('te', 'confirmed', { name: 'Lakshmi', medicine: 'Amoxiclav' }), ['confirmed.mp3']), null, 'never a clip for a medicine name');
  const identity = lang.line('te', 'askIdentity', { name: 'Lakshmi' });
  assert.equal(liveClip(identity, ['askIdentity.mp3']), null, 'a line with a name is always spoken fresh');
});

test('barge-in counts new words, not the speaker echo', async () => {
  const { isBargeIn } = await adapter;
  const line = 'Have you taken your breakfast tablets?';
  assert.equal(isBargeIn('have you taken your', line), false);
  assert.equal(isBargeIn('tablet', line), false);
  assert.equal(isBargeIn('yes I took it', line), true);
  assert.equal(isBargeIn('', line), false);
  assert.equal(isBargeIn('అవును', 'మీ మాత్రలు వేసుకున్నారా?'), true);
  assert.equal(isBargeIn('మాత్రలు', 'మీ మాత్రలు వేసుకున్నారా?'), false);
});

test('the read-back echoed back by the speaker is never taken as a yes', async () => {
  const { looksLikeEcho } = await adapter;
  const readback = lang.line('en', 'readback', { slot: 'breakfast', time: '08:30' }).text;
  assert.equal(looksLikeEcho('is that right say yes or press 1', readback), true);
  assert.equal(looksLikeEcho('yes', readback), false, 'a short real yes is kept');
  assert.equal(looksLikeEcho('yes I took it after breakfast', readback), false, 'new words mean the patient');
  const te = lang.line('te', 'readback', { slot: 'breakfast', time: '08:30' }).text;
  assert.equal(looksLikeEcho(te, te), true);
});

function fakeVoice(name, { failOn = null } = {}) {
  const log = [];
  return {
    log,
    interrupted: false,
    async start() { log.push('start'); if (failOn === 'start') throw new Error(`${name} start failed`); },
    async play(line) { log.push(`play:${line.lineId}`); if (failOn === 'play') throw new Error('Sarvam TTS failed with 500'); return name; },
    async listen() { log.push('listen'); if (failOn === 'listen') return { error: 'network' }; return { text: 'yes' }; },
    stop() { log.push('stop'); },
    end() { log.push('end'); },
  };
}

test('a voice service error falls back to the simulated voice, once, without ending the call', async () => {
  const { withFallback } = await adapter;
  const live = fakeVoice('live', { failOn: 'play' });
  const sim = fakeVoice('sim');
  const notices = [];
  const vx = withFallback(live, sim, (err) => notices.push(err.message));
  assert.equal(vx.mode, 'browser');
  await vx.start();
  assert.equal(await vx.play({ lineId: 'greeting' }), 'sim', 'the same line is still spoken');
  assert.equal(vx.mode, 'simulated');
  assert.equal(await vx.play({ lineId: 'askTaken' }), 'sim');
  assert.deepEqual(await vx.listen(), { text: 'yes' });
  assert.deepEqual(notices, ['Sarvam TTS failed with 500'], 'the screen is told once');
  assert.deepEqual(live.log, ['start', 'play:greeting', 'stop']);
});

test('a network error while listening falls back to the simulated voice', async () => {
  const { withFallback } = await adapter;
  const notices = [];
  const vx = withFallback(fakeVoice('live', { failOn: 'listen' }), fakeVoice('sim'), (err) => notices.push(err.message));
  assert.deepEqual(await vx.listen(), { text: 'yes' });
  assert.equal(vx.mode, 'simulated');
  assert.deepEqual(notices, ['network']);
});

test('a blocked microphone at the start falls back before the first line', async () => {
  const { withFallback } = await adapter;
  const notices = [];
  const live = fakeVoice('live', { failOn: 'start' });
  const vx = withFallback(live, fakeVoice('sim'), (err) => notices.push(err.message));
  await vx.start();
  assert.equal(vx.mode, 'simulated');
  assert.equal(await vx.play({ lineId: 'greeting' }), 'sim');
  assert.ok(!live.log.includes('play:greeting'));
  assert.equal(notices.length, 1);
});

test('live silence: the question again slower, then the keypad, then unreachable', () => {
  const db = fresh();
  const call = ringAndAnswer(db, 'Meena');
  const logs = db.doseLogs.length;
  flow.reply(db, call, { silence: true, live: true });
  assert.equal(call.status, 'active');
  assert.equal(call.turn.expect, 'speech');
  assert.equal(call.turn.say[0].lineId, 'askTaken');
  assert.equal(call.turn.say[0].slow, true, 'repeated slower');
  flow.reply(db, call, { silence: true, live: true });
  assert.equal(call.turn.expect, 'key');
  assert.equal(call.turn.say[0].lineId, 'keypad');
  flow.key(db, call, null);
  assert.equal(call.status, 'ended');
  assert.equal(call.outcome, 'missed');
  assert.equal(call.turn.say[0].lineId, 'noKey');
  assert.equal(db.doseLogs.length, logs, 'silence never logs a dose');
  assert.ok(db.flags.some((f) => f.slotId === call.slotId && f.type === 'missed' && /Unreachable/.test(f.reason)));
});

test('live silence after a misheard reply still asks once before the keypad', () => {
  const db = fresh();
  const call = ringAndAnswer(db, 'Meena');
  flow.reply(db, call, { text: 'hmm', live: true });
  assert.equal(call.turn.say[0].lineId, 'unclear');
  flow.reply(db, call, { silence: true, live: true });
  assert.equal(call.status, 'active', 'the first silence gets its one reprompt');
  flow.reply(db, call, { silence: true, live: true });
  assert.equal(call.stage, 'keypad');
});

test('simulated silence is unchanged: two unclear turns go to the keypad', () => {
  const db = fresh();
  const call = ringAndAnswer(db, 'Meena');
  flow.reply(db, call, { silence: true });
  flow.reply(db, call, { silence: true });
  assert.equal(call.status, 'active');
  assert.equal(call.turn.expect, 'key');
});

test('the Sarvam key is also read from the Sarvamapi name', () => {
  const { execFileSync } = require('child_process');
  const out = execFileSync(process.execPath, ['-e', "console.log(require('./server/adapters/keys').status().sarvam)"],
    { cwd: require('path').join(__dirname, '..'), env: { PATH: process.env.PATH, Sarvamapi: 'test-value' } }).toString().trim();
  assert.equal(out, 'true');
  const none = execFileSync(process.execPath, ['-e', "console.log(require('./server/adapters/keys').status().sarvam)"],
    { cwd: require('path').join(__dirname, '..'), env: { PATH: process.env.PATH } }).toString().trim();
  assert.equal(none, 'false');
});

test('a double dose is never logged as taken: urgent nurse flag, in English and Telugu', () => {
  for (const [name, said] of [['Arjun', 'I took two'], ['Lakshmi', 'రెండు మాత్రలు వేసుకున్నాను'], ['Meena', 'double dose']]) {
    const db = fresh();
    const call = ringAndAnswer(db, name);
    const logs = db.doseLogs.length;
    flow.reply(db, call, { text: said, live: true });
    assert.equal(call.outcome, 'urgent', said);
    assert.equal(db.doseLogs.length, logs, `${said}: nothing logged`);
    const f = db.flags.find((x) => x.slotId === call.slotId && x.type === 'urgent');
    assert.equal(f && f.reason, 'Wrong dose: says they took more than prescribed');
    assert.equal(call.turn.say[0].lineId, 'nurseNow');
    assert.equal(call.turn.say[0].en, 'Thank you for telling me. I am letting your nurse know now.');
  }
});

test('a double dose said at the read-back also goes to a nurse, not to taken', () => {
  const db = fresh();
  const call = ringAndAnswer(db, 'Arjun');
  const logs = db.doseLogs.length;
  flow.reply(db, call, { text: 'I took it' });
  assert.equal(call.stage, 'confirm');
  flow.reply(db, call, { text: 'yes I took two' });
  assert.equal(call.outcome, 'urgent');
  assert.equal(db.doseLogs.length, logs);
});

test('every language understands a double dose', () => {
  const { parse } = require('../server/intents');
  for (const code of lang.codes()) {
    const words = lang.get(code).keywords.doubleDose;
    assert.ok(words && words.length, `${code} has double-dose words`);
    for (const w of words) assert.equal(parse(w, { lang: code }).intent, 'doubleDose', `${code}: "${w}"`);
  }
});

test('echo rejection: the speaker\'s own words and low-confidence results are not acted on', async () => {
  const { echoOfPrompt, rejectHeard } = await adapter;
  const greet = 'Hello. This is Care Taker, an automated assistant from City Hospital after-care. This is a test call. Am I speaking with Lakshmi?';
  assert.equal(echoOfPrompt('My speaking with', greet), true);
  assert.equal(echoOfPrompt('good time', 'Is this a good time to talk for a minute?'), true);
  assert.equal(echoOfPrompt('are you taking off', 'I am calling about your after-dinner Amoxiclav tablet. Have you taken it?'), true);
  assert.equal(echoOfPrompt('yes', 'Is that right? Say yes or press 1.'), false, 'a short answer is never an echo');
  assert.equal(echoOfPrompt('అవును', 'అవును అని చెప్పండి'), false);
  assert.equal(echoOfPrompt('yes I took it', 'Have you taken it?'), false);
  assert.equal(rejectHeard({ text: 'yes', confidence: 0.4 }), 'low');
  assert.equal(rejectHeard({ text: 'yes', confidence: null }), '', 'no score is not a low score');
  assert.equal(rejectHeard({ text: 'yes', confidence: 0.9 }, 'Have you taken it?'), '');
});
