'use strict';
// The dose call as a state machine. The server owns it so every screen sees the same call,
// and so a real phone line (Twilio) can drive the same flow as the browser phone.
//
// Stages (the script, docs/DEMO_SCRIPT and server/script/dose-call.js):
//   identity (D1) -> consent (D2) -> ask (D3) -> confirm (D4, tablet check) -> ended (D5)
//   side stages: callbackWhen, takeNow, reason, keypad, stopConfirm
// Rule: a dose is logged only after a spoken "yes" or a pressed 1. Nothing is guessed as taken.
const T = require('./time');
const M = require('./model');
const lang = require('./lang');
const { parse, LABELS, saysTwo, clearYes, DEFAULT_MINUTES, partOfDay, PART_TIMES, readCount } = require('./intents');
const script = require('./script/dose-call');
const { detect, shouldSwitch } = require('./langdetect');

// One ring, the same as a real phone call: no answer or a decline marks the dose missed and tells
// the care team at once. Raise MAX_RINGS to ring again RETRY_MINUTES later instead.
const MAX_RINGS = 1;      // rings before a slot is missed
const RETRY_MINUTES = 10; // simulated gap between rings, when MAX_RINGS is above 1
const MAX_POSTPONES = 3;
const OFFER_MINUTES = 20; // not taken yet: call back in 20 minutes
// "When are you free? For example, say in 30 minutes." An "okay" to that question means the
// example. Keep it the same as the number in the askWhenFree line.
const WHEN_EXAMPLE_MINUTES = 30;
const COUNT_EVERY_DAYS = 7; // the tablet count is asked about once a week (see tabletCountDue)
const MAX_CALL_SECONDS = script.style.maxCallSeconds;

class FlowError extends Error {}

function nextSlotFor(db, patientId) {
  return db.slots
    .filter((s) => s.patientId === patientId && (s.status === 'pending' || s.status === 'postponed'))
    .sort((a, b) => a.due.localeCompare(b.due))[0] || null;
}

function activeCall(db, patientId) {
  return db.calls.find((c) => c.patientId === patientId && c.status !== 'ended') || null;
}

function note(call, db, text) { call.transcript.push({ who: 'system', text, at: db.clock }); }

// "Next slot": ring the phone for this patient's next dose. On the simulated clock the clock moves
// to that dose's time; on the real-time clock the call is made now.
function startNext(db, patientId) {
  const p = M.patient(db, patientId);
  if (!p) throw new FlowError('Patient not found');
  if (!p.verified) throw new FlowError('A nurse has not verified this patient yet');
  if (p.callsStopped) throw new FlowError('This patient asked to stop calls');
  const open = activeCall(db, patientId);
  if (open) return open;
  if (db.realTime) closeStale(db, patientId);
  const s = nextSlotFor(db, patientId);
  if (!s) throw new FlowError('No doses left in this course');
  if (s.due > db.clock && !db.realTime) db.clock = s.due;
  return ring(db, p, s);
}

// On the real-time clock nobody rings a dose at its time unless a page is open to do it, so dose
// times pile up behind the clock. A call is never about one of those: a dose time more than
// STALE_HOURS old is closed as not called, and the nurse is told once how many there were.
const STALE_HOURS = 6;
const READBACK_NEAR_MINUTES = 90;
function closeStale(db, patientId) {
  const before = T.addMinutes(db.clock, -STALE_HOURS * 60);
  const old = db.slots.filter((x) => x.patientId === patientId && (x.status === 'pending' || x.status === 'postponed') && x.due < before);
  if (!old.length) return;
  for (const x of old) { x.status = 'missed'; x.notCalled = true; delete x.callBack; }
  M.addFlag(db, { patientId, slotId: old[old.length - 1].id, type: 'missed',
    reason: `${old.length} dose ${old.length === 1 ? 'time' : 'times'} passed with no call made. Nothing is known about ${old.length === 1 ? 'that dose' : 'those doses'}` });
}

function ring(db, p, s, why = '') {
  s.status = 'calling';
  delete s.callBack; // a call for this dose now: any call-back asked for earlier is this one
  const call = {
    id: M.nextId(db, 'call'), patientId: p.id, slotId: s.id, status: 'ringing', rings: 1, answered: false,
    startedAt: db.clock, endedAt: null, outcome: null, stage: null, unclear: 0, keypadMode: false, lang: p.lang,
    seq: 0, turn: null, transcript: [], via: 'browser',
  };
  note(call, db, `${why}Ringing at ${T.twelve(db.clock)} for the ${s.slot} dose, day ${s.day}`);
  db.calls.push(call);
  return call;
}

// On the real-time clock, a call the patient asked to have later rings by itself when it is due.
// Only those: a dose's own time never rings by itself, so nobody gets a call they did not ask for.
function dueCallbacks(db) {
  if (!db.realTime) return [];
  return db.slots.filter((s) => {
    if (s.status !== 'postponed' || !s.callBack || s.due > db.clock) return false;
    const p = M.patient(db, s.patientId);
    return p && p.verified && !p.callsStopped && !activeCall(db, p.id);
  });
}

// A call-back whose real call could not be placed: it never rang, so it is taken back, and the dose
// waits for the next call ("Next slot" or "Call real phone"). It is not tried again by itself.
function callBackNotPlaced(db, callId) {
  const i = db.calls.findIndex((c) => c.id === callId);
  if (i < 0) return;
  const s = M.slot(db, db.calls[i].slotId);
  db.calls.splice(i, 1);
  if (s && s.status === 'calling') s.status = 'postponed';
}

// Rings for a due call-back. The call is a real phone call again if the patient asked on one.
function startCallBack(db, s) {
  const p = M.patient(db, s.patientId);
  const asked = s.callBack;
  const call = ring(db, p, s, 'Calling back as asked. ');
  call.callBack = { via: asked.via, at: asked.at };
  return call;
}

function decline(db, call, why = 'Declined') {
  if (call.status !== 'ringing') throw new FlowError('Call is not ringing');
  note(call, db, `${why} (ring ${call.rings} of ${MAX_RINGS})`);
  if (call.rings < MAX_RINGS) {
    call.rings += 1;
    if (!db.realTime) db.clock = T.addMinutes(db.clock, RETRY_MINUTES);
    note(call, db, `Ringing again at ${T.twelve(db.clock)}`);
    return call;
  }
  const s = M.slot(db, call.slotId);
  missSlot(db, s, MAX_RINGS === 1 ? `${why}, rang once` : `Rang ${MAX_RINGS} times, no answer`);
  call.status = 'ended';
  call.outcome = 'missed';
  call.endedAt = db.clock;
  return call;
}

