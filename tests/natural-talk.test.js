'use strict';
// A dose call that talks the way people do (third round, from a real test call): a greeting is
// answered and not taken for a question, a yes said with when and how is still a yes, "is this the
// right one?" asks for a photo of the pack, and the words fit who answers and what is used.
const test = require('node:test');
const assert = require('node:assert/strict');
const { seed } = require('../server/seed');
const flow = require('../server/flow');
const T = require('../server/time');
const { parse } = require('../server/intents');
const { toDose } = require('./helpers');

const fresh = () => seed(new Date('2026-11-28T03:00:00Z'));
const who = (db, name) => db.patients.find((p) => p.name.startsWith(name));
const ring = (db, p) => flow.answer(db, flow.startNext(db, p.id));
const english = (db, name = 'Arjun') => { const p = who(db, name); p.lang = 'en'; return p; };
const ids = (call) => call.turn.say.map((l) => l.lineId);
const said = (call) => call.turn.say.map((l) => l.en).join(' ');
const heard = (call) => [...call.transcript].reverse().find((t) => t.who === 'patient');
const logsOf = (db, call) => db.doseLogs.filter((l) => l.callId === call.id);
const flagsOf = (db, call) => db.flags.filter((f) => f.slotId === call.slotId);
const rxOf = (db, p) => db.prescriptions.find((r) => r.patientId === p.id && r.status !== 'cancelled');

test('a greeting at the start is answered with who is calling and the question again, never with "I cannot advise"', () => {
  for (const hello of ['How can I help you?', 'hello', 'Hello?', 'hi', 'good morning', 'who is calling']) {
    const db = fresh();
    const call = ring(db, english(db));
    flow.reply(db, call, { text: hello });
    assert.equal(heard(call).intent, 'greeting', hello);
    assert.deepEqual(ids(call), ['hello', 'askIdentity'], hello);
    assert.equal(call.stage, 'identity');
    assert.equal(flagsOf(db, call).length, 0, 'a greeting is not a health question for the nurse');
    assert.equal(call.unclear, 0, 'and it does not count towards the keypad');
  }
});

test('a third greeting in a row gets the question alone, and the call goes on from a yes', () => {
  const db = fresh();
  const call = ring(db, english(db));
  flow.reply(db, call, { text: 'hello' });
  flow.reply(db, call, { text: 'hello?' });
  flow.reply(db, call, { text: 'who is this' });
  assert.deepEqual(ids(call), ['askIdentity']);
  flow.reply(db, call, { text: 'Yeah' });
  assert.equal(call.stage, 'consent');
  flow.reply(db, call, { text: 'Yeah, tell me' });
  assert.equal(call.stage, 'ask', '"yeah, tell me" is a yes to "is this a good time?"');
});

test('a yes that says when or how it was taken is still a clear yes', () => {
  const phrases = ['Yeah, I took it in the morning, after breakfast.', 'Yeah, yeah, I took it in the morning, after breakfast.', 'yes I took it just now after my dinner',
    'I have taken it at 9 with water', 'took it an hour ago', 'yes, already taken today morning', 'yes took it with milk', 'I had it after lunch'];
  for (const text of phrases) {
    const db = fresh();
    const call = ring(db, english(db));
    toDose(flow, db, call);
    flow.reply(db, call, { text });
    assert.equal(heard(call).intent, 'taken', text);
    assert.equal(call.stage, 'confirm', `${text}: it goes to the check, and is logged only after the yes there`);
    assert.equal(logsOf(db, call).length, 0);
    flow.reply(db, call, { text: 'yes' });
    assert.equal(logsOf(db, call).length, 1, text);
  }
});

test('a yes that also says no, asks something, or is about another day is still not a clear yes', () => {
  for (const text of ['yeah I took it or maybe not', 'I took it but should I take another', 'yes no I did not take it', 'I took it yesterday', 'I took my tablet before going to bed last night']) {
    const db = fresh();
    const call = ring(db, english(db));
    toDose(flow, db, call);
    flow.reply(db, call, { text });
    flow.reply(db, call, { text: 'hmm' });
    assert.equal(logsOf(db, call).length, 0, text);
  }
});

