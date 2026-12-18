'use strict';
// Shared helpers for the data chain: Patient > Prescription > DoseSlot > Call > DoseLog > Flags.
const T = require('./time');
const { hospital: DEFAULT_HOSPITAL } = require('./script/dose-call');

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
// A lab report with results outside their printed range comes next, then a prescription a patient
// sent that has nothing for a nurse to confirm line by line (see routes/sheets.js), then questions.
const FLAG_ORDER = { urgent: 0, reading: 1, report: 2, sheet: 3, question: 4, stoppedEarly: 5, notReachable: 6, nurse: 7, tabletCount: 8, missed: 9, checkTablet: 10 };
const FLAG_LABELS = { urgent: 'Urgent', reading: 'Reading to review', report: 'Report to review', sheet: 'Prescription to check', question: 'Health question', stoppedEarly: 'Stopped early',
  notReachable: 'Not reachable', nurse: 'Nurse to call', tabletCount: 'Tablet count', missed: 'Missed', checkTablet: 'Check tablet (low priority)' };

// Tablets given for a course: what the nurse entered, or else the full course.
function tabletsGiven(rx) {
  const set = Math.round(Number(rx && rx.dispensed));
  if (set >= 1) return set;
  return rx.days * rx.slots.length * (Number(rx.tablets) || 1);
}

// A young child does not take a dose call or hold up a strip alone: a parent or carer answers for
// them. The screens say so; the words of the call itself are the same for every patient.
const CARER_UNDER = 13;
const carerAnswers = (p) => Number(p && p.age) > 0 && Number(p.age) < CARER_UNDER;

function addFlag(db, f) {
  // The patient's own words can raise an urgent flag to an emergency (chest pain, breathlessness).
  const said = !f.severity && f.type === 'urgent' && f.words ? require('./intents').classifySeverity({ words: f.words, intent: f.intent, type: f.type }).severity : null;
  const sev = f.severity || (said === 'critical' ? 'critical' : null) || (f.type === 'urgent' ? (f.intent === 'doubleDose' || f.intent === 'wrongMedicine' ? 'critical' : 'high')
    : ['reading', 'report', 'sheet', 'question', 'stoppedEarly', 'notReachable', 'nurse', 'tabletCount'].includes(f.type) ? 'medium' : 'low');
  const flag = { id: nextId(db, 'flag'), status: 'open', severity: sev, createdAt: db.clock, closedAt: null, words: null, ...f };
  db.flags.push(flag);
  return flag;
}

// Open flags first, most severe first, then by kind. Among equals the one waiting longest leads.
const SEVERITY_ORDER = { critical: 0, high: 1, medium: 2, low: 3 };
const SEVERITY_LABELS = { critical: 'Emergency', high: 'Urgent', medium: 'Soon', low: 'Routine' };
const FLAG_OUTCOMES = {
  called_patient: 'Called the patient',
  advised_per_protocol: 'Followed the ward protocol',
  referred_to_doctor: 'Referred to the doctor',
  adjusted_schedule: 'Changed the call schedule',
  no_action_needed: 'No action needed',
};
function sortFlags(flags) {
  const sev = (f) => SEVERITY_ORDER[f.severity] ?? (f.type === 'urgent' ? 1 : 3);
  return [...flags].sort((a, b) => (a.status === b.status ? 0 : a.status === 'open' ? -1 : 1)
    || sev(a) - sev(b) || FLAG_ORDER[a.type] - FLAG_ORDER[b.type]
    || (a.status === 'open' ? a.createdAt.localeCompare(b.createdAt) : b.createdAt.localeCompare(a.createdAt)));
}

function currentDay(db, rx) {
  const n = T.daysBetween(rx.startDate, T.dateOf(db.clock)) + 1;
  return Math.max(1, Math.min(rx.days, n));
}

// The hospital a call says it is from: the one on the prescription the call is about, else the
// patient's own, else the sample name. A name printed in an Indian script is said as printed in
// the languages written in that script, and in English letters in every other language.
const SCRIPTS = [[/[\u0900-\u097F]/, ['hi', 'mr']], [/[\u0980-\u09FF]/, ['bn']], [/[\u0A00-\u0A7F]/, ['pa']], [/[\u0A80-\u0AFF]/, ['gu']], [/[\u0B00-\u0B7F]/, ['or']],
  [/[\u0B80-\u0BFF]/, ['ta']], [/[\u0C00-\u0C7F]/, ['te']], [/[\u0C80-\u0CFF]/, ['kn']], [/[\u0D00-\u0D7F]/, ['ml']]];
function hospitalFor(p, rx) {
  const from = rx && rx.hospital ? rx : p && p.hospital ? p : null;
  if (!from) return DEFAULT_HOSPITAL;
  const script = SCRIPTS.find(([re]) => re.test(from.hospital));
  if (!script) return from.hospital;
  return { en: from.hospitalLatin || DEFAULT_HOSPITAL, ...Object.fromEntries(script[1].map((code) => [code, from.hospital])) };
}
// The same name as plain text for a screen: as printed, with the English letters beside it if they differ.
const hospitalText = (p, rx) => ((rx && rx.hospital) || (p && p.hospital) || DEFAULT_HOSPITAL);

module.exports = { carerAnswers, hospitalFor, hospitalText, tabletsGiven, nextId, patient, slot, rxOf, generateSlots, addFlag, sortFlags, currentDay, FLAG_ORDER, FLAG_LABELS, SEVERITY_ORDER, SEVERITY_LABELS, FLAG_OUTCOMES };