// A real phone call ended on the phone (declined, not answered, or hung up) before a dose was
// confirmed. It is logged as missed: nothing counts as taken without a yes. `report` is Twilio's
// status (a word, or the facts from its status report) and is written down as Twilio gave it.
function phoneEnded(db, call, report) {
  const r = typeof report === 'string' ? { status: report } : (report || {});
  const status = r.status || '';
  if (call.status === 'ended') return call;
  if (call.doseLogged) return endAfterDose(db, call, 'Hung up after the dose was logged');
  const why = call.answered ? 'Hung up before confirming'
    : ({ busy: 'Declined on the phone', 'no-answer': 'Not answered on the phone', canceled: 'Call cancelled', failed: 'Call could not connect',
      // Twilio says the call was picked up, but our call script never reached it, so nothing was
      // said or asked. The Twilio line below says what Twilio reported.
      completed: 'Answered on the phone, but Twilio could not get the call script' }[status] || 'Not answered on the phone');
  note(call, db, why);
  note(call, db, twilioLine(r));
  missSlot(db, M.slot(db, call.slotId), why);
  call.status = 'ended';
  call.outcome = 'missed';
  call.endedAt = db.clock;
  return call;
}

// "Twilio: completed, 5 s, SIP 200, answered by not reported" (never a phone number).
function twilioLine(r) {
  const parts = [r.status || 'no status'];
  if (r.duration !== null && r.duration !== undefined) parts.push(`${r.duration} s`);
  if (r.sip) parts.push(`SIP ${r.sip}`);
  parts.push(`answered by ${r.answeredBy || 'not reported'}`);
  if (r.errorCode) parts.push(`error ${r.errorCode}`);
  return `Twilio: ${parts.join(', ')}`;
}

function missSlot(db, s, reason) {
  s.status = 'missed';
  M.addFlag(db, { patientId: s.patientId, slotId: s.id, type: 'missed', reason });
  const prev = db.slots
    .filter((x) => x.patientId === s.patientId && x.due < s.due && x.id !== s.id && x.status !== 'pending' && x.status !== 'cancelled')
    .sort((a, b) => b.due.localeCompare(a.due))[0];
  const alreadyOpen = db.flags.some((f) => f.patientId === s.patientId && f.type === 'notReachable' && f.status === 'open');
  if (prev && prev.status === 'missed' && !alreadyOpen) {
    const p = M.patient(db, s.patientId);
    const fam = p.family && p.family.name ? ` Family: ${p.family.name} (${p.family.relation}), ${p.family.phone}.` : '';
    M.addFlag(db, { patientId: s.patientId, slotId: s.id, type: 'notReachable', reason: `2 doses missed in a row.${fam}` });
  }
}

// ---- turns -------------------------------------------------------------

function ctx(db, call) {
  const p = M.patient(db, call.patientId);
  const s = M.slot(db, call.slotId);
  const rx = M.rxOf(db, s.prescriptionId);
  // The call's own language: it can move during the call before the patient's record does.
  return { p, s, rx, code: call.lang || p.lang };
}

function say(db, call, lines, expect) {
  call.seq += 1;
  call.turn = { seq: call.seq, say: lines, expect, stage: call.stage };
  for (const l of lines) call.transcript.push({ who: 'bot', lineId: l.lineId, text: l.text, en: l.en, at: db.clock, slow: l.slow || undefined, timeAt: l.timeAt, timeRef: l.timeRef });
  return call;
}

// The words fit what the medicine is and who is listening. Something put on the skin or hair is
// "used", never "taken", and has no tablet to check or count. A young child's phone is in a
// grown-up's hands: the call speaks to the parent or carer and asks about the child by name.
// Each case has its own lines in the script (server/script/dose-call.js).
const USED = { aboutDose: 'aboutUse', askTaken: 'askUsed', askAgain: 'askUsedAgain', unclear: 'unclearUsed', readback: 'readbackUse', readbackOtherTime: 'readbackUseOther',
  readbackPlain: 'readbackPlainUse', confirmed: 'confirmedUsed', nextDose: 'nextReminder', goodbyeDone: 'goodbyeDoneUse' };
const CHILD = { askIdentity: 'askCarer', aboutDose: 'aboutDoseChild', askTaken: 'askTakenChild', askAgain: 'askAgainChild', unclear: 'unclearChild', readback: 'readbackChild',
  readbackOtherTime: 'readbackOtherChild', readbackPlain: 'readbackPlainChild', confirmed: 'confirmedChild', nextDose: 'nextDoseChild', checkStrip: 'checkStripChild', progress: 'progressChild', sorryUnwell: 'sorryUnwellChild' };
const applied = (rx) => !!rx && (rx.use === 'applied' || rx.use === 'used'); // not a tablet: it is "used"
const lineFor = (p, rx, id) => (applied(rx) && USED[id]) || (M.carerAnswers(p) && CHILD[id]) || id;
const firstName = (p) => String((p && p.name) || '').split(' ')[0];
// One line of this call, in its language.
function line(db, call, id, vars = {}) {
  const { p, rx, code } = ctx(db, call);
  return lang.line(code, lineFor(p, rx, id), { name: firstName(p), ...vars });
}
// A question is remembered, so silence, an unclear reply or a language change can ask it again.
function q(db, call, id, vars = {}) {
  const { p, rx, code } = ctx(db, call);
  call.q = { lineId: lineFor(p, rx, id), vars: { name: firstName(p), ...vars } };
  return lang.line(code, call.q.lineId, call.q.vars);
}
function again(db, call, { slow = false } = {}) {
  const { p, rx, code } = ctx(db, call);
  const x = call.q || { lineId: lineFor(p, rx, 'askTaken'), vars: { name: firstName(p), ...doseVars(db, call) } };
  return { ...lang.line(code, x.lineId, x.vars), slow: slow || undefined };
}
const expectNow = (call) => (call.keypadMode ? 'key' : 'speech');

// One tablet or more: the script says "tablet" or "tablets".
const tabletCount = (rx) => Number(rx && rx.tablets) || 1;

// What the tablet looks like, from the prescription, or from the sample pharmacy list by medicine
// name. Null when nothing is known: the call then reads the dose back instead.
function tabletVars(rx) {
  if (!rx) return null;
  const known = script.sampleTablets[String(rx.medicine || '').toLowerCase()] || {};
  const t = { ...known, ...(rx.tablet || {}) };
  if (!t.colour || !t.shape) return null;
  return { colour: t.colour, shape: t.shape, strip: t.strip || 'silver', box: t.box || `${rx.medicine} ${String(rx.dose || '').replace(/\s*mg$/i, '')}`.trim(), count: tabletCount(rx) };
}

function doseVars(db, call) {
  const { s, rx } = ctx(db, call);
  return { slot: s.slot, medicine: rx.medicine, count: tabletCount(rx) };
}

// The next dose, said as people say it: "tonight at 8:30 pm", "aaj raat 8:30 baje". The words are
// those of the dose that is next: a reminder for a cream, a dose for a tablet.
function nextDoseLine(db, code, next) {
  const p = M.patient(db, next.patientId);
  return lang.line(code, lineFor(p, M.rxOf(db, next.prescriptionId), 'nextDose'), { name: firstName(p), at: next.due, ref: db.clock });
}

