'use strict';
// Research prototype changes: the call says who is calling, the read-back names the tablet, dose
// problems go to a nurse, every record is labelled self-reported, the patient controls sharing and
// call times, and each call carries its study condition.
const test = require('node:test');
const assert = require('node:assert/strict');
const { seed } = require('../server/seed');
const flow = require('../server/flow');
const M = require('../server/model');
const T = require('../server/time');
const { report } = require('../server/report');

const fresh = () => seed(new Date('2026-11-28T03:00:00Z'));
const pat = (db, name) => db.patients.find((p) => p.name.startsWith(name));
const ringAndAnswer = (db, name) => flow.answer(db, flow.startNext(db, pat(db, name).id));

test('every call opens by naming Caretaker as an automated assistant and the hospital', () => {
  for (const name of ['Lakshmi', 'Arjun', 'Meena']) {
    const db = fresh();
    const call = ringAndAnswer(db, name);
    assert.equal(call.turn.say[0].lineId, 'intro');
    assert.equal(call.turn.say[0].en, 'Hello, this is Caretaker, an automated assistant calling for Sample City Hospital.');
    assert.ok(call.turn.say[0].text.includes('Sample City Hospital'), `${name}: hospital named in the call language`);
  }
});

test('a patient-initiated call says who it is, without "calling for"', () => {
  for (const name of ['Lakshmi', 'Arjun', 'Meena']) {
    const db = fresh();
    const call = flow.callIn(db, pat(db, name).id);
    assert.equal(call.initiatedBy, 'patient');
    assert.equal(call.status, 'active');
    assert.equal(call.turn.say[0].lineId, 'introInbound');
    assert.equal(call.turn.say[0].en, 'Hello, this is Caretaker, an automated assistant.');
    assert.ok(!call.turn.say[0].text.includes('Sample City Hospital'), `${name}: no hospital on an inbound call`);
  }
});

test('the opening names Caretaker in every language', () => {
  const fs = require('fs');
  const path = require('path');
  const dir = path.join(__dirname, '..', 'server', 'lang');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json'))) {
    const L = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    for (const id of ['intro', 'introInbound']) {
      assert.ok(L.lines[id], `${f} has ${id}`);
      assert.ok(!/Care Taker/.test(L.lines[id]), `${f} ${id} uses the old brand`);
    }
    assert.ok(!L.lines.introInbound.includes('{hospital}'), `${f} introInbound names no hospital`);
  }
});

test('the read-back names the medicine, colour and shape from the prescription', () => {
  const db = fresh();
  const call = ringAndAnswer(db, 'Lakshmi');
  flow.reply(db, call, { text: 'yes I took it' });
  const [rb, ask] = call.turn.say;
  assert.equal(rb.lineId, 'readbackRx');
  assert.match(rb.en, /Amoxiclav, the white long tablet, at \d\d:\d\d/);
  assert.ok(rb.text.includes('Amoxiclav'), 'medicine name in the Telugu line');
  assert.equal(ask.lineId, 'confirmAsk');
});

test('a prescription without colour and shape falls back to the plain read-back', () => {
  const db = fresh();
  const p = pat(db, 'Meena');
  const rx = db.prescriptions.find((r) => r.patientId === p.id);
  rx.colour = null; rx.shape = null;
  const call = ringAndAnswer(db, 'Meena');
  flow.reply(db, call, { text: 'taken' });
  assert.deepEqual(call.turn.say.map((l) => l.lineId), ['readback']);
});

for (const [text, kind] of [['I took it twice by mistake', 'doubleDose'], ['I took the wrong tablet', 'wrongDose'], ['not sure if I took it', 'unsure']]) {
  test(`"${text}" logs no dose, records it, raises an urgent nurse flag and says a nurse will call`, () => {
    const db = fresh();
    const logs = db.doseLogs.length;
    const call = ringAndAnswer(db, 'Meena');
    flow.reply(db, call, { text });
    assert.equal(db.doseLogs.length, logs, 'never logged as taken');
    assert.equal(call.outcome, 'doseProblem');
    assert.equal(M.slot(db, call.slotId).status, 'flagged');
    const ev = db.doseEvents.at(-1);
    assert.equal(ev.kind, kind);
    assert.equal(ev.words, text);
    assert.equal(ev.source, 'Self-reported by patient');
    const flag = db.flags.at(-1);
    assert.equal(flag.type, 'doseProblem');
    assert.equal(M.FLAG_LABELS[flag.type], 'Urgent: dose problem');
    assert.ok(call.turn.say.some((l) => l.lineId === 'nurseShortly' && l.en === 'A nurse will call you shortly.'));
  });
}

test('"not sure" at the read-back also goes to a nurse instead of logging', () => {
  const db = fresh();
  const logs = db.doseLogs.length;
  const call = ringAndAnswer(db, 'Meena');
  flow.reply(db, call, { text: 'taken' });
  flow.reply(db, call, { text: 'actually I dont remember' });
  assert.equal(db.doseLogs.length, logs);
  assert.equal(call.outcome, 'doseProblem');
});

