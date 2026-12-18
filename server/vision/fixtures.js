'use strict';
// Sample readings, for running with no reader key and for the named samples on the screens.
// A sample reading is what the named sample photo really shows, written out by hand: it is never
// used for a real photo when a reader key is set (see index.js), and the screens say "Sample reading".
// Sheets are made-up patients and clinics. Packs are photos of real packs: a pack carries no
// patient's name. Reports are made-up people with real result rows (fixture-reports.json).
const { table } = require('./text');
const REPORTS = table(require('./fixture-reports.json'));

const line = (drug_name, raw_text, strength, unit, form, frequency_code, meal_timing, duration_days, confidence, more = {}) => ({
  drug_name, raw_text, strength, unit, form, frequency_code, meal_timing, duration_days, is_sos_prn: frequency_code === 'SOS', confidence,
  high_risk_flag: false, high_risk_reason: null, needs_review: false, ...more });
const ANTICOAGULANT = 'Anticoagulant: high bleeding risk, verify exact strength and INR schedule';
const HYPO = 'Hypoglycemia risk: verify meal timing and exact units or mg strength';
const CARDIAC = 'Potent systemic or cardiac medication: verify taper and exact dose';

// name: { header, items, notes (one per item: what the reader was unsure of), problems, sheetNotes }
const SHEETS = table({
  default: { items: [
    line('Amoxiclav', 'Tab. Amoxiclav 625 mg 1-0-1 after food x 5 days', '625', 'mg', 'tablet', '1-0-1', 'after', 5, 0.94),
    line('Pantoprazole', 'Cap. Pantoprazole 40 mg 1-0-0 before breakfast x 5 days', '40', 'mg', 'capsule', '1-0-0', 'before', 5, 0.91),
  ] },
  high_risk: { items: [
    line('Warfarin', 'Tab. Warfarin 5.0 mg 0-0-1 after dinner x 14 days', '5', 'mg', 'tablet', '0-0-1', 'after', 14, 0.82, { high_risk_flag: true, high_risk_reason: ANTICOAGULANT, needs_review: true }),
    line('Paracetamol', 'Tab. Paracetamol 650 mg SOS for fever x 3 days', '650', 'mg', 'tablet', 'SOS', 'after', 3, 0.89, { needs_review: true }),
  ] },
  // A clean printed sheet with one dose corrected by hand and an as-needed medicine.
  cardiology: {
    header: { hospital: 'Sunrise Heart Clinic', patient_name: 'Ramesh Kumar', age: '58', sex: 'M', date: '2026-12-18' },
    items: [
      line('Aspirin', 'Tab. Aspirin 75 mg 0-1-0 after lunch x 30 days', '75', 'mg', 'tablet', '0-1-0', 'after', 30, 0.96),
      line('Atorvastatin', 'Tab. Atorvastatin 40 mg 0-0-1 at bedtime x 30 days', '40', 'mg', 'tablet', '0-0-1', 'after', 30, 0.95),
      line('Metoprolol', 'Tab. Metoprolol 50 mg (struck through) 25 mg 1-0-1 after food x 30 days', '25', 'mg', 'tablet', '1-0-1', 'after', 30, 0.78, { needs_review: true }),
      line('Pantoprazole', 'Cap. Pantoprazole 40 mg 1-0-0 before breakfast x 30 days', '40', 'mg', 'capsule', '1-0-0', 'before', 30, 0.94),
      line('Sorbitrate', 'Tab. Sorbitrate 5 mg SOS for chest pain', '5', 'mg', 'tablet', 'SOS', 'after', null, 0.9, { high_risk_flag: true, high_risk_reason: CARDIAC, needs_review: true }),
    ],
    notes: [{ no: 1 }, { no: 2 }, { no: 3, unclear: ['strength'], struck_out: true, note: 'The printed 50 mg is struck through and 25 mg is written beside it by hand. Read as 25 mg.' }, { no: 4 }, { no: 5 }],
    sheetNotes: { follow_up: 'Review after 30 days' },
  },
  // A mixed Telugu and English sheet with a syrup; two fields are hard to read.
  handwritten: {
    header: { hospital: 'Aarogya Family Clinic', patient_name: 'Lakshmi Devi', age: '46', sex: 'F', date: '2026-12-18' },
    items: [
      line('Amoxiclav', 'Tab. Amoxiclav 625 mg 1-0-1 after food x 5 days', '625', 'mg', 'tablet', '1-0-1', 'after', 5, 0.84),
      line('Pantoprazole', 'Tab. Pantoprazole 40 mg 1-0-0 before breakfast x 5 days', '40', 'mg', 'tablet', '1-0-0', 'before', 5, 0.88),
      line('Sucralfate', 'Syp. Sucralfate 10 ml 1-1-1 before food x 7 days', '10', 'ml', 'syrup', '1-1-1', 'before', 7, 0.62, { needs_review: true }),
      line('Paracetamol', 'Tab. Paracetamol 650 mg SOS for fever', '650', 'mg', 'tablet', 'SOS', 'after', null, 0.71, { needs_review: true }),
    ],
    notes: [
      { no: 1, unclear: [], note: 'A handwritten line. The Telugu under it says one in the morning and one at night, after food.' },
      { no: 2 },
      { no: 3, unclear: ['strength', 'duration_days'], note: 'The dose could be 10 ml or 70 ml, and the days are smudged. Read as 10 ml for 7 days.' },
      { no: 4, unclear: ['strength'], note: 'No unit is written after 650. Read as 650 mg, only when there is fever.' },
    ],
  },
  // A dense eight-medicine discharge table with a blood thinner, insulin and a pain reliever.
  discharge: {
    header: { hospital: 'Lakeview General Hospital', patient_name: 'Suresh Reddy', age: '67', sex: 'M', date: '2026-12-18' },
    items: [
      line('Warfarin', 'Tab. Warfarin 5 mg 0-0-1 after dinner x 14 days', '5', 'mg', 'tablet', '0-0-1', 'after', 14, 0.91, { high_risk_flag: true, high_risk_reason: ANTICOAGULANT, needs_review: true }),
      line('Insulin Glargine', 'Inj. Insulin Glargine 18 units 0-0-1 at bedtime x 30 days', '18', 'units', 'injection', '0-0-1', 'after', 30, 0.89, { high_risk_flag: true, high_risk_reason: HYPO, needs_review: true }),
      line('Aspirin', 'Tab. Aspirin 75 mg 0-1-0 after lunch x 30 days', '75', 'mg', 'tablet', '0-1-0', 'after', 30, 0.93),
      line('Furosemide', 'Tab. Furosemide 40 mg 1-0-0 after breakfast x 14 days', '40', 'mg', 'tablet', '1-0-0', 'after', 14, 0.9),
      line('Amlodipine', 'Tab. Amlodipine 5 mg 1-0-0 after breakfast x 30 days', '5', 'mg', 'tablet', '1-0-0', 'after', 30, 0.92),
      line('Sodium Bicarbonate', 'Tab. Sodium Bicarbonate 500 mg 1-1-1 after food x 30 days', '500', 'mg', 'tablet', '1-1-1', 'after', 30, 0.86),
      line('Calcium Acetate', 'Tab. Calcium Acetate 667 mg 1-1-1 after food x 30 days', '667', 'mg', 'tablet', '1-1-1', 'after', 30, 0.8),
      line('Ibuprofen', 'Tab. Ibuprofen 400 mg SOS for pain', '400', 'mg', 'tablet', 'SOS', 'after', null, 0.87, { needs_review: true }),
    ],
    notes: [{ no: 1 }, { no: 2 }, { no: 3 }, { no: 4 }, { no: 5 }, { no: 6 }, { no: 7, unclear: ['strength'], note: 'The strength reads 667 mg. It could also be 600 mg.' }, { no: 8 }],
    sheetNotes: { follow_up: 'Blood test on day 7. Review in the kidney clinic in 2 weeks.' },
  },
  // Two handwritten pages from a skin clinic: things swallowed and things applied, a line with no
  // time of day, and a shampoo with no schedule at all. Modelled on a real sheet, with made-up names.
  skin: {
    header: { hospital: 'Meadow Skin and Hair Clinic', doctor: 'Dr. Kavitha Rao', doctors: ['Dr. Kavitha Rao'], patient_name: 'Arjun', age: '24', sex: 'M', date: '2026-12-12', valid_days: 15 },
    items: [
      line('Follijuv', 'Cap. Follijuv M N daily AF x 1 month', '', '', 'capsule', '1-0-1', 'after', 30, 0.86),
      line('Minoxidil Solution', 'Minoxidil 5% soln 1 ml w/scalp (N) x 1 month', '5', '%', 'lotion', '0-0-1', 'after', 30, 0.8),
      line('Ketoconazole Shampoo', 'Ketoconazole 2% shampoo 2 mins, rinse x 1 month', '2', '%', 'shampoo', 'AS_DIRECTED', 'after', 30, 0.83),
      line('Azithromycin', 'Tab. Azithromycin 500 mg x 3 days, stop', '500', 'mg', 'tablet', 'AS_DIRECTED', 'after', 3, 0.9),
      line('Salicylic Acid Face Wash', 'Salicylic acid foaming face wash C M/E x 1 month', '', '', 'wash', '1-0-1', 'after', 30, 0.77),
      line('Moisturiser', 'Ceramide moisturiser face M/E x 1 month', '', '', 'lotion', '1-0-1', 'after', 30, 0.82),
      line('Sunscreen SPF 50', 'Sunscreen SPF 50, 2 F/L for w/f (M), 2 hrly reapply x 1 month', '', '', 'sunscreen', '1-0-0', 'after', 30, 0.81),
      line('Tacrolimus Ointment', 'Tacrolimus oint 0.1% on sites (N) x 10 days, stop', '0.1', '%', 'ointment', '0-0-1', 'after', 10, 0.74, { needs_review: true }),
    ],
    notes: [
      { no: 1, note: 'M and N are written under the name: morning and night, after food.' },
      { no: 2, unclear: ['strength'], note: 'The amount reads 1 ml on the scalp at night. The 5% is written small.' },
      { no: 3, instructions: 'Leave on for 2 minutes, then rinse', note: 'A shampoo with no time of day.' },
      { no: 4, note: 'No time of day is written beside this tablet. Choose the times before confirming.' },
      { no: 5, instructions: 'Cleanse morning and evening' },
      { no: 6 },
      { no: 7, instructions: 'Two finger lengths for the whole face. Reapply every 2 hours.' },
      { no: 8, unclear: ['duration_days'], instructions: 'On the affected sites only', note: 'The days read 10, then stop. The 1 could be a 7.' },
    ],
    sheetNotes: { diagnosis: 'Written in short form on page 1', tests_advised: ['Vitamin profile'], follow_up: 'Review after 1 month, or sooner if needed' },
  },
  // One handwritten page from a neurosurgery out-patient desk: two-mark doses, a dose written over.
  neuro: {
    header: { hospital: 'Riverbend Hospitals', doctor: 'Dr. S. Prakash Reddy', doctors: ['Dr. S. Prakash Reddy'], patient_name: 'Lakshmi Devi', age: '67', sex: 'F', date: '2026-12-15', valid_days: 20 },
    items: [
      line('Ginkoren-D', 'T. Ginkoren-D 1 - 0 x 10 days', '', '', 'tablet', '1-0-0', 'after', 10, 0.83),
      line('Inderal', 'T. Inderal 10 mg 0 - 1 (HS) x 10 days', '10', 'mg', 'tablet', '0-0-1', 'after', 10, 0.72, { needs_review: true }),
      line('Flupistor-P', 'T. Flupistor-P 1 - 1 x 3 days', '', '', 'tablet', '1-0-1', 'after', 3, 0.8),
    ],
    notes: [
      { no: 1, note: 'Two dose marks, one and zero: morning only. The bracket beside lines 1 and 2 says 10 days.' },
      { no: 2, unclear: ['strength'], struck_out: true, alternatives: ['Inderal LA'], note: 'The 10 mg is written over an earlier mark. Read as 10 mg, at bedtime.' },
      { no: 3 },
    ],
    sheetNotes: { complaints: 'Headache for 2 days', vitals: 'BP and pulse are written at the top right', tests_advised: ['CT brain'], follow_up: null },
  },
});
// name: list of items, as other code and tests have always read them.
const FIXTURES = table(Object.fromEntries(Object.entries(SHEETS).map(([k, v]) => [k, v.items])));

