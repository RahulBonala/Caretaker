'use strict';
// Personal routines per patient: skincare, sunscreen, hair wash and the like. A routine is
// "notify" only: a phone notification, never a call. Medicines that need a dose call stay
// prescriptions (see intake.js), so nothing here can ever start a call.
const T = require('./time');

// Care tasks that are never a call, whatever is chosen on the review screen.
const NOTIFY_ONLY_RE = /\b(sun\s?screen|sunblock|spf|moisturi[sz](?:er|ing)?|moisturiser|moisturizer)\b/i;
// Words that make a line a care task rather than a tablet.
const ROUTINE_RE = /\b(sun\s?screen|sunblock|spf|moisturi[sz]\w*|lotion|cream|ointment|gel|face\s?wash|cleanser|serum|toner|shampoo|hair\s?(?:wash|oil|routine)|skin\s?care|skincare|wash)\b/i;
const SUN_RE = /\b(sun\s?screen|sunblock|spf)\b/i;

const isNotifyOnly = (title) => NOTIFY_ONLY_RE.test(String(title || ''));
const isRoutine = (title) => ROUTINE_RE.test(String(title || ''));
const isSunscreen = (title) => SUN_RE.test(String(title || ''));

function ensure(db) { db.routines = db.routines || []; return db.routines; }

// Own counter, so adding routines never shifts the ids of patients, calls or slots.
function addRoutine(db, patientId, it) {
  ensure(db);
  db.routineSeq = (db.routineSeq || 0) + 1;
  const r = {
    id: `rtn_${db.routineSeq}`, patientId, title: String(it.title || it.medicine || '').trim(),
    strength: String(it.strength || '').trim(), kind: it.kind === 'medicine' ? 'medicine' : 'routine', type: 'notify',
    slots: T.SLOT_ORDER.filter((s) => (it.slots || []).includes(s)), times: [...new Set(it.times || [])].sort(),
    days: it.days || null, startDate: it.startDate || T.dateOf(db.clock), note: String(it.note || ''),
    weatherAware: isSunscreen(it.title || it.medicine), createdAt: db.clock,
  };
  db.routines.push(r);
  return r;
}

// The routine's reminder times on one date, as ISO times.
function timesOn(r, date) {
  if (r.days) {
    const n = T.daysBetween(r.startDate, date);
    if (n < 0 || n >= r.days) return [];
  } else if (date < r.startDate) return [];
  const hhmm = [...r.slots.map((s) => T.SLOT_TIMES[s]), ...r.times];
  return [...new Set(hhmm)].sort().map((t) => T.at(date, t));
}

// The next routine notifications for a verified patient: due in the last 30 minutes or later today
// and tomorrow, soonest first.
function upcoming(db, patientId, { limit = 2 } = {}) {
  const p = (db.patients || []).find((x) => x.id === patientId);
  if (!p || !p.verified) return [];
  const today = T.dateOf(db.clock);
  const from = T.addMinutes(db.clock, -30);
  const out = [];
  for (const r of ensure(db).filter((x) => x.patientId === patientId)) {
    for (const date of [today, T.addDays(today, 1)]) {
      for (const at of timesOn(r, date)) if (at >= from) out.push({ routine: r, at });
    }
  }
  out.sort((a, b) => a.at.localeCompare(b.at));
  return out.slice(0, limit);
}

// Replaces a patient's routines with an edited list (notify only).
function setRoutines(db, patientId, list) {
  ensure(db);
  db.routines = db.routines.filter((r) => r.patientId !== patientId);
  return (Array.isArray(list) ? list : []).map((it) => addRoutine(db, patientId, it));
}

module.exports = { isNotifyOnly, isRoutine, isSunscreen, addRoutine, timesOn, upcoming, setRoutines, ensure };