function finish(db, call, outcome, lines, { bye = true } = {}) {
  const { p, rx, code } = ctx(db, call);
  // A dose already logged in this call stays the call's outcome; how it ended is noted.
  if (call.doseLogged && outcome !== 'taken') {
    note(call, db, `Ended as ${outcome}, after the dose was logged`);
    call.endedAs = outcome;
    outcome = 'taken';
  }
  const next = p.callsStopped ? null : nextSlotFor(db, p.id);
  let close = [];
  if (bye && !p.callsStopped) {
    if (!next) close = [lang.line(code, lineFor(p, rx, 'goodbyeDone'))];
    // A next dose whose time has already passed is not promised as a call "then".
    else close = outcome === 'taken' && next.due > db.clock ? [nextDoseLine(db, code, next), lang.line(code, 'goodbye')] : [lang.line(code, 'goodbye')];
  }
  call.stage = 'ended';
  call.status = 'ended';
  call.outcome = outcome;
  call.endedAt = db.clock;
  return say(db, call, [...lines, ...close], 'none');
}

// D1: greeting and identity check. The medicine is never named before the patient is confirmed.
function answer(db, call) {
  if (call.status !== 'ringing') throw new FlowError('Call is not ringing');
  const { p, rx, code } = ctx(db, call);
  call.status = 'active';
  call.answered = true;
  call.stage = 'identity';
  note(call, db, `Answered at ${T.twelve(db.clock)}`);
  // The greeting names the hospital on the prescription this call is about (see M.hospitalFor).
  return say(db, call, [lang.line(code, 'hello', { hospital: M.hospitalFor(p, rx) }), lang.line(code, 'testCall'),
    q(db, call, 'askIdentity')], 'speech');
}

// D2: consent.
function askConsent(db, call, prefix = []) {
  call.stage = 'consent';
  call.unclear = 0;
  return say(db, call, [...prefix, q(db, call, 'askConsent')], expectNow(call));
}

// D3: the dose question. From the halfway day on, the patient hears how far along they are.
function askDose(db, call, prefix = []) {
  const { s, rx, code } = ctx(db, call);
  const first = !call.askedDose;
  call.askedDose = true;
  call.stage = 'ask';
  call.unclear = 0;
  const lines = [...prefix];
  if (first && !applied(rx) && s.day >= Math.ceil(rx.days / 2)) lines.push(line(db, call, 'progress', { n: s.day, total: rx.days }));
  lines.push(line(db, call, 'aboutDose', doseVars(db, call)));
  lines.push(q(db, call, 'askTaken', doseVars(db, call)));
  // Where phone speech recognition is weak for the language, the keys are offered at once.
  if (first && lang.get(code).leadWithKeypad) lines.push(lang.line(code, 'keypad'));
  return say(db, call, lines, expectNow(call));
}

// D4: confirm the tablet by its colour, shape, strip and box, or read the dose back.
function confirmStep(db, call, words, prefix = [], { otherTime = false, english } = {}) {
  const { s, rx, code } = ctx(db, call);
  call.stage = 'confirm';
  call.unclear = 0;
  call.pendingTaken = { at: db.clock, words, ...(otherTime ? { otherTime: true, english: english || null } : {}) };
  if (otherTime) return say(db, call, [...prefix, q(db, call, 'readbackOtherTime', { slot: s.slot, medicine: rx.medicine, count: tabletCount(rx) })], expectNow(call));
  // Something put on has no tablet to describe: what was said is read back instead.
  const t = applied(rx) ? null : tabletVars(rx);
  if (t) return say(db, call, [...prefix, lang.line(code, 'justToBeSure'), q(db, call, 'tabletCheck', t)], expectNow(call));
  // "You took it at 11 pm" is wrong for a tablet taken after breakfast: a call made well away from
  // the dose's own time reads the dose back without a clock time.
  const near = Math.abs(Date.parse(db.clock) - Date.parse(s.due)) <= READBACK_NEAR_MINUTES * 60000;
  return say(db, call, [...prefix, q(db, call, near ? 'readback' : 'readbackPlain', { slot: s.slot, medicine: rx.medicine, at: db.clock, count: tabletCount(rx) })], expectNow(call));
}

// D5: logged as "Taken (self reported)": the patient said it, nobody saw it.
function logDose(db, call, confirmWords, via, prefix = []) {
  const { s, code } = ctx(db, call);
  s.status = 'taken';
  s.takenAt = call.pendingTaken.at;
  db.doseLogs.push({
    id: M.nextId(db, 'log'), slotId: s.id, patientId: s.patientId, prescriptionId: s.prescriptionId,
    medicine: s.medicine, slot: s.slot, day: s.day, takenAt: s.takenAt, loggedAt: db.clock,
    words: call.pendingTaken.words, confirmWords, via, callId: call.id, selfReported: true,
  });
  const { rx } = ctx(db, call);
  note(call, db, applied(rx) ? 'Logged: Used (self reported)' : 'Logged: Taken (self reported)');
  const done = line(db, call, 'confirmed', { medicine: rx.medicine });
  if (call.pendingTaken.otherTime) {
    // Taken at another time than the schedule: logged as said, and the nurse checks the timing.
    // Care Taker says nothing about whether that is all right: that is for the nurse.
    db.doseLogs[db.doseLogs.length - 1].otherTime = true;
    const sameDay = db.slots.filter((x) => x.patientId === s.patientId && x.id !== s.id && x.day === s.day && x.status === 'taken').map((x) => x.slot);
    const gist = call.pendingTaken.english ? ` Said: "${call.pendingTaken.english}".` : '';
    const also = sameDay.length ? ` Also logged as taken today: ${sameDay.join(', ')}.` : '';
    M.addFlag(db, { patientId: s.patientId, slotId: s.id, type: 'nurse', reason: `Took the ${s.slot} dose at another time than scheduled.${gist}${also}`,
      words: call.pendingTaken.words || null, intent: 'tookOtherTime' });
    note(call, db, 'Nurse told: dose taken at another time');
    return finish(db, call, 'taken', [...prefix, done, lang.line(code, 'tellingTeam')]);
  }
  call.doseLogged = true;
  if (tabletCountDue(db, call)) {
    call.stage = 'tabletCount';
    call.unclear = 0;
    note(call, db, 'Weekly tablet count asked');
    return say(db, call, [...prefix, done, q(db, call, 'askTabletsLeft', { medicine: rx.medicine })], 'speech');
  }
  return finish(db, call, 'taken', [...prefix, done]);
}

// ---- the weekly tablet count ----------------------------------------------------------
// Nobody sees a dose taken, so about once a week, after a dose is confirmed, the patient is asked
// how many tablets are left. The count is checked against the doses logged. A count that does not
// fit goes to the nurse; Care Taker never changes a log because of it, and never says a dose was
// missed, only that it may have been. Not on a keypad call, which cannot say a number.
function tabletCountDue(db, call) {
  const { p, s, rx } = ctx(db, call);
  if (call.keypadMode || p.callsStopped || !rx || rx.countAsk === false || applied(rx)) return false;
  if (rx.countAsk === 'next') return true; // the nurse asked for a count on the next call
  const last = (rx.counts || []).at(-1);
  const today = T.dateOf(db.clock);
  if (last) return T.daysBetween(T.dateOf(last.at), today) >= COUNT_EVERY_DAYS;
  return s.day > COUNT_EVERY_DAYS;
}

