'use strict';
// Family and doctor views: progress, a 7-day record and the patient's own words.
const T = require('./time');
const M = require('./model');
const { LABELS } = require('./intents');

const MISSED = ['missed', 'stopped', 'flagged', 'cancelled'];
const PRIVATE_SYMPTOM_INTENTS = new Set(['unwell', 'doubleDose', 'wrongMedicine', 'question']);

function courseStats(db, rx) {
  const slots = db.slots.filter((s) => s.prescriptionId === rx.id);
  const total = slots.length || rx.days * rx.slots.length;
  const taken = slots.filter((s) => s.status === 'taken').length;
  const resolved = slots.filter((s) => s.status === 'taken' || MISSED.includes(s.status)).length;
  const status = rx.status || (rx.verified ? 'active' : 'draft_unverified');
  return {
    prescriptionId: rx.id, medicine: rx.medicine, dose: rx.dose, slots: rx.slots, days: rx.days, daysNeeded: !!rx.daysNeeded, verified: !!rx.verified,
    status,
    highRiskFlag: !!rx.highRiskFlag, highRiskReason: rx.highRiskReason || null, needsReview: !!rx.needsReview,
    convertedFrom: rx.convertedFrom || null,
    relation: rx.relation || 'after', source: rx.source || 'manual', scanId: rx.scanId || null, confidence: rx.confidence ?? null,
    rawText: (rx.visionItem && rx.visionItem.raw_text) || null, form: rx.form || (rx.visionItem && rx.visionItem.form) || null,
    // How it is used (taken, or put on), how often, and whether its reminders are the patient's choice.
    use: rx.use || 'taken', often: rx.often || null, optional: !!rx.optional, reminders: rx.optional ? status === 'active' : null,
    edits: (rx.audit || []).length,
    unclear: rx.unclear || [], unclearWords: rx.unclearWords || [], readNote: rx.readNote || null, meaning: rx.meaning || null,
    score: rx.score ?? null, band: rx.band || null, reasons: rx.reasons || [], alternatives: rx.alternatives || [], instructions: rx.instructions || null, lineNo: rx.lineNo || null,
    hospital: rx.hospital || null, doctor: rx.doctor || null, sheetDate: rx.sheetDate || null,
    verifiedBy: rx.verifiedBy || null, verifiedAt: rx.verifiedAt || null, checked: rx.checked || null,
    day: M.currentDay(db, rx), totalDoses: total, taken, resolved,
    missed: slots.filter((s) => MISSED.includes(s.status)).length,
    completionPct: total ? Math.round((taken / total) * 100) : 0,
    adherencePct: resolved ? Math.round((taken / resolved) * 100) : null,
    // The weekly tablet count (see tabletCountDue in flow.js) and the nurse's settings for it.
    tabletsGiven: M.tabletsGiven(rx), tabletsGivenSet: Math.round(Number(rx.dispensed)) >= 1,
    countNext: rx.countAsk === 'next', lastCount: (rx.counts || []).at(-1) || null,
  };
}

function quotesFor(db, patientId, fromDate, { familyView = false } = {}) {
  const quotes = [];
  for (const c of db.calls.filter((x) => x.patientId === patientId)) {
    for (const t of c.transcript) {
      if (t.who === 'patient' && t.via !== 'key' && t.via !== 'silence' && t.text && T.dateOf(t.at) >= fromDate) {
        if (familyView && PRIVATE_SYMPTOM_INTENTS.has(t.intent)) continue;
        quotes.push({ at: t.at, words: t.text, intent: t.intent, label: t.label || LABELS[t.intent] });
      }
    }
  }
  for (const l of db.doseLogs.filter((x) => x.patientId === patientId && !x.callId && T.dateOf(x.takenAt) >= fromDate)) {
    quotes.push({ at: l.takenAt, words: l.words, intent: 'taken', label: LABELS.taken });
  }
  return quotes.sort((a, b) => b.at.localeCompare(a.at));
}

function sanitizeFlagForFamily(f) {
  // A flag that came with a photo from the phone lens is the patient's own business too.
  const isPrivate = f.type === 'urgent' || f.type === 'question' || PRIVATE_SYMPTOM_INTENTS.has(f.intent) || !!f.scanId;
  return {
    ...f,
    words: null,
    why: null,
    scanId: null,
    reason: isPrivate ? 'Care team is following up directly with the patient' : f.reason,
  };
}