test('"is this the right one?" asks for a photo of the pack, tells the nurse and logs nothing, in each language', () => {
  const cases = [['en', 'Arjun', ['yes', 'yes'], "Yeah, I took it, but I'm not sure. Can you check whether this is the right one?"],
    ['en', 'Arjun', ['yes', 'yes'], "I'm not sure whether the tablet I took is the same one"],
    ['hi', 'Arjun', ['हाँ', 'हाँ'], 'ले ली, पर पता नहीं सही दवा है या नहीं'],
    ['te', 'Lakshmi', ['అవును', 'అవును'], 'వేసుకున్నాను కానీ ఇది సరైన మందేనా'],
    ['ta', 'Arjun', ['ஆமா', 'ஆமா'], 'சாப்பிட்டேன் ஆனால் இது சரியான மாத்திரையா']];
  for (const [code, name, yes, doubt] of cases) {
    const db = fresh();
    const p = who(db, name);
    p.lang = code;
    const call = ring(db, p);
    for (const y of yes) flow.reply(db, call, { text: y });
    assert.equal(call.stage, 'ask', `${code}: reached the dose question`);
    flow.reply(db, call, { text: doubt });
    assert.equal(heard(call).intent, 'checkMedicine', `${code}: ${doubt}`);
    assert.equal(call.status, 'ended');
    assert.equal(call.outcome, 'checkMedicine');
    assert.deepEqual(ids(call), ['sendPhoto', 'tellingTeam', 'goodbye']);
    assert.equal(call.wantPhoto, true, 'the patient\'s phone offers the photo at once');
    assert.equal(logsOf(db, call).length, 0, 'nothing is logged as taken');
    const [flag] = flagsOf(db, call);
    assert.deepEqual([flag.type, flag.severity, flag.intent, flag.words], ['checkTablet', 'medium', 'checkMedicine', doubt]);
    assert.match(flag.reason, /Asked to send a photo of the pack/);
  }
});

test('the photo line is said in every language, in short sentences, and asks one thing', () => {
  const lang = require('../server/lang');
  for (const code of lang.codes()) {
    const l = lang.line(code, 'sendPhoto');
    assert.ok(l.text && l.text.length > 10, code);
    assert.match(l.en, /^If you are comfortable, please send a photo of the box, bottle or strip\. We will check it\.$/);
    for (const sentence of l.en.split(/(?<=[.?])\s+/)) assert.ok(sentence.split(/\s+/).length < 15, `${code}: "${sentence}" is under 15 words`);
  }
});

test('feeling unwell is heard before the doubt, and a bare "check" or "which tablet" is not a doubt about the medicine', () => {
  const db = fresh();
  const call = ring(db, english(db));
  toDose(flow, db, call);
  flow.reply(db, call, { text: 'I took it but I am not sure it is the right one and I feel dizzy' });
  assert.equal(call.outcome, 'urgent');
  assert.equal(call.wantPhoto, undefined);
  for (const text of ['let me check the strip', 'which tablet', 'check', 'I will check and tell you']) assert.notEqual(parse(text, { lang: 'en' }).intent, 'checkMedicine', text);
});