// The tablets that should be left, from the doses logged. Doses not logged as taken may or may
// not have been taken, so the count is a range: from all of them taken to none of them.
function countRange(db, rx) {
  const per = tabletCount(rx);
  const given = M.tabletsGiven(rx);
  const due = db.slots.filter((x) => x.prescriptionId === rx.id && (x.status === 'taken' || (x.due <= db.clock && x.status !== 'cancelled')));
  const taken = due.filter((x) => x.status === 'taken').length;
  const unsure = due.length - taken;
  return { given, per, taken, unsure, most: given - per * taken, least: Math.max(0, given - per * (taken + unsure)) };
}

function tabletCountReply(db, call, r, silence) {
  const { p, s, rx, code } = ctx(db, call);
  if (!silence && ['unwell', 'wantPerson', 'doubleDose'].includes(r.intent)) return urgent(db, call, r);
  if (!silence && r.intent === 'optOut') return optOut(db, call, r);
  const n = silence ? null : readCount(r.text, code);
  // A number is the answer to this question, whatever else the words could have meant.
  const mine = n === null ? null : [...call.transcript].reverse().find((t) => t.who === 'patient');
  if (mine && mine.intent === 'unclear') Object.assign(mine, { intent: 'count', label: `Count: ${n}`, reason: null });
  const range = countRange(db, rx);
  if (n === null || n > range.given) {
    // Not a number, or more than were given: asked once more, then left. Never a guess.
    call.unclear += 1;
    if (call.unclear < 2 && r.intent !== 'unsure') return say(db, call, [again(db, call)], 'speech');
    rx.counts = [...(rx.counts || []), { at: db.clock, left: null, words: r.text || null, callId: call.id }];
    if (n !== null) {
      countFlag(db, s, rx, range, n, 'above', r.text, `Said ${n} ${rx.medicine} left, more than the ${range.given} given.`,
        `You said ${n} tablets are left. We gave ${range.given}. Can you count them with me?`);
    }
    note(call, db, 'Tablet count: no number heard');
    return finish(db, call, 'taken', [lang.line(code, 'countOkay')]);
  }
  rx.counts = [...(rx.counts || []), { at: db.clock, left: n, most: range.most, least: range.least, words: r.text || null, callId: call.id }];
  if (rx.countAsk === 'next') rx.countAsk = undefined;
  const expected = range.most === range.least ? `${range.most}` : `${range.least} to ${range.most}`;
  if (n > range.most) {
    // More tablets left than the logs allow: a dose logged as taken may not have been.
    const doses = Math.ceil((n - range.most) / range.per);
    call.countFlag = { n, doses, least: range.least, most: range.most, words: r.text || null, reason: `${n} ${rx.medicine} left, expected ${expected}. About ${doses} dose${doses > 1 ? 's' : ''} logged as taken may have been missed.` };
    note(call, db, `Tablet count: ${n} left, expected ${expected}`);
    call.stage = 'countWhen';
    return say(db, call, [q(db, call, 'countMissed', { count: doses })], 'speech');
  }
  if (n < range.least) {
    // Fewer than the logs allow: extra doses, or tablets lost or shared. The nurse asks, not Care Taker.
    countFlag(db, s, rx, range, n, 'fewer', r.text, `${n} ${rx.medicine} left, expected ${expected}. Fewer than expected: extra doses, or tablets lost or shared.`,
      `As per our calculation, you have fewer tablets than expected. Did you take any extra?`);
    note(call, db, `Tablet count: ${n} left, expected ${expected}. Nurse told`);
    return finish(db, call, 'taken', [lang.line(code, 'tellingTeam')]);
  }
  note(call, db, `Tablet count: ${n} left, matches the doses logged`);
  return finish(db, call, 'taken', [lang.line(code, 'countMatches')]);
}

// "Do you remember when?" Whatever is said is written down for the nurse, as said.
function countWhenReply(db, call, r, silence) {
  const { s, rx } = ctx(db, call);
  moreFlag(db, call, s, rx, silence ? null : (r.english || r.text || null));
  if (!silence && ['unwell', 'wantPerson', 'doubleDose'].includes(r.intent)) return urgent(db, call, r);
  return finish(db, call, 'taken', [lang.line(ctx(db, call).code, 'tellingTeam')]);
}

// A tablet count flag for the nurse: the numbers, the patient's words, and words the nurse can
// use on the call back. Neither the call nor the nurse's line says "you missed": a count can be wrong.
function countFlag(db, s, rx, range, n, kind, words, reason, say, extra = {}) {
  return M.addFlag(db, { patientId: s.patientId, slotId: s.id, type: 'tabletCount', intent: 'tabletCount', reason, words: words || null, say,
    count: { left: n, least: range.least, most: range.most, given: range.given, taken: range.taken, unsure: range.unsure, per: range.per, kind, ...extra } });
}
function moreFlag(db, call, s, rx, when, ended = '') {
  const f = call.countFlag;
  const range = countRange(db, rx);
  const doses = f.doses === 1 ? 'one dose may have been' : `${f.doses} doses may have been`;
  return countFlag(db, s, rx, { ...range, least: f.least ?? range.least, most: f.most ?? range.most }, f.n, 'more', f.words,
    `${f.reason}${ended ? ` ${ended}` : ''}`,
    `As per our calculation, ${doses} missed. Can you tell me when?`, { doses: f.doses, when });
}

// The call ended on the phone after the dose was logged: the dose stays logged.
function endAfterDose(db, call, why) {
  note(call, db, why);
  if (call.stage === 'countWhen' && call.countFlag) {
    const s = M.slot(db, call.slotId);
    moreFlag(db, call, s, M.rxOf(db, s.prescriptionId), null, 'The call ended before they said when.');
  }
  call.status = 'ended';
  call.stage = 'ended';
  call.outcome = 'taken';
  call.endedAt = db.clock;
  return call;
}

function postpone(db, call, minutes, { count = true, lineId = 'postponeOk', prefix = [] } = {}) {
  const { s, code } = ctx(db, call);
  if (count && s.postpones >= MAX_POSTPONES) {
    missSlot(db, s, `Postponed ${MAX_POSTPONES} times`);
    return finish(db, call, 'missed', [...prefix, lang.line(code, 'postponeLimit')]);
  }
  if (count) s.postpones += 1;
  s.status = 'postponed';
  s.scheduledDue = s.scheduledDue || s.due;
  s.due = T.addMinutes(db.clock, minutes);
  // Remembered so the call-back rings by itself when due, on a real phone if this call was one.
  s.callBack = { at: s.due, via: call.via === 'twilio' ? 'twilio' : 'browser' };
  note(call, db, `Rescheduled to ${T.twelve(s.due)}`);
  // Moved far from its time ("at night" for a lunch dose): the nurse checks the timing. Facts only.
  const late = Math.round((Date.parse(s.due) - Date.parse(s.scheduledDue)) / 60000);
  if (late > 120) {
    const next = db.slots.filter((x) => x.patientId === s.patientId && x.id !== s.id && x.prescriptionId === s.prescriptionId
      && (x.status === 'pending' || x.status === 'postponed') && x.due <= s.due).sort((a, b) => a.due.localeCompare(b.due))[0];
    const clash = next ? ` That is at or after the next dose (${next.slot}, ${T.twelve(next.due)}).` : '';
    M.addFlag(db, { patientId: s.patientId, slotId: s.id, type: 'nurse',
      reason: `Will take the ${s.slot} dose at about ${T.twelve(s.due)}, later than scheduled (${T.twelve(s.scheduledDue)}).${clash}`, intent: 'later' });
  }
  // A short wait is said in minutes; a longer one as a time of day: "tonight at 9:00 pm".
  const said = minutes > 90 && lineId === 'postponeOk' ? lang.line(code, 'postponeAt', { at: s.due, ref: db.clock }) : lang.line(code, lineId, { minutes });
  return finish(db, call, 'postponed', [...prefix, said]);
}