// ---- medicine packs ---------------------------------------------------------------------------
const made = (...xs) => xs.map(([name, strength, unit]) => ({ name, strength: strength || null, unit: unit || null }));
const strip = (more) => ({ pack_type: 'strip', side: 'back', readable: true, partial: false, confidence: 0.93, ...more });
const sample = (brand, name, strength) => strip({ brand, composition: made([name, strength, 'mg']), strength, unit: 'mg', batch: 'SAMPLE01', expiry: '09/2028' });
const ONE = {
  // Made-up packs drawn for the demo.
  aspirin: [sample('Aspirin Gastro-resistant Tablets IP', 'Aspirin', '75')],
  atorvastatin: [sample('Atorvastatin Tablets IP', 'Atorvastatin', '40')],
  metoprolol: [sample('Metoprolol Tablets IP', 'Metoprolol', '25')],
  pantoprazole: [sample('Pantoprazole Gastro-resistant Tablets IP', 'Pantoprazole', '40')],
  amoxiclav: [strip({ brand: 'Amoxycillin and Potassium Clavulanate Tablets IP', composition: 'Amoxycillin and Clavulanic acid', strength: '625', unit: 'mg', batch: 'SAMPLE01', expiry: '09/2028' })],
  cetirizine: [sample('Cetirizine Tablets IP', 'Cetirizine hydrochloride', '10')],
  expired: [strip({ brand: 'Atorvastatin Tablets IP', composition: made(['Atorvastatin', '40', 'mg']), strength: '40', unit: 'mg', batch: 'SAMPLE02', mfg: '07/2024', expiry: '06/2026' })],
  blurred: [{ pack_type: 'strip', side: 'unknown', readable: false, confidence: 0.2, note: 'The photo is blurred. Hold the phone steady and take it again.' }],
  // Photos of real packs, read by eye.
  telvas_h: [strip({ brand: 'Telvas H 40/12.5', composition: made(['Telmisartan', '40', 'mg'], ['Hydrochlorothiazide', '12.5', 'mg']), batch: 'SPH261295', mfg: 'AUG.2026', expiry: 'JUL.2028', mrp: '99.00',
    maker: 'Aristo Pharmaceuticals', confidence: 0.92, note: 'The foil is holographic: the batch block at the edge is the clearest part.' })],
  omlek_rd: [strip({ brand: 'Omlek RD SR', composition: made(['Rabeprazole', '20', 'mg'], ['Domperidone', '30', 'mg']), form: 'capsule', batch: 'XCOE25006', mfg: '08/2025', expiry: '07/2027', mrp: '151.10',
    maker: 'J. B. Chemicals and Pharmaceuticals', confidence: 0.94 })],
  ferrous: [strip({ brand: null, composition: made(['Ferrous Ascorbate'], ['Folic Acid']), batch: 'GG435009', mfg: '11/2025', expiry: '10/2027', mrp: '180.46', maker: 'Dr. Reddy\'s Laboratories', partial: true, confidence: 0.82,
    note: 'Three pockets are pushed out and the foil is torn over the brand name. The contents line is whole.' })],
  flupistor_cut: [strip({ brand: 'Flupistor-P', composition: made(['...amol']), likely: 'Flupistor-P (flupirtine and paracetamol)', batch: 'BLPT-475', mfg: 'JUL-2026', expiry: 'JUN-2028', mrp: '250.00', partial: true, confidence: 0.76,
    note: 'The strip is cut in half. The brand name is whole. Of the contents only the end of a word and "Tablets" are left.' })],
  inderal_cut: [strip({ brand: 'Inderal 10', composition: [], batch: null, mfg: null, expiry: null, maker: 'Abbott Healthcare', hand_notes: 'A Telugu word is written across the print in blue pen', partial: true, confidence: 0.7,
    note: 'A narrow strip cut from the sheet. The brand and 10 are readable. The batch and dates are cut through the middle.' })],
  ginkoren_box: [{ pack_type: 'box', side: 'front', brand: 'Ginkoren-D', composition: made(['Ginkgo Biloba', '40', 'mg'], ['Vitamin D3', '600', 'IU']), form: 'tablet', units_total: 30, readable: true, partial: false, confidence: 0.96,
    note: 'A box. The batch and expiry are on another side.' }],
  metital_used: [strip({ brand: 'Metital', composition: made(['Myo-inositol', '600', 'mg'], ['Metformin hydrochloride', '500', 'mg']), mfg: 'JUN.2025', expiry: 'MAY.2027', mrp: '466.81', units_total: 15, hand_notes: 'Blue pen over the batch number',
    partial: true, confidence: 0.78, note: 'A used strip: the pushed-out foil breaks up the print, and the batch number is under a pen mark.' })],
  redotil: [strip({ brand: 'Redotil', composition: made(['Racecadotril', '100', 'mg']), form: 'capsule', mfg: 'MAY.2025', expiry: 'APR.2027', maker: 'Dr. Reddy\'s Laboratories', units_total: 15, units_left: 1, partial: true, confidence: 0.8,
    note: 'Nearly empty: one capsule is left. The batch block is broken up by the torn foil.' })],
  easywin_torn: [strip({ brand: 'Easywin-DSR', composition: made(['Esomeprazole'], ['Domperidone']), form: 'capsule', batch: 'EGF164', mfg: 'JUN.2026', expiry: 'MAY.2028', mrp: '185.00', partial: true, confidence: 0.84,
    note: 'Half the strip is torn away. The name, contents and batch block are on the half that is left.' })],
  aspirin_torn: [strip({ brand: null, composition: made(['...'], ['Aspirin']), form: 'capsule', mfg: '05/2026', expiry: '04/2028', maker: 'Sun Pharma Laboratories', partial: true, confidence: 0.55,
    note: 'A torn corner of a strip. It reads "and Aspirin Capsules": the first medicine in the name is torn off.' })],
  plain_foil: [{ pack_type: 'strip', side: 'front', units_total: 10, units_left: 7, readable: false, confidence: 0.3, note: 'This is the plain side of the strip. Turn it over so the printed name faces the camera.' }],
  acnelude: [{ pack_type: 'box', side: 'front', brand: 'Acnelude Body Acne Spray', composition: [], form: 'spray', maker: 'NSK Pharmaceuticals', readable: true, partial: false, confidence: 0.95, note: 'A box of a skin spray, 50 ml.' }],
};
// One photo of three strips lying side by side: a torn one and two whole ones.
const PACKS = table({ ...ONE, three: [ONE.aspirin_torn[0], ONE.telvas_h[0], ONE.omlek_rd[0]] });

// The sample reports as files, so "open the file" works for a sample the same as for a real upload.
const SAMPLE_REPORT_FILES = table({
  panel_october: { name: 'Sample lab panel, October.pdf', file: '/img/docs/sample-panel-october.pdf' },
  checkup_november: { name: 'Sample health check, November.pdf', file: '/img/docs/sample-checkup-november.pdf' },
});

module.exports = { SHEETS, FIXTURES, PACKS, REPORTS, SAMPLE_REPORT_FILES };