test('dose lines never give advice about the medicine', () => {
  const en = require('../server/lang/en.json');
  for (const id of ['intro', 'readbackRx', 'confirmAsk', 'nurseShortly']) {
    assert.doesNotMatch(en.lines[id], /\b(take another|skip|do not take|should|stop taking)\b/i, id);
  }
});

test('every dose log and report is labelled self-reported by patient', () => {
  const db = fresh();
  const call = ringAndAnswer(db, 'Meena');
  flow.reply(db, call, { text: 'taken' });
  flow.reply(db, call, { text: 'yes' });
  for (const l of db.doseLogs) assert.equal(l.source, 'Self-reported by patient');
  const r = report(db, pat(db, 'Meena').id);
  assert.equal(r.source, 'Self-reported by patient');
  for (const q of r.quotes) assert.equal(q.source, 'Self-reported by patient');
});

test('flags sort into groups: needs a person, wrong dose, missed dose, unreachable, reschedule, other', () => {
  const types = ['reading', 'stoppedEarly', 'reschedule', 'notReachable', 'missed', 'doseProblem', 'urgent'];
  const flags = types.map((type, i) => ({ type, status: 'open', createdAt: `2026-11-28T0${i}:00:00Z` }));
  assert.deepEqual(M.sortFlags(flags).map((f) => f.type), [...types].reverse());
  assert.deepEqual(M.FLAG_GROUPS.map((g) => g.label), ['Needs a person now', 'Wrong dose', 'Missed dose', 'Unreachable', 'Reschedule', 'Other']);
  assert.equal(M.groupOf('doseProblem').label, 'Wrong dose');
  assert.equal(M.groupOf('missed').label, 'Missed dose');
  assert.equal(M.groupOf('notReachable').label, 'Unreachable');
  assert.equal(M.groupOf('reschedule').label, 'Reschedule');
  const all = M.FLAG_GROUPS.flatMap((g) => g.types).sort();
  assert.deepEqual(all, Object.keys(M.FLAG_ORDER).sort(), 'every flag type is in exactly one group');
});

test('each call records the study condition, and neutral tone uses the plain lines', () => {
  const db = fresh();
  const arjun = pat(db, 'Arjun');
  assert.deepEqual(arjun.study.tone, 'neutral');
  const call = ringAndAnswer(db, 'Arjun');
  assert.deepEqual(call.condition, { tone: 'neutral', initiative: 'patient' });
  assert.ok(call.transcript.some((t) => t.who === 'system' && /Study condition: tone neutral/.test(t.text)));
  flow.reply(db, call, { text: 'le li' });
  flow.reply(db, call, { text: 'haan' });
  const ids = call.turn.say.map((l) => l.lineId);
  assert.ok(ids.includes('confirmedNeutral'), ids.join());
  assert.deepEqual(db.doseLogs.at(-1).condition, { tone: 'neutral', initiative: 'patient' });

  const db2 = fresh();
  const c2 = ringAndAnswer(db2, 'Lakshmi');
  assert.deepEqual(c2.condition, { tone: 'warm', initiative: 'agent' });
  flow.reply(db2, c2, { text: 'yes' });
  flow.reply(db2, c2, { text: 'yes' });
  assert.ok(c2.turn.say.some((l) => l.lineId === 'confirmed'));
});

test('patient-chosen call times set when the patient is called', () => {
  const db = fresh();
  const meena = pat(db, 'Meena');
  const s = db.slots.find((x) => x.patientId === meena.id && x.slot === 'breakfast');
  assert.equal(T.timeOf(s.due), '08:30');
  const lakshmi = pat(db, 'Lakshmi');
  lakshmi.callTimes = { breakfast: '07:00' };
  assert.equal(M.slotTime(db, lakshmi.id, 'breakfast'), '09:00', 'agent initiative ignores patient times');
});

test('call in is refused when the next dose is on a later day', () => {
  const db = fresh();
  const arjun = pat(db, 'Arjun');
  for (const s of db.slots) if (s.patientId === arjun.id && s.date === T.dateOf(db.clock)) s.status = 'taken';
  const before = db.clock;
  assert.throws(() => flow.callIn(db, arjun.id), /No dose is due today/);
  assert.equal(db.clock, before, 'clock does not move');
});

test('End during a call logs nothing and puts the dose back to pending', () => {
  const db = fresh();
  const logs = db.doseLogs.length;
  const call = ringAndAnswer(db, 'Meena');
  flow.reply(db, call, { text: 'taken' });
  assert.equal(call.stage, 'confirm');
  flow.hangUp(db, call);
  assert.equal(db.doseLogs.length, logs, 'a read-back without yes is never logged');
  assert.equal(call.status, 'ended');
  assert.equal(call.outcome, 'hungUp');
  assert.equal(M.slot(db, call.slotId).status, 'pending');
  assert.ok(call.transcript.some((t) => t.who === 'system' && /ended the call.*nothing logged/.test(t.text)));
  assert.throws(() => flow.hangUp(db, call), /not active/);
});