// A wrong dose, a different tablet, side effects or a wish to talk to a person: never logged as
// taken, and a nurse calls back.
const URGENT_REASON = {
  unwell: 'Says they feel unwell or have side effects',
  doubleDose: 'Wrong dose: says they took more than prescribed',
  wrongMedicine: 'Wrong medicine: says it was a different tablet',
};
function urgent(db, call, r, prefix = []) {
  const { s, code } = ctx(db, call);
  if (!call.doseLogged) s.status = 'flagged'; // a dose already logged stays logged
  let reason = URGENT_REASON[r.intent] || 'Asked to talk to a person';
  if ((r.also || []).includes('doubleDose') && !rightCount(db, call, { matched: r.alsoMatched })) reason += '. Also says they took more than prescribed';
  M.addFlag(db, { patientId: s.patientId, slotId: s.id, type: 'urgent', reason, words: r.text || null, intent: r.intent });
  // Every urgent call ends the same way, matching the phone screen: a nurse will call, 108 if serious.
  const lead = { unwell: ['sorryUnwell'], doubleDose: ['nurseNow'], wrongMedicine: ['nurseNow'] }[r.intent] || [];
  return finish(db, call, 'urgent', [...prefix, ...[...lead, 'nurseComing', 'call108'].map((id) => line(db, call, id))]);
}

function optOut(db, call, r) {
  const { p, s, code } = ctx(db, call);
  p.callsStopped = true;
  p.callsStoppedAt = db.clock;
  for (const x of db.slots) if (x.patientId === p.id && (x.status === 'pending' || x.status === 'postponed')) x.status = 'cancelled';
  if (!call.doseLogged) s.status = 'cancelled';
  M.addFlag(db, { patientId: p.id, slotId: s.id, type: 'stoppedEarly', reason: 'Asked to stop the calls', words: r.text || null, intent: 'optOut' });
  return finish(db, call, 'optOut', [lang.line(code, 'optOut')]);
}

function wrongPerson(db, call, r) {
  const { s, code } = ctx(db, call);
  missSlot(db, s, 'Wrong person answered');
  note(call, db, `Wrong person (${r.text || 'said no'})`);
  return finish(db, call, 'wrongPerson', [lang.line(code, 'wrongPerson')], { bye: false });
}

// "Call me later" with no time: ask when, never guess one. A wait asked for during the dose
// question counts toward the limit of postpones; one asked for before it does not.
function askWhen(db, call, prefix = [], { count } = {}) {
  call.whenCounts = count !== undefined ? count : call.stage !== 'consent';
  call.pendingTaken = null;
  call.stage = 'callbackWhen';
  call.whenStep = 0;
  call.unclear = 0;
  return say(db, call, [...prefix, q(db, call, 'askCallbackWhen')], 'speech');
}
const laterNoTime = (r) => (r.intent === 'later' || r.intent === 'notEaten') && !r.minutesHeard;

// A health question is never answered: the nurse gets it, and the call goes on.
function healthQuestion(db, call, r) {
  const { s, code } = ctx(db, call);
  M.addFlag(db, { patientId: s.patientId, slotId: s.id, type: 'question', reason: 'Asked a health question', words: r.text || null, intent: 'question' });
  return say(db, call, [lang.line(code, 'askNurse'), again(db, call)], expectNow(call));
}

// "I took it, but I am not sure it is the right one. Can you check?" Care Taker cannot see the
// medicine, so it asks for a photo of the pack and tells the nurse. Nothing is logged as taken:
// which medicine it was is exactly what is not known. The page that follows the call offers the
// photo at once (call.wantPhoto), and the pack check does the rest (routes/lens.js).
function askPhoto(db, call, r) {
  const { s } = ctx(db, call);
  if (!call.doseLogged) s.status = 'flagged';
  call.wantPhoto = true;
  M.addFlag(db, { patientId: s.patientId, slotId: s.id, type: 'checkTablet', severity: 'medium', reason: 'Not sure it is the right medicine. Asked to send a photo of the pack',
    words: r.text || null, intent: 'checkMedicine' });
  note(call, db, 'Asked for a photo of the pack. Nurse told');
  return finish(db, call, 'checkMedicine', [line(db, call, 'sendPhoto'), line(db, call, 'tellingTeam')]);
}

function toKeypad(db, call) {
  const { code } = ctx(db, call);
  // Remember which question the keys answer: 1 means yes to it, never "taken" by itself.
  if (call.stage !== 'keypad') call.keypadFrom = call.stage;
  call.stage = 'keypad';
  call.keypadMode = true;
  return say(db, call, [lang.line(code, 'keypad')], 'key');
}

function unclear(db, call) {
  const { s, code } = ctx(db, call);
  call.unclear += 1;
  if (call.unclear >= 2) return toKeypad(db, call);
  if (call.stage === 'ask') return say(db, call, [line(db, call, 'unclear', { slot: s.slot })], 'speech');
  return say(db, call, [again(db, call)], 'speech');
}

// E: silence. The first time the question is asked again, slower; the second time the keypad is
// offered; no key then ends the call, logged as unreachable.
function liveSilence(db, call) {
  call.silences = (call.silences || 0) + 1;
  if (call.silences >= 2) return toKeypad(db, call);
  return say(db, call, [again(db, call, { slow: true })], expectNow(call));
}

function unreachable(db, call, why) {
  const { s, code } = ctx(db, call);
  missSlot(db, s, why);
  return finish(db, call, 'missed', [lang.line(code, 'noKey')]);
}

// C: a call never runs past two minutes.
function timeUp(db, call) {
  if (call.status !== 'active') return call;
  const { s, code } = ctx(db, call);
  if (call.doseLogged) return finish(db, call, 'taken', [lang.line(code, 'countOkay')]);
  missSlot(db, s, `Call reached ${MAX_CALL_SECONDS / 60} minutes`);
  return finish(db, call, 'missed', [lang.line(code, 'timeUp')]);
}

