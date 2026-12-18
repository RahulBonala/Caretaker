'use strict';
// Shared helpers for the data chain: Patient > Prescription > DoseSlot > Call > DoseLog > Flags.
const T = require('./time');

function nextId(db, prefix) { db.seq = (db.seq || 0) + 1; return `${prefix}_${db.seq}`; }

function patient(db, id) { return db.patients.find((p) => p.id === id); }
function slot(db, id) { return db.slots.find((s) => s.id === id); }
function rxOf(db, id) { return db.prescriptions.find((r) => r.id === id); }

// Creates one DoseSlot per meal slot per day. Only called for verified prescriptions.
function generateSlots(db, rx) {
  if (db.slots.some((s) => s.prescriptionId === rx.id)) return;
  for (let day = 1; day <= rx.days; day++) {
    const date = T.addDays(rx.startDate, day - 1);
    for (const name of T.SLOT_ORDER.filter((s) => rx.slots.includes(s))) {
      db.slots.push({
        id: nextId(db, 'slot'), patientId: rx.patientId, prescriptionId: rx.id, medicine: rx.medicine,
        dose: rx.dose, slot: name, day, date, due: T.at(date, T.SLOT_TIMES[name]),
        status: 'pending', postpones: 0, takenAt: null,
      });
    }
  }
}

// A device reading outside the doctor's range sits right after urgent: a nurse should look at it soon.
const FLAG_ORDER = { urgent: 0, reading: 1, question: 2, stoppedEarly: 3, notReachable: 4, nurse: 5, tabletCount: 6, missed: 7, checkTablet: 8 };
const FLAG_LABELS = { urgent: 'Urgent', reading: 'Reading to review', question: 'Health question', stoppedEarly: 'Stopped early', notReachable: 'Not reachable', nurse: 'Nurse to call', tabletCount: 'Tablet count', missed: 'Missed', checkTablet: 'Check tablet (low priority)' };

// Tablets given for a course: what the nurse entered, or else the full course.
function tabletsGiven(rx) {
  const set = Math.round(Number(rx && rx.dispensed));
  if (set >= 1) return set;
  return rx.days * rx.slots.length * (Number(rx.tablets) || 1);
}

function addFlag(db, f) {
  const sev = f.severity || (f.type === 'urgent' ? (f.intent === 'doubleDose' || f.intent === 'wrongMedicine' ? 'critical' : 'high')
    : ['reading', 'question', 'stoppedEarly', 'notReachable', 'nurse', 'tabletCount'].includes(f.type) ? 'medium' : 'low');
  const flag = { id: nextId(db, 'flag'), status: 'open', severity: sev, createdAt: db.clock, closedAt: null, words: null, ...f };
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

module.exports = { tabletsGiven, nextId, patient, slot, rxOf, generateSlots, addFlag, sortFlags, currentDay, FLAG_ORDER, FLAG_LABELS };
