'use strict';
// Shared helpers for the data chain: Patient > Prescription > DoseSlot > Call > DoseLog > Flags.
const T = require('./time');

function nextId(db, prefix) { db.seq = (db.seq || 0) + 1; return `${prefix}_${db.seq}`; }

function patient(db, id) { return db.patients.find((p) => p.id === id); }
function slot(db, id) { return db.slots.find((s) => s.id === id); }
function rxOf(db, id) { return db.prescriptions.find((r) => r.id === id); }

// The time a patient is called for a meal slot. Under the patient-chosen condition the patient's
// own times win; under the agent condition (or with none set) the care team's default times are used.
function slotTime(db, patientId, slot) {
  const p = patient(db, patientId);
  const own = p && p.callTimes && (!p.study || p.study.initiative !== 'agent') ? p.callTimes[slot] : null;
  return own || T.SLOT_TIMES[slot];
}

// Creates one DoseSlot per meal slot per day. Only called for verified prescriptions.
function generateSlots(db, rx) {
  if (db.slots.some((s) => s.prescriptionId === rx.id)) return;
  for (let day = 1; day <= rx.days; day++) {
    const date = T.addDays(rx.startDate, day - 1);
    for (const name of T.SLOT_ORDER.filter((s) => rx.slots.includes(s))) {
      db.slots.push({
        id: nextId(db, 'slot'), patientId: rx.patientId, prescriptionId: rx.id, medicine: rx.medicine,
        dose: rx.dose, slot: name, day, date, due: T.at(date, slotTime(db, rx.patientId, name)),
        status: 'pending', postpones: 0, takenAt: null,
      });
    }
  }
}

// Wrong, double or uncertain doses come first: the patient may have taken too much.
// Not reachable (two missed in a row) is the escalation of missed, so it sits above it.
// A changed call time is information only, so it is last.
const FLAG_ORDER = { doseProblem: 0, urgent: 1, reading: 2, stoppedEarly: 3, notReachable: 4, missed: 5, reschedule: 6 };
const FLAG_LABELS = { doseProblem: 'Urgent: dose problem', urgent: 'Urgent', reading: 'Reading to review', stoppedEarly: 'Stopped early',
  notReachable: 'Not reachable', missed: 'Missed', reschedule: 'Call times changed' };

// Every dose record comes from what the patient said or pressed. Nothing is observed.
const SELF_REPORTED = 'Self-reported by patient';

// Study conditions. New patients get the defaults; the hidden Study settings page changes them.
const TONES = ['warm', 'neutral'];
const INITIATIVES = ['agent', 'patient'];
const DEFAULT_STUDY = { participantId: null, tone: 'warm', initiative: 'patient' };
function studyOf(p) { return { ...DEFAULT_STUDY, ...((p && p.study) || {}) }; }
function conditionOf(p) { const s = studyOf(p); return { tone: s.tone, initiative: s.initiative }; }

// Report sharing belongs to the patient. shareWithFamily is kept in step for older screens.
function activeRecipients(p) { return ((p && p.sharing) || []).filter((r) => !r.revokedAt); }
function syncSharing(p) { p.sharing = p.sharing || []; p.shareWithFamily = activeRecipients(p).length > 0; return p; }

function addFlag(db, f) {
  const flag = { id: nextId(db, 'flag'), status: 'open', createdAt: db.clock, closedAt: null, words: null, ...f };
  db.flags.push(flag);
  return flag;
}

function sortFlags(flags) {
  return [...flags].sort((a, b) => (a.status === b.status ? 0 : a.status === 'open' ? -1 : 1)
    || FLAG_ORDER[a.type] - FLAG_ORDER[b.type] || b.createdAt.localeCompare(a.createdAt));
}

function currentDay(db, rx) {
  const n = T.daysBetween(rx.startDate, T.dateOf(db.clock)) + 1;
  return Math.max(1, Math.min(rx.days, n));
}

module.exports = { nextId, patient, slot, rxOf, generateSlots, slotTime, addFlag, sortFlags, currentDay, FLAG_ORDER, FLAG_LABELS,
  SELF_REPORTED, TONES, INITIATIVES, DEFAULT_STUDY, studyOf, conditionOf, activeRecipients, syncSharing };