// The patient hung up on the page before a dose was confirmed: nothing is logged as taken.
function hangUp(db, call) {
  if (call.status === 'ended') return call;
  if (call.status === 'ringing') return decline(db, call, 'Declined');
  if (call.doseLogged) return endAfterDose(db, call, 'Hung up after the dose was logged');
  const why = 'Hung up before confirming';
  note(call, db, why);
  missSlot(db, M.slot(db, call.slotId), why);
  call.status = 'ended';
  call.stage = 'ended';
  call.outcome = 'missed';
  call.endedAt = db.clock;
  return call;
}

function resumeFromStop(call) {
  if (call.stage === 'stopConfirm') call.stage = call.stopFrom || 'ask';
}

// "I took two" is the right dose when the prescription says two tablets.
function rightCount(db, call, r) {
  const { rx, code } = ctx(db, call);
  return Number(rx.tablets) === 2 && saysTwo(r, code);
}

// A spoken (or typed) reply.
// What a language model read in the reply (see adapters/llm.js), combined with the keyword rules.
// The keyword rules keep the last word on safety: a model never turns "unwell", "stop calls" or a
// wish for a nurse into anything else, and never says yes to the read-back. A model's "taken"
// only leads to the read-back question, so a dose is still logged only after a spoken yes.
const KEEP_KEYWORD = ['unwell', 'doubleDose', 'optOut', 'wantPerson', 'wrongPerson', 'stopped', 'question'];
const MODEL_LABELS = new Set([...Object.keys(LABELS)]);
function withModel(r, understood, stage) {
  if (!understood || !understood.intent || !MODEL_LABELS.has(understood.intent)) return r;
  const out = { ...r, english: understood.english || undefined, modelSaid: understood.intent, by: 'keywords' };
  const modelMinutes = Number.isFinite(understood.minutes) && understood.minutes >= 1 ? Math.min(MAX_LATER_MINUTES, Math.round(understood.minutes)) : null;
  // A time the model heard and the words did not ("in fifteen or so"): used for a later, and at
  // "when are you free" only that, never a yes, a no or a taken.
  const timeOnly = understood.intent === 'later' && modelMinutes && !r.minutesHeard && ['unclear', 'later'].includes(r.intent);
  if (timeOnly && (stage === 'callbackWhen' || r.intent === 'later')) {
    return { ...out, intent: 'later', by: understood.by || 'model', reason: undefined, minutes: modelMinutes, minutesHeard: true, minutesFromModel: true };
  }
  if (understood.intent === 'unclear' || understood.intent === r.intent) return out;
  if (KEEP_KEYWORD.includes(r.intent)) return out;
  if (stage === 'confirm' && ['yes', 'taken', 'tookOtherTime', 'goAhead'].includes(understood.intent)) return out;
  if (['callbackWhen', 'reason', 'stopConfirm'].includes(stage)) return out;
  const minutes = r.minutesHeard ? r.minutes : (modelMinutes || r.minutes || DEFAULT_MINUTES);
  return { ...out, intent: understood.intent, by: understood.by || 'model', reason: undefined, matched: undefined, minutes, minutesHeard: !!(r.minutesHeard || modelMinutes), minutesFromModel: !r.minutesHeard && !!modelMinutes };
}

// "I will take it at night", "నేను నైట్ తీసుకుంటాను", "मैं नाइट ले लूँगा": the call moves to that part
// of the day. Minutes said in the reply ("in one hour") win over it. Never past the end of today.
const MAX_LATER_MINUTES = 16 * 60;
function minutesUntil(part, clock) {
  const target = T.at(T.dateOf(clock), PART_TIMES[part]);
  const diff = Math.round((Date.parse(target) - Date.parse(clock)) / 60000);
  return diff >= 10 ? Math.min(MAX_LATER_MINUTES, diff) : null;
}
function withPartOfDay(r, text, stage, clock) {
  if (!['consent', 'ask', 'takeNow', 'callbackWhen', 'confirm'].includes(stage)) return r;
  if (!['unclear', 'later', 'notTaken', 'notEaten'].includes(r.intent) || r.reason === 'low confidence' || r.reason === 'silence') return r;
  if (r.minutesHeard && !r.minutesFromModel && r.intent !== 'unclear') return r;
  const part = partOfDay(text);
  const minutes = part && minutesUntil(part, clock);
  if (!minutes) return r;
  return { ...r, intent: 'later', reason: undefined, partOfDay: part, minutes, minutesHeard: true };
}

// The recogniser a turn listens with. A patient whose own language is Indian and who moved into
// English is still heard with their own language's recogniser: it writes English words in its
// script, which Care Taker reads back as English, and it still hears them if they move back.
// An English recogniser cannot hear Telugu or Tamil at all.
function listenLang(call, p) {
  const speaking = call.lang || p.lang;
  return speaking === 'en' && p.lang !== 'en' ? p.lang : speaking;
}

// The new language becomes the patient's own, for this and every later call.
function keepLanguage(db, call, p, code) {
  call.langPending = null;
  if (p.lang === code) return;
  p.lang = code;
  p.langChangedAt = db.clock;
  note(call, db, `${lang.get(code).name} saved as the patient's language for the next calls`);
}