test('for a young child the parent or carer is asked, by the child\'s name', () => {
  const db = fresh();
  const p = english(db);
  p.age = 6;
  p.name = 'Arjun Rao';
  const call = ring(db, p);
  assert.deepEqual(ids(call), ['hello', 'testCall', 'askCarer']);
  assert.match(said(call), /Arjun/);
  assert.doesNotMatch(said(call), /Am I speaking with Arjun\?/, 'the child is not asked for');
  toDose(flow, db, call);
  assert.deepEqual(ids(call), ['aboutDoseChild', 'askTakenChild']);
  assert.match(said(call), /Has Arjun taken it\?|Has Arjun taken/);
  flow.reply(db, call, { text: 'yes he took it' });
  flow.reply(db, call, { text: 'yes' });
  assert.equal(logsOf(db, call).length, 1);
  assert.match(call.turn.say[0].en, /I have noted Arjun took/);
  // One year older than the limit, the patient answers for themselves.
  const db2 = fresh();
  const p2 = english(db2);
  p2.age = 13;
  assert.deepEqual(ids(ring(db2, p2)), ['hello', 'testCall', 'askIdentity']);
});

test('something put on the skin is asked about as used, never as a tablet, and its next call is a reminder', () => {
  const db = fresh();
  const p = english(db);
  const rx = rxOf(db, p);
  Object.assign(rx, { medicine: 'Moisturising Cream', dose: '', use: 'applied', form: 'cream', optional: true });
  delete rx.tablet;
  const call = ring(db, p);
  toDose(flow, db, call);
  assert.deepEqual(ids(call), ['aboutUse', 'askUsed']);
  assert.doesNotMatch(said(call), /tablet/i);
  flow.reply(db, call, { text: 'yes I applied it' });
  assert.deepEqual(ids(call), ['readbackUse'], 'no tablet check for a cream: the read-back is the check');
  flow.reply(db, call, { text: 'yes' });
  assert.deepEqual(ids(call), ['confirmedUsed', 'nextReminder', 'goodbye']);
  assert.match(said(call), /I have noted you used your Moisturising Cream\./);
  assert.doesNotMatch(said(call), /tablet/i);
  assert.equal(logsOf(db, call).length, 1);
  assert.ok(call.transcript.some((t) => /Logged: Used \(self reported\)/.test(t.note || t.text || '')), 'the note says used');
});

test('a call made long after the dose time reads back without a clock time', () => {
  const setUp = (minutesLate) => {
    const db = fresh();
    const p = english(db);
    // A medicine with no tablet details on file, so the check is the read-back itself.
    Object.assign(rxOf(db, p), { medicine: 'Zzzmed', tablet: undefined });
    const ringing = flow.startNext(db, p.id);
    db.clock = T.addMinutes(db.clock, minutesLate);
    const call = flow.answer(db, ringing);
    toDose(flow, db, call);
    flow.reply(db, call, { text: 'yes I took it' });
    return call;
  };
  assert.deepEqual(ids(setUp(0)), ['readback']);
  assert.match(said(setUp(0)), /at \d+(:\d+)? [ap]m/);
  const late = setUp(300);
  assert.deepEqual(ids(late), ['readbackPlain']);
  assert.doesNotMatch(said(late), /\d [ap]m/, 'a tablet taken this morning is not read back as taken at the time of the call');
});

test('on the real clock, dose times that passed long ago with no call are marked not known, with one flag', () => {
  const db = fresh();
  const p = who(db, 'Arjun');
  const mine = db.slots.filter((x) => x.patientId === p.id && x.status === 'pending').sort((a, b) => a.due.localeCompare(b.due));
  db.clock = T.addMinutes(mine[1].due, flow.STALE_HOURS * 60 + 5);
  const before = db.flags.length;
  flow.closeStale(db, p.id);
  assert.deepEqual([mine[0].status, mine[0].notCalled, mine[1].status, mine[1].notCalled], ['missed', true, 'missed', true]);
  assert.equal(mine[2].status, 'pending', 'a dose still to come is untouched');
  assert.equal(db.flags.length, before + 1, 'one flag for all of them');
  assert.match(db.flags[db.flags.length - 1].reason, /2 dose times passed with no call made\. Nothing is known about those doses/);
  assert.equal(db.doseLogs.filter((l) => mine.slice(0, 2).some((x) => x.id === l.slotId)).length, 0, 'nothing is logged as taken or not taken');
});
