'use strict';
// Sample data only. Three patients at different points of their course, with a little history.
const T = require('./time');
const M = require('./model');
const H = require('./health');
const { deskPhone } = require('./adapters/keys');
const { REPORTS, SAMPLE_REPORT_FILES } = require('./vision/fixtures');
const { normalizeReport, summaryOf } = require('./vision/labreport');

// With realTime, the clock starts at `now` and keeps following real time (see store.js); otherwise
// it starts at 8:55 am and moves only with the calls.
function seed(now = new Date(), { realTime = false } = {}) {
  const db = { version: 1, seq: 0, clock: null, patients: [], prescriptions: [], slots: [], calls: [], doseLogs: [], flags: [], misheard: [], devices: [], readings: [], documents: [] };
  const today = T.dateOf(now.toISOString());
  db.clock = realTime ? now.toISOString() : T.at(today, '08:55');
  if (realTime) db.realTime = true;
  const consent = (lang) => ({ calls: true, stopInfo: true, language: lang, recordedBy: 'Nurse Priya', at: T.at(T.addDays(today, -20), '11:00') });

  const people = [
    {
      p: { name: 'Lakshmi Devi', age: 67, lang: 'te', phoneType: 'keypad', phone: '+91 90000 00001',
        notes: 'Lives alone. Son Ravi lives abroad.', shareWithFamily: true,
        family: { name: 'Ravi', relation: 'Son', phone: '+44 7700 900001', note: 'Lives abroad' } },
      rx: { medicine: 'Amoxiclav', dose: '625 mg', slots: ['breakfast', 'lunch', 'dinner'], days: 14, day: 3, tablets: 1,
        // What the tablet looks like, so the call can check it was the right one (sample data).
        // Amoxiclav 625: a white, oblong, film coated tablet in a silver foil strip.
        tablet: { colour: 'white', shape: 'oblong', strip: 'silver', box: 'Amoxiclav 625' } },
      words: 'వేసుకున్నాను', yes: 'అవును',
    },
    {
      p: { name: 'Arjun', age: 24, lang: 'hi', phoneType: 'smart', phone: '+91 90000 00002',
        notes: 'Skin course. Says he feels fine.', shareWithFamily: false,
        family: { name: 'Sunita', relation: 'Mother', phone: '+91 90000 00012', note: '' } },
      rx: { medicine: 'Isotretinoin', dose: '20 mg', slots: ['night'], days: 60, day: 15 },
      words: 'haan le li', yes: 'haan',
    },
    {
      p: { name: 'Meena', age: 20, lang: 'ta', phoneType: 'smart', phone: '+91 90000 00003',
        notes: 'College student. Hostel.', shareWithFamily: true,
        family: { name: 'Selvi', relation: 'Mother', phone: '+91 90000 00013', note: '' } },
      rx: { medicine: 'Cefuroxime', dose: '500 mg', slots: ['breakfast', 'dinner'], days: 10, day: 5 },
      words: 'எடுத்துட்டேன்', yes: 'ஆமாம்',
    },
  ];

  // The sample patients get the DESK_PHONE number when it is set, like every new patient.
  const phone = deskPhone();
  for (const { p, rx, words, yes } of people) {
    if (phone) p.phone = phone;
    const patient = { id: M.nextId(db, 'pat'), createdAt: T.at(T.addDays(today, -rx.day), '11:00'),
      verified: true, verifiedAt: T.at(T.addDays(today, -rx.day), '12:00'), verifiedBy: 'Nurse Priya',
      consent: consent(p.lang), callsStopped: false, hospital: 'City Hospital', ...p };
    db.patients.push(patient);
    const pres = { id: M.nextId(db, 'rx'), patientId: patient.id, medicine: rx.medicine, dose: rx.dose,
      slots: rx.slots, days: rx.days, relation: 'after', startDate: T.addDays(today, -(rx.day - 1)),
      tablets: rx.tablets || 1, tablet: rx.tablet || null, verified: true, status: 'active', createdAt: patient.createdAt };
    db.prescriptions.push(pres);
    M.generateSlots(db, pres);

    // History: everything before the sim clock was confirmed, except the cases below. On the
    // real-time clock the latest dose due today stays open, so the next call is about that dose
    // ("your after dinner tablet" at 10:30 pm), not tomorrow's.
    let past = db.slots.filter((s) => s.patientId === patient.id && s.due < db.clock);
    const latest = past[past.length - 1];
    if (realTime && latest && T.dateOf(latest.due) === today) past = past.slice(0, -1);
    past.forEach((s, i) => {
      const missed = (patient.name === 'Lakshmi Devi' && s.day === 2 && s.slot === 'dinner')
        || (patient.name === 'Arjun' && s.day === 9);
      if (missed) {
        s.status = 'missed';
        const flag = M.addFlag(db, { patientId: patient.id, slotId: s.id, type: 'missed',
          reason: 'No answer, rang once' });
        flag.createdAt = T.addMinutes(s.due, 20);
        if (patient.name === 'Arjun') { flag.status = 'closed'; flag.closedAt = T.addMinutes(s.due, 600); flag.closedBy = 'Nurse Priya'; }
        return;
      }
      const late = i % 5 === 3 ? 30 : 0;
      s.status = 'taken';
      s.postpones = late ? 1 : 0;
      s.takenAt = T.addMinutes(s.due, late + 2);
      db.doseLogs.push({ id: M.nextId(db, 'log'), slotId: s.id, patientId: patient.id, prescriptionId: pres.id,
        medicine: s.medicine, slot: s.slot, day: s.day, takenAt: s.takenAt, loggedAt: T.addMinutes(s.takenAt, 1),
        words, confirmWords: yes, via: 'voice', callId: null });
    });
  }

  const lakshmi = db.patients[0];
  db.misheard.push({ id: M.nextId(db, 'mis'), patientId: lakshmi.id, callId: null, lang: 'te',
    text: 'ఆ... ఎవరు', confidence: 0.38, reason: 'low confidence', at: T.at(T.addDays(today, -1), '13:32'), suggestion: null });

  // Health devices and the doctor's ranges. Lakshmi checks her blood pressure and sugar at home,
  // Arjun wears an Android watch, Meena wears a smart ring.
  const byName = (n) => db.patients.find((p) => p.name.startsWith(n));
  const rangeSet = { setBy: 'Dr. Rao', setAt: T.at(T.addDays(today, -3), '12:00') };
  byName('Lakshmi').ranges = { ...H.DEFAULT_RANGES, stepsGoal: 2500, ...rangeSet };
  byName('Arjun').ranges = { ...H.DEFAULT_RANGES, stepsGoal: 7000, ...rangeSet };
  byName('Meena').ranges = { ...H.DEFAULT_RANGES, stepsGoal: 6000, ...rangeSet };
  H.addDevice(db, { patientId: byName('Lakshmi').id, kind: 'bp', name: 'Blood pressure monitor' });
  H.addDevice(db, { patientId: byName('Lakshmi').id, kind: 'glucose', name: 'Glucose meter' });
  H.addDevice(db, { patientId: byName('Arjun').id, kind: 'androidWatch', name: 'Android smartwatch' });
  H.addDevice(db, { patientId: byName('Meena').id, kind: 'ring', name: 'Smart ring' });
  // One evening reading yesterday above the doctor's range, so the nurse has something to review.
  const bpDev = db.devices.find((d) => d.kind === 'bp');
  const high = db.readings.find((r) => r.deviceId === bpDev.id && r.type === 'bp' && T.dateOf(r.at) === T.addDays(today, -1) && T.timeOf(r.at) === '19:40');
  if (high) {
    db.readings.splice(db.readings.indexOf(high), 1);
    H.addReading(db, { patientId: bpDev.patientId, deviceId: bpDev.id, type: 'bp', value: { sys: 162, dia: 98, pulse: 84 }, at: high.at, source: 'sample' });
  }
  // Two sample lab reports kept with Arjun, as a patient would bring to the next visit. The result
  // rows are real; every name, number and lab on them is made up (see vision/fixtures.js).
  for (const [n, name] of ['panel_october', 'checkup_november'].entries()) {
    const read = normalizeReport(REPORTS[name]);
    const at = T.at(T.addDays(today, n ? -5 : -12), '10:40');
    db.documents.push({ id: M.nextId(db, 'doc'), patientId: byName('Arjun').id, at, by: 'Nurse Priya', source: 'desk', name: SAMPLE_REPORT_FILES[name].name, mime: 'application/pdf',
      hash: `sample:${name}`, blobKey: null, rowsKey: null, sampleFile: SAMPLE_REPORT_FILES[name].file, kind: 'lab_report', title: null, note: null,
      read: { at, mode: 'fixture', provider: 'deterministic-fixture', kind: 'lab_report', problems: [], header: read.header, summary: summaryOf(read.results), outside: read.results.filter((r) => r.outside), steps: [] } });
  }
  return db;
}

module.exports = { seed };