function reply(db, call, { text = '', confidence, silence = false, live = false, via = 'voice', understood = null } = {}) {
  if (call.status !== 'active') throw new FlowError('Call is not active');
  if (call.stage === 'keypad') throw new FlowError('Waiting for a key press');
  let { p, code } = ctx(db, call);
  // The patient may answer in another language. The call follows them at once. The patient's own
  // language (and so their next calls) changes only when they ask for it by name, or answer in the
  // new language a second time: one line said to someone nearby does not move every future call.
  let switched = false;
  if (!silence && text) {
    const d = detect(text, { current: code });
    if (shouldSwitch(d, code)) {
      const from = lang.get(code).name;
      call.lang = d.lang;
      code = d.lang;
      switched = true;
      note(call, db, `Language switched from ${from} to ${lang.get(d.lang).name} (${d.by === 'name' ? 'asked for it' : d.by === 'english' ? 'answered in English' : d.by === 'script' ? 'answered in its script' : 'answered in its words'})`);
      if (d.by === 'name') keepLanguage(db, call, p, d.lang);
      // English said on an Indian-language call is for this call only: people move into English
      // and back all the time. Only asking for English by name changes the next calls.
      else if (d.lang !== 'en') call.langPending = d.lang;
      else call.langPending = null;
    } else if (call.langPending && d && d.lang === call.langPending && call.lang === call.langPending) {
      keepLanguage(db, call, p, d.lang);
    }
  }
  const parsed = silence ? { text: '', heard: '', intent: 'unclear', reason: 'silence', confidence: null } : parse(text, { lang: code, confidence });
  // A model reading is used only when the recogniser was not unsure of the words.
  const lowConfidence = parsed.reason === 'low confidence';
  const r = silence || lowConfidence ? parsed : withPartOfDay(withModel(parsed, understood, call.stage), text, call.stage, db.clock);
  // A yes that would move toward "taken" must be a clear yes, heard with confidence. Anything
  // else ("yeah talk", or a yes the recogniser was unsure of) asks the question again.
  // A model's reading of a long reply is not a yes by itself: it only leads to the read-back,
  // where the clear yes is still needed.
  const byModel = r.by && r.by !== 'keywords';
  const towardTaken = r.intent === 'taken' || (r.intent === 'yes' && ['ask', 'confirm'].includes(call.stage));
  if (towardTaken && !(byModel && call.stage !== 'confirm') && !clearYes(r, code, { via })) { r.intent = 'unclear'; r.reason = 'not a clear yes'; }
  call.transcript.push({ who: 'patient', text: r.text, heard: r.heard, intent: r.intent, label: LABELS[r.intent],
    minutes: r.minutes || null, confidence: r.confidence, reason: r.reason || null, via: silence ? 'silence' : via, at: db.clock,
    english: r.english || undefined, by: byModel ? r.by : undefined });

  // "Hello?", "Who is this?", "How can I help you?": not an answer and not a health question. At the
  // first question Care Taker says again who is calling and asks again; later it asks again.
  if (r.intent === 'greeting') {
    if (call.stage === 'identity' && (call.greeted = (call.greeted || 0) + 1) <= 2) {
      return say(db, call, [lang.line(code, 'hello', { hospital: M.hospitalFor(p, ctx(db, call).rx) }), again(db, call)], 'speech');
    }
    if (call.stage === 'consent' || call.stage === 'ask') return say(db, call, [again(db, call)], expectNow(call));
    r.intent = 'unclear'; r.reason = 'a greeting is not an answer to this question';
  }
  if (call.stage === 'tabletCount') return tabletCountReply(db, call, r, silence);
  if (call.stage === 'countWhen') return countWhenReply(db, call, r, silence);
  // After one press of 9, anything but a second 9 goes back to the question.
  if (call.stage === 'stopConfirm') {
    resumeFromStop(call);
    if (silence || r.intent === 'unclear') return say(db, call, [again(db, call)], expectNow(call));
  }
  // The reason for stopping is recorded as said, whatever it is.
  if (call.stage === 'reason') {
    const { s } = ctx(db, call);
    s.status = 'stopped';
    M.addFlag(db, { patientId: p.id, slotId: s.id, type: 'stoppedEarly', reason: 'Stopped the medicine early',
      words: call.stopWords, why: r.text || '(no reason given)', intent: 'stopped' });
    return finish(db, call, 'stopped', [lang.line(code, 'tellingTeam')]);
  }
  // "Okay, can I reschedule this call? Let me know when you are free." A time said is used as
  // said ("in 1 minute", "at night"). With no time, Care Taker asks once: "When are you free? For
  // example, say in 30 minutes." Then an "okay" means the example; a no means no call back, and
  // the nurse is told. A time is never guessed without asking.
  if (call.stage === 'callbackWhen' && !silence) {
    if (['unwell', 'wantPerson', 'doubleDose'].includes(r.intent)) return urgent(db, call, r);
    if (r.intent === 'optOut') return optOut(db, call, r);
    const count = !!call.whenCounts;
    if (r.minutesHeard) return postpone(db, call, r.minutes, { count });
    if (!call.whenStep) {
      call.whenStep = 1;
      call.unclear = 0;
      return say(db, call, [q(db, call, 'askWhenFree')], 'speech');
    }
    if (['yes', 'goAhead', 'later', 'notEaten'].includes(r.intent)) return postpone(db, call, WHEN_EXAMPLE_MINUTES, { count });
    if (r.intent === 'no' || r.intent === 'notTaken') {
      const { s } = ctx(db, call);
      missSlot(db, s, 'No call back wanted');
      M.addFlag(db, { patientId: s.patientId, slotId: s.id, type: 'nurse', reason: 'Busy, and did not want a call back for this dose', words: r.text || null, intent: r.intent });
      return finish(db, call, 'missed', [lang.line(code, 'tellingTeam')]);
    }
    call.unclear += 1;
    if (call.unclear >= 2) return postpone(db, call, WHEN_EXAMPLE_MINUTES, { count });
    return say(db, call, [again(db, call)], 'speech');
  }

  // Only asked to change language: ask the same question again, now in that language.
  if (switched && r.intent === 'unclear') return say(db, call, [again(db, call)], expectNow(call));
  if (silence && live) return liveSilence(db, call);
  if (r.intent === 'unclear') {
    db.misheard.push({ id: M.nextId(db, 'mis'), patientId: p.id, callId: call.id, lang: code,
      text: r.text || '(silence)', confidence: r.confidence, reason: r.reason, at: db.clock, suggestion: null });
    return unclear(db, call);
  }
  call.silences = 0;

  // Said at any point of the call.
  if (r.intent === 'doubleDose' && rightCount(db, call, r)) {
    if (call.stage === 'confirm') return logDose(db, call, r.text, via);
    return confirmStep(db, call, r.text);
  }
  switch (r.intent) {
    case 'unwell': case 'wantPerson': case 'doubleDose': return urgent(db, call, r);
    case 'optOut': return optOut(db, call, r);
    case 'wrongPerson': return wrongPerson(db, call, r);
    case 'question': return healthQuestion(db, call, r);
    case 'checkMedicine': return askPhoto(db, call, r);
    case 'stopped':
      call.stage = 'reason';
      call.stopWords = r.text;
      return say(db, call, [q(db, call, 'askWhyStopped')], 'speech');
    case 'someoneElse':
      if (r.minutesHeard) return postpone(db, call, r.minutes, { count: false });
      // The patient is not on the line: this wait never counts as a postpone.
      return askWhen(db, call, [], { count: false });
    default: break;
  }

  // "Go ahead", "it's me", "tell me", "nene", "bolo": a yes to who is speaking and to a good time,
  // never a yes to a dose.
  if (r.intent === 'goAhead') {
    if (call.stage === 'identity' || call.stage === 'consent') r.intent = 'yes';
    else { r.intent = 'unclear'; r.reason = 'go ahead is not an answer to this question'; }
  }
  // D1: is this the patient?
  if (call.stage === 'identity') {
    if (r.intent === 'no') return wrongPerson(db, call, r);
    if (r.intent === 'yes') return askConsent(db, call);
  }
  // D2: is this a good time?
  if (call.stage === 'consent') {
    if (r.intent === 'yes') return askDose(db, call);
    if (r.intent === 'no' || r.intent === 'later' || r.intent === 'notEaten') {
      if (r.intent !== 'no' && r.minutesHeard) return postpone(db, call, r.minutes, { count: false });
      return askWhen(db, call);
    }
  }
  if (call.stage === 'confirm') {
    if (r.intent === 'yes' || r.intent === 'taken') return logDose(db, call, r.text, via);
    if (call.q && call.q.lineId === 'tabletCheck') {
      // A different tablet goes to the nurse. Not knowing the tablet still logs the dose the
      // patient said they took, with a low-priority check for the nurse.
      if (r.intent === 'no' || r.intent === 'notTaken') { call.pendingTaken = null; return urgent(db, call, { ...r, intent: 'wrongMedicine' }); }
      if (r.intent === 'unsure') {
        const { s } = ctx(db, call);
        M.addFlag(db, { patientId: s.patientId, slotId: s.id, type: 'checkTablet', reason: 'Took the dose, but did not know the tablet', words: r.text || null, intent: 'unsure' });
        return logDose(db, call, `${call.pendingTaken.words} (did not know the tablet)`, via);
      }
    }
    if (laterNoTime(r)) return askWhen(db, call);
    if (r.intent === 'notEaten' || r.intent === 'later') { call.pendingTaken = null; return postpone(db, call, r.minutes); }
    call.pendingTaken = null;
    // A no at the read-back: ask the dose question again.
    call.stage = 'ask';
    q(db, call, 'askTaken', doseVars(db, call));
    return say(db, call, [line(db, call, 'askAgain', doseVars(db, call))], expectNow(call));
  }
  // "Shall I call again in 20 minutes?" Yes: logged as later. No: missed, and the nurse is told.
  if (call.stage === 'takeNow') {
    if (r.intent === 'taken') return confirmStep(db, call, r.text);
    if (r.intent === 'tookOtherTime') return confirmStep(db, call, r.text, [], { otherTime: true, english: r.english });
    if (r.intent === 'yes') return postpone(db, call, OFFER_MINUTES);
    if (laterNoTime(r)) return askWhen(db, call);
    if (r.intent === 'later' || r.intent === 'notEaten') return postpone(db, call, r.minutes);
    if (r.intent === 'no' || r.intent === 'notTaken') {
      const { s } = ctx(db, call);
      missSlot(db, s, 'Not taking this dose now');
      M.addFlag(db, { patientId: s.patientId, slotId: s.id, type: 'nurse', reason: 'Not taking this dose, and no call back wanted', words: r.text || null, intent: r.intent });
      return finish(db, call, 'missed', [lang.line(code, 'tellingTeam')]);
    }
    return say(db, call, [again(db, call)], expectNow(call));
  }
  // "Not at lunch, I took it this morning": read back that the dose was taken at another time.
  if (r.intent === 'tookOtherTime') return confirmStep(db, call, r.text, [], { otherTime: true, english: r.english });
  // D3 (and a dose answer given early, at the identity or consent question).
  if (r.intent === 'taken' || (r.intent === 'yes' && call.stage === 'ask')) return confirmStep(db, call, r.text);
  if (laterNoTime(r)) return askWhen(db, call);
  if (r.intent === 'notEaten' || r.intent === 'later') return postpone(db, call, r.minutes);
  if (r.intent === 'notTaken' || (r.intent === 'no' && call.stage === 'ask')) {
    call.stage = 'takeNow';
    return say(db, call, [q(db, call, 'offerLater', { minutes: OFFER_MINUTES })], expectNow(call));
  }
  if (r.intent === 'unsure') {
    call.unsure = (call.unsure || 0) + 1;
    if (call.unsure >= 2) { call.stage = 'takeNow'; return say(db, call, [q(db, call, 'offerLater', { minutes: OFFER_MINUTES })], expectNow(call)); }
    call.stage = 'ask';
    // There is no strip to look at for something put on: the question is asked again.
    if (applied(ctx(db, call).rx)) { q(db, call, 'askTaken', doseVars(db, call)); return say(db, call, [line(db, call, 'askAgain', doseVars(db, call))], expectNow(call)); }
    return say(db, call, [line(db, call, 'checkStrip', { slot: ctx(db, call).s.slot }), q(db, call, 'askTaken', doseVars(db, call))], expectNow(call));
  }
  return unclear(db, call);
}