function report(db, patientId, opts = {}) {
  const familyView = opts.view === 'family';
  const p = M.patient(db, patientId);
  if (!p) return null;
  const today = T.dateOf(db.clock);
  const from = T.addDays(today, -6);
  const courses = db.prescriptions.filter((r) => r.patientId === p.id).map((rx) => courseStats(db, rx));
  const slots = db.slots.filter((s) => s.patientId === p.id);
  const week = [];
  for (let i = 6; i >= 0; i--) {
    const date = T.addDays(today, -i);
    const day = slots.filter((s) => s.date === date);
    week.push({ date, due: day.length, taken: day.filter((s) => s.status === 'taken').length,
      missed: day.filter((s) => MISSED.includes(s.status)).length,
      open: day.filter((s) => ['pending', 'postponed', 'calling'].includes(s.status)).length });
  }
  const rawFlags = M.sortFlags(db.flags.filter((f) => f.patientId === p.id));
  const flags = familyView ? rawFlags.map(sanitizeFlagForFamily) : rawFlags;
  const weekTaken = week.reduce((a, d) => a + d.taken, 0);
  const weekDone = week.reduce((a, d) => a + d.taken + d.missed, 0);
  const first = p.name.split(' ')[0];
  const summary = [];
  if (courses[0]) summary.push(`${first} is on day ${courses[0].day} of ${courses[0].days} of ${courses[0].medicine}.`);
  summary.push(`This week ${first} confirmed ${weekTaken} of ${weekDone} doses that were due.`);
  const openFlags = flags.filter((f) => f.status === 'open');
  if (openFlags.length) summary.push(`The care team is following up on ${openFlags.length} open ${openFlags.length === 1 ? 'item' : 'items'}.`);
  if (p.callsStopped) summary.push(`${first} asked to stop the calls on ${T.dateOf(p.callsStoppedAt)}.`);
  const todaySlots = slots.filter((s) => s.date === today).sort((a, b) => a.due.localeCompare(b.due));
  const dueToday = todaySlots.filter((s) => s.due <= db.clock);
  const confirmedToday = dueToday.filter((s) => s.status === 'taken');
  const lastTakenAt = confirmedToday.map((s) => s.takenAt).filter(Boolean).sort().pop() || null;
  return {
    patient: p, courses, week, summary, flags,
    quotes: quotesFor(db, p.id, from, { familyView }).slice(0, 20),
    today: todaySlots,
    todaySummary: { due: dueToday.length, confirmed: confirmedToday.length, lastTakenAt },
  };
}

function measures(db) {
  const resolved = db.slots.filter((s) => s.status === 'taken' || MISSED.includes(s.status));
  const taken = resolved.filter((s) => s.status === 'taken').length;
  const logsWithoutYes = db.doseLogs.filter((l) => !l.confirmWords).length;
  const answered = db.calls.filter((c) => c.answered).length;
  const open = db.flags.filter((f) => f.status === 'open');
  const byType = {};
  for (const t of Object.keys(M.FLAG_ORDER)) byType[t] = open.filter((f) => f.type === t).length;
  return {
    activePatients: db.patients.filter((p) => p.verified && !p.callsStopped).length,
    awaitingVerify: db.patients.filter((p) => !p.verified || db.prescriptions.some((r) => r.patientId === p.id && (!r.verified || r.status === 'draft_unverified') && r.status !== 'cancelled')).length,
    dosesResolved: resolved.length, taken,
    takenPct: resolved.length ? Math.round((taken / resolved.length) * 100) : 0,
    missed: resolved.length - taken,
    logsWithoutYes,
    calls: db.calls.length, answered,
    answerPct: db.calls.length ? Math.round((answered / db.calls.length) * 100) : null,
    openFlags: open.length, flagsByType: byType,
    misheard: db.misheard.length,
    devices: (db.devices || []).length,
    readingsOutOfRange: (db.readings || []).filter((r) => r.outOfRange).length,
  };
}

module.exports = { report, measures, courseStats };
