'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { seed } = require('../server/seed');
const flow = require('../server/flow');
const M = require('../server/model');

const fresh = () => seed(new Date('2026-11-28T03:00:00Z'));
const pid = (db, name) => db.patients.find((p) => p.name.startsWith(name)).id;
const { toDose } = require('./helpers');
// Answered, and past the identity and consent questions: the dose question is next.
const ringAndAnswer = (db, name) => toDose(flow, db, flow.answer(db, flow.startNext(db, pid(db, name))));

test('taken is logged only after yes', () => {
  const db = fresh();
  const logs = db.doseLogs.length;
  const call = ringAndAnswer(db, 'Lakshmi');
  flow.reply(db, call, { text: 'వేసుకున్నాను' });
  assert.equal(call.stage, 'confirm');
  assert.equal(db.doseLogs.length, logs, 'nothing logged before the yes');
  flow.reply(db, call, { text: 'అవును' });
  assert.equal(db.doseLogs.length, logs + 1);
  assert.equal(call.outcome, 'taken');
  assert.deepEqual(call.turn.say.slice(-2).map((l) => l.lineId), ['nextDose', 'goodbye']);
  assert.match(call.turn.say.at(-2).en, /Your next dose is this afternoon at 1:30 pm/);
});

test('no at the read-back asks again and logs nothing', () => {
  const db = fresh();
  const logs = db.doseLogs.length;
  const call = ringAndAnswer(db, 'Meena');
  M.rxOf(db, M.slot(db, call.slotId).prescriptionId).medicine = 'Paracetamol'; // no tablet details: the read-back
  flow.reply(db, call, { text: 'yes' });
  flow.reply(db, call, { text: 'illai' });
  assert.equal(call.stage, 'ask');
  assert.equal(db.doseLogs.length, logs);
});

test('unclear twice goes to keypad, no key flags the care team', () => {
  const db = fresh();
  const call = ringAndAnswer(db, 'Meena');
  flow.reply(db, call, { text: 'hmm' });
  flow.reply(db, call, { silence: true });
  assert.equal(call.turn.expect, 'key');
  assert.equal(db.misheard.filter((m) => m.callId === call.id).length, 2);
  flow.key(db, call, null);
  assert.equal(call.outcome, 'missed');
  assert.ok(db.flags.some((f) => f.slotId === call.slotId && f.type === 'missed'));
});

test('keypad 1 still needs the read-back confirmation', () => {
  const db = fresh();
  const logs = db.doseLogs.length;
  const call = ringAndAnswer(db, 'Meena');
  flow.key(db, call, '1');
  assert.equal(db.doseLogs.length, logs);
  flow.key(db, call, '1');
  assert.equal(db.doseLogs.length, logs + 1);
});

test('halfway reminder from the middle day of the course', () => {
  const db = fresh();
  const call = ringAndAnswer(db, 'Meena');
  assert.ok(call.turn.say.some((l) => l.lineId === 'progress'));
  const call2 = ringAndAnswer(db, 'Lakshmi');
  assert.ok(!call2.turn.say.some((l) => l.lineId === 'progress'));
});

test('three rings without answer is missed, two in a row is not reachable', () => {
  const db = fresh();
  const id = pid(db, 'Lakshmi');
  for (let slotN = 0; slotN < 2; slotN++) {
    const call = flow.startNext(db, id);
    for (let i = 0; i < flow.MAX_RINGS; i++) flow.decline(db, call);
    assert.equal(call.outcome, 'missed');
  }
  assert.ok(db.flags.some((f) => f.patientId === id && f.type === 'notReachable' && f.status === 'open'));
});

test('later reschedules by the minutes heard, fourth postpone flags', () => {
  const db = fresh();
  const id = pid(db, 'Arjun');
  let call = ringAndAnswer(db, 'Arjun');
  const before = db.clock;
  flow.reply(db, call, { text: 'aadha ghanta baad' });
  const slot = db.slots.find((s) => s.id === call.slotId);
  assert.equal(slot.status, 'postponed');
  assert.equal(Date.parse(slot.due) - Date.parse(before), 30 * 60000);
  for (let i = 0; i < 3; i++) {
    call = flow.answer(db, flow.startNext(db, id));
    flow.reply(db, call, { text: 'baad mein' });
  }
  assert.equal(slot.status, 'missed');
  assert.ok(db.flags.some((f) => f.slotId === slot.id && /Postponed/.test(f.reason)));
});

test('stopped asks why and flags stopped early with the reason', () => {
  const db = fresh();
  const call = ringAndAnswer(db, 'Arjun');
  flow.reply(db, call, { text: 'I feel fine, I have stopped' });
  assert.equal(call.stage, 'reason');
  flow.reply(db, call, { text: 'skin is clear now' });
  const f = db.flags.find((x) => x.slotId === call.slotId);
  assert.equal(f.type, 'stoppedEarly');
  assert.equal(f.why, 'skin is clear now');
});

test('unwell raises an urgent flag with the exact words', () => {
  const db = fresh();
  const call = ringAndAnswer(db, 'Arjun');
  flow.reply(db, call, { text: 'haan le li, lekin chakkar aa raha hai' });
  const f = db.flags.find((x) => x.slotId === call.slotId);
  assert.equal(f.type, 'urgent');
  assert.equal(f.words, 'haan le li, lekin chakkar aa raha hai');
  assert.equal(db.doseLogs.filter((l) => l.callId === call.id).length, 0);
});

test('stop calls cancels future slots and blocks new calls', () => {
  const db = fresh();
  const id = pid(db, 'Meena');
  const call = ringAndAnswer(db, 'Meena');
  flow.key(db, call, '9');
  flow.key(db, call, '9');
  assert.equal(db.slots.filter((s) => s.patientId === id && s.status === 'pending').length, 0);
  assert.throws(() => flow.startNext(db, id), /stop calls/);
});

// "Twice" or "again" is never the tablet count: on a two-tablet dose it still goes to the nurse.
test('two tablets prescribed: took two is the dose, took it twice or again is a double dose', () => {
  const cases = [
    ['Arjun', 'do goliyan le li', 'confirm'], ['Arjun', 'galti se do baar le li', 'urgent'], ['Arjun', 'दोबारा ले ली', 'urgent'],
    ['Lakshmi', 'రెండు మాత్రలు వేసుకున్న', 'confirm'], ['Lakshmi', 'రెండు సార్లు వేసుకున్నాను', 'urgent'],
  ];
  for (const [name, text, want] of cases) {
    const db = fresh();
    const call = ringAndAnswer(db, name);
    M.rxOf(db, M.slot(db, call.slotId).prescriptionId).tablets = 2;
    const logs = db.doseLogs.length;
    flow.reply(db, call, { text });
    if (want === 'confirm') assert.equal(call.stage, 'confirm', `${text}: the right count goes to the read-back`);
    else {
      assert.equal(call.outcome, 'urgent', `${text}: a double dose goes to the nurse`);
      assert.ok(db.flags.some((f) => f.callId === call.id || (f.slotId === call.slotId && f.intent === 'doubleDose')), `${text}: double dose flag raised`);
    }
    assert.equal(db.doseLogs.length, logs, `${text}: nothing logged`);
  }
});
