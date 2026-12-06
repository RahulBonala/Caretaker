'use strict';
// Sample data only. Three patients at different points of their course, with a little history.
// The hospital, people, tablets and study conditions are all made up.
const T = require('./time');
const M = require('./model');
const H = require('./health');

function seed(now = new Date()) {
  const db = { version: 2, seq: 0, clock: null, hospital: { name: 'Sample City Hospital' }, patients: [], prescriptions: [], slots: [], calls: [],
    doseLogs: [], doseEvents: [], flags: [], misheard: [], devices: [], readings: [] };
  const today = T.dateOf(now.toISOString());
  db.clock = T.at(today, '08:55');
  const consent = (lang) => ({ calls: true, stopInfo: true, language: lang, recordedBy: 'Nurse Priya', at: T.at(T.addDays(today, -20), '11:00') });

  const people = [
    {
      p: { name: 'Lakshmi Devi', age: 67, lang: 'te', phoneType: 'keypad', phone: '+91 90000 00001',
        notes: 'Lives alone. Son Ravi lives abroad.', shares: true,
        family: { name: 'Ravi', relation: 'Son', phone: '+44 7700 900001', note: 'Lives abroad' } },
      study: { participantId: 'P01', tone: 'warm', initiative: 'agent' },
      rx: { medicine: 'Amoxiclav', dose: '625 mg', colour: 'white', shape: 'oblong', slots: ['breakfast', 'lunch', 'dinner'], days: 14, day: 3 },
      words: 'వేసుకున్నాను', yes: 'అవును',
    },
    {
      p: { name: 'Arjun', age: 72, lang: 'hi', phoneType: 'smart', phone: '+91 90000 00002',
        notes: 'Retired teacher. Lives with his wife. Says he feels fine.', shares: false,
        family: { name: 'Sunita', relation: 'Daughter', phone: '+91 90000 00012', note: '' } },
      study: { participantId: 'P02', tone: 'neutral', initiative: 'patient' },
      rx: { medicine: 'Amlodipine', dose: '5 mg', colour: 'white', shape: 'round', slots: ['night'], days: 60, day: 15 },
      words: 'haan le li', yes: 'haan',
    },
    {
      p: { name: 'Meena', age: 79, lang: 'ta', phoneType: 'smart', phone: '+91 90000 00003',
        notes: 'Widow. Lives with her daughter. Hearing is weak.', shares: true,
        family: { name: 'Selvi', relation: 'Daughter', phone: '+91 90000 00013', note: '' } },
      study: { participantId: 'P03', tone: 'warm', initiative: 'patient' },
      callTimes: { breakfast: '08:30', dinner: '21:00' },
      rx: { medicine: 'Cefuroxime', dose: '500 mg', colour: 'blue', shape: 'oval', slots: ['breakfast', 'dinner'], days: 10, day: 5 },
      words: 'எடுத்துட்டேன்', yes: 'ஆமாம்',
    },
  ];

  for (const { p: { shares, ...p }, study, callTimes, rx, words, yes } of people) {
    const createdAt = T.at(T.addDays(today, -rx.day), '11:00');
    const patient = { id: M.nextId(db, 'pat'), createdAt,
      verified: true, verifiedAt: T.at(T.addDays(today, -rx.day), '12:00'), verifiedBy: 'Nurse Priya',
      consent: consent(p.lang), callsStopped: false, ...p, study, callTimes: callTimes || null,
      // The patient chose at discharge whether to share their report, and with whom.
      sharing: shares ? [{ id: M.nextId(db, 'share'), name: p.family.name, relation: p.family.relation, contact: p.family.phone,
        addedAt: createdAt, addedBy: 'patient', revokedAt: null }] : [] };
    M.syncSharing(patient);
    db.patients.push(patient);
    const pres = { id: M.nextId(db, 'rx'), patientId: patient.id, medicine: rx.medicine, dose: rx.dose, colour: rx.colour, shape: rx.shape,
      slots: rx.slots, days: rx.days, relation: 'after', startDate: T.addDays(today, -(rx.day - 1)),
      verified: true, createdAt: patient.createdAt };
    db.prescriptions.push(pres);
    M.generateSlots(db, pres);

    // History: everything before the sim clock was confirmed, except the cases below.
    const past = db.slots.filter((s) => s.patientId === patient.id && s.due < db.clock);
    past.forEach((s, i) => {
      const missed = (patient.name === 'Lakshmi Devi' && s.day === 2 && s.slot === 'dinner')
        || (patient.name === 'Arjun' && s.day === 9);
      if (missed) {
        s.status = 'missed';
        const flag = M.addFlag(db, { patientId: patient.id, slotId: s.id, type: 'missed',
          reason: 'Rang 3 times, no answer' });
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
        words, confirmWords: yes, via: 'voice', callId: null, source: M.SELF_REPORTED, condition: M.conditionOf(patient) });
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
  return db;
}

module.exports = { seed };