// A key press. key === null means no key within 10 seconds. Every key is said back aloud.
function key(db, call, k) {
  if (call.status !== 'active') throw new FlowError('Call is not active');
  const { code } = ctx(db, call);
  call.transcript.push({ who: 'patient', text: k === null ? '(no key)' : `Pressed ${k}`, intent: k === null ? 'unclear' : `key${k}`,
    label: k === null ? 'No key' : `Key ${k}`, via: 'key', at: db.clock });
  if (k === null) {
    if (call.stage === 'stopConfirm') { resumeFromStop(call); return say(db, call, [again(db, call)], expectNow(call)); }
    if (call.stage !== 'keypad') throw new FlowError('Not waiting for a key');
    return unreachable(db, call, 'Unreachable: no reply by voice or keypad');
  }
  k = String(k);
  // A key at the tablet count: one key cannot say how many are left, so the count is left there.
  if (['tabletCount', 'countWhen'].includes(call.stage) && k !== '3' && k !== '9') {
    if (call.stage === 'countWhen') return countWhenReply(db, call, { text: `Pressed ${k}` }, true);
    return finish(db, call, 'taken', [lang.line(code, 'countOkay')]);
  }
  if (k === '9') {
    if (call.stage === 'stopConfirm') return optOut(db, call, { text: 'Pressed 9 twice' });
    call.stopFrom = call.stage;
    call.stage = 'stopConfirm';
    return say(db, call, [lang.line(code, 'keyStopAsk')], 'key');
  }
  resumeFromStop(call);
  if (k === '3') return urgent(db, call, { intent: 'wantPerson', text: 'Pressed 3' }, [lang.line(code, 'key3')]);
  // A key answers the question that was asked. After the keypad offer, that is the question
  // before it. Key 1 is "taken" only at the dose question; at the identity and good-time
  // questions it is a plain yes, so the dose question is still asked.
  const at = call.stage === 'keypad' ? (call.keypadFrom || 'ask') : call.stage;
  call.keypadMode = true;
  if (k === '2') {
    if (at === 'identity') return wrongPerson(db, call, { text: 'Pressed 2' });
    return postpone(db, call, OFFER_MINUTES, { prefix: [lang.line(code, 'key2')] });
  }
  if (k === '1') {
    if (at === 'identity') return askConsent(db, call, [lang.line(code, 'key1')]);
    if (at === 'consent') return askDose(db, call, [lang.line(code, 'key1')]);
    if (at === 'confirm') return logDose(db, call, 'Pressed 1', 'key', [lang.line(code, 'key1Only')]);
    if (at === 'ask') return confirmStep(db, call, 'Pressed 1', [lang.line(code, 'key1')]);
    if (at === 'takeNow') return postpone(db, call, OFFER_MINUTES, { prefix: [lang.line(code, 'key1')] });
    call.stage = at;
    return say(db, call, [again(db, call)], 'key');
  }
  // On a real phone every key is accepted: a key with no meaning asks the question again.
  if (call.via === 'twilio') return say(db, call, [again(db, call)], expectNow(call));
  throw new FlowError(`Key ${k} does nothing here`);
}

module.exports = { lineFor, applied, closeStale, STALE_HOURS, listenLang, tabletVars, startNext, dueCallbacks, startCallBack, callBackNotPlaced, decline, phoneEnded, answer, reply, key, timeUp, hangUp, nextSlotFor, activeCall, FlowError, MAX_RINGS, MAX_POSTPONES, RETRY_MINUTES, OFFER_MINUTES, MAX_CALL_SECONDS };
