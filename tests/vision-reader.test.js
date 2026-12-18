'use strict';
// The reader's own rules, with no server and no network: how text, names, dose marks, dates and
// expiry dates are read, how a line and a pack are scored, how two readings are compared, and what
// the checks say about a whole sheet. The cases are the ones real sheets and packs brought up.
const test = require('node:test');
const assert = require('node:assert/strict');

const T = require('../server/vision/text');
const L = require('../server/vision/lexicon');
const S = require('../server/vision/sheet');
const K = require('../server/vision/pack');
const R = require('../server/vision/labreport');
const { scoreLine, scoreSheet, scorePack, bandOf } = require('../server/vision/score');
const { mergeSheets } = require('../server/vision/consensus');
const F = require('../server/vision/fixtures');
const P = require('../server/vision/protocol');

test('dates are read the way they are printed in India, and a date that cannot be is refused', () => {
  assert.deepEqual(T.monthYear('EXP.JUL.2028'), { month: 7, year: 2028 });
  assert.deepEqual(T.monthYear('07/2027'), { month: 7, year: 2027 });
  assert.deepEqual(T.monthYear('Jun-2028'), { month: 6, year: 2028 });
  assert.deepEqual(T.monthYear('05/28'), { month: 5, year: 2028 });
  assert.deepEqual(T.monthYear('2027-07'), { month: 7, year: 2027 });
  assert.equal(T.monthYear('13/2027'), null, 'there is no month 13');
  assert.equal(T.monthYear(''), null);
  assert.equal(T.dayFirstDate('13/Nov/2026'), '2026-11-13');
  assert.equal(T.dayFirstDate('18/11/2026'), '2026-11-18');
  assert.equal(T.dayFirstDate('01/8/25'), '2025-08-01');
  assert.equal(T.dayFirstDate('2026-12-15'), '2026-12-15');
  assert.equal(T.dayFirstDate('31/02/2026'), null, 'February has no 31st');
  assert.equal(T.dayFirstDate('not a date'), null);
});

test('two spellings of one person are the same name; two people are not', () => {
  assert.equal(T.sameName('Mrs.D.SOUDHA MANI', 'Sowdamani B'), 'same');
  assert.equal(T.sameName('Lakshmi Devi', 'LAKSHMI DEVI K'), 'same');
  assert.equal(T.sameName('Ramesh Kumar', 'Rahul B'), 'different');
  assert.equal(T.sameName('Arjun', 'Lakshmi Devi'), 'different');
  assert.equal(T.sameName('', 'Lakshmi Devi'), 'unknown', 'no name on the sheet is not a mismatch');
});

test('a model answer is read as JSON even inside a code fence or with words around it, and never throws', () => {
  assert.deepEqual(T.parseJson('{"a": 1}'), { a: 1 });
  assert.deepEqual(T.parseJson('```json\n{"a": 1}\n```'), { a: 1 });
  assert.deepEqual(T.parseJson('Here is the result: {"a": {"b": 2}} Hope it helps.'), { a: { b: 2 } });
  assert.equal(T.parseJson('I could not read the photo.'), null);
  assert.equal(T.parseJson(''), null);
  assert.equal(T.parseJson('{"a": '), null);
});

test('medicine names are checked against the lists: brands, generics and near spellings', () => {
  assert.deepEqual(L.ingredientsOf('Telvas H'), L.ingredientsOf('Telma H'), 'two brands of the same two medicines');
  assert.ok(L.sameIngredients('Omlek RD', 'Rabeprazole and Domperidone'));
  assert.equal(L.known('Azithroymcin').kind, 'generic', 'a near spelling still finds the medicine');
  assert.equal(L.known('Easywin-DSR').kind, 'brand');
  assert.equal(L.known('Zzyqx').kind, null, 'an unknown word is not forced onto a medicine');
  assert.equal(L.known('').kind, null);
});

test('dose marks and shorthand are read as morning-noon-night; a line with none says so', () => {
  const freq = (t) => L.frequencyOf(t).code;
  assert.equal(freq('Tab. Aspirin 75 mg 0-1-0 after lunch'), '0-1-0');
  assert.equal(freq('T. Ginkoren-D 1 - 0 x 10 days'), '1-0-0', 'two marks are morning and night');
  assert.equal(freq('T. Inderal 10 mg 0 - 1'), '0-0-1');
  assert.equal(freq('Cap. Follijuv M N daily'), '1-0-1');
  assert.equal(freq('Syp. Sucralfate 10 ml TDS'), '1-1-1');
  assert.equal(freq('Tab. X 5 mg QID'), '1-1-1-1');
  assert.equal(freq('Tab. X 5 mg HS'), '0-0-1');
  assert.equal(freq('Tab. X 5 mg BD'), '1-0-1');
  assert.equal(L.frequencyOf('Tab. Azithromycin 500 mg x 3 days').found, false, 'no time of day is not turned into one');
  assert.equal(L.frequencyOf('Tab. X 5-10 mg').found, false, 'a dose range is not a dose mark');
  assert.equal(L.durationOf('x 10 days'), 10);
  assert.equal(L.durationOf('for 2 weeks'), 14);
  assert.equal(L.durationOf('x 1 month'), 30);
  assert.equal(L.durationOf('5/7'), 5);
  assert.equal(L.durationOf('2/52'), 14);
  assert.equal(L.durationOf('1/12'), 30);
  assert.equal(L.durationOf('Tab. X 500 mg'), null);
});

test('a line read from a photo never has a time, a dose or a unit that was not on it', () => {
  const noTime = S.normalizeVisionItem({ drug_name: 'Azithromycin', strength: '500', unit: 'mg', form: 'tablet', raw_text: 'Tab. Azithromycin 500 mg x 3 days', duration_days: 3, confidence: 0.9 }, { strict: true });
  assert.equal(noTime.frequency_code, S.NO_TIMES);
  assert.deepEqual(S.scheduleOf(noTime).slots, [], 'no slots are made up');
  assert.equal(S.kindOfLine(noTime), 'timed', 'a swallowed medicine still needs a nurse to choose its times');

  const marks = S.normalizeVisionItem({ drug_name: 'Ginkoren-D', form: 'tablet', raw_text: 'T. Ginkoren-D 1 - 0 x 10 days', confidence: 0.83 }, { strict: true });
  assert.equal(marks.strength, '', 'the 1 of a dose mark is not a dose');
  assert.equal(marks.frequency_code, '1-0-0');
  assert.equal(marks.duration_days, 10);

  const noUnit = S.normalizeVisionItem({ drug_name: 'Sucralfate', strength: '10', form: 'syrup', frequency_code: '1-1-1', duration_days: 7, confidence: 0.9 }, { strict: true });
  assert.equal(noUnit.unit, '', 'a missing unit is not taken as mg');
  assert.ok(S.reviewOf(noUnit).unclear.includes('strength'));
  assert.match(S.reviewOf(noUnit).reasons.join(' '), /no unit/);

  // A typed line keeps its old meaning: with no time words it is morning and night.
  assert.equal(S.parseMedicationLine('Tab. Amoxiclav 625 mg x 5 days').frequency_code, '1-0-1');
});

test('medicines taken at set times get calls, a when-needed one never does, and something put on at set times gets reminders only if wanted', () => {
  const item = (more) => S.normalizeVisionItem({ drug_name: 'X', strength: '5', unit: 'mg', duration_days: 5, confidence: 0.9, ...more }, { strict: true });
  assert.equal(S.kindOfLine(item({ form: 'tablet', frequency_code: '1-0-1' })), 'timed');
  assert.equal(S.kindOfLine(item({ form: 'tablet', frequency_code: 'SOS' })), 'as_needed');
  assert.equal(S.kindOfLine(item({ form: 'ointment', frequency_code: '0-0-1' })), 'applied', 'an ointment at night is put on: its reminders are the patient\'s choice');
  assert.equal(S.kindOfLine(item({ form: 'cream', frequency_code: '1-0-1' })), 'applied');
  assert.equal(S.kindOfLine(item({ form: 'lotion', frequency_code: null })), 'as_directed', 'with no times on the sheet there is nothing to remind about');
  assert.equal(S.kindOfLine(item({ form: 'shampoo', frequency_code: null })), 'as_directed');
  assert.equal(S.kindOfLine(item({ form: 'drops', frequency_code: '1-1-1' })), 'timed', 'eye drops at set times keep their calls');
  assert.equal(S.kindOfLine(item({ form: 'injection', frequency_code: '0-0-1' })), 'timed', 'insulin at night keeps its calls');
  assert.equal(S.kindOfLine(item({ form: 'spray', frequency_code: null })), 'as_directed');
  assert.match(S.meaningOf(item({ drug_name: 'Tacrolimus Ointment', strength: '0.1', unit: '%', form: 'ointment', frequency_code: '0-0-1', duration_days: 10 })), /once a day, at night, for 10 days\. Reminders only if the patient wants them\./);
  assert.deepEqual(S.scheduleOf(item({ form: 'ointment', frequency_code: '0-0-1' })).slots, ['night']);
});

test('the score has three bands, always with reasons, and only two readers agreeing lifts a line to clear', () => {
  assert.equal(bandOf(85).key, 'clear');
  assert.equal(bandOf(84).key, 'check');
  assert.equal(bandOf(59).key, 'hard');
  const item = { drug_name: 'Aspirin', strength: '75', unit: 'mg', frequency_code: '0-1-0', duration_days: 30, confidence: 0.8 };
  const alone = scoreLine(item, { knownName: true, inOcr: true, swallowed: true, timed: true });
  assert.equal(alone.band, 'check', 'a name on the list and in the OCR text is support, not proof');
  assert.equal(alone.score, 84);
  const agreed = scoreLine(item, { agree: { name: true, strength: true, frequency: true, duration: true }, knownName: true, swallowed: true, timed: true });
  assert.equal(agreed.band, 'clear');
  assert.match(agreed.reasons.join(' '), /Two readers read this line the same way/);
  const clash = scoreLine({ ...item, confidence: 0.95 }, { agree: { name: true, strength: false, frequency: true, duration: true }, knownName: true, swallowed: true, timed: true });
  assert.ok(clash.score <= 68 && clash.band === 'check', 'two readers disagreeing on the dose caps the line');
  assert.match(clash.reasons.join(' '), /read the dose differently/);
  const names = scoreLine({ ...item, confidence: 0.95 }, { agree: { name: false, strength: true, frequency: true, duration: true }, swallowed: true, timed: true });
  assert.equal(names.band, 'hard', 'two different names is hard to read');
  assert.equal(scoreLine({ ...item, confidence: 0.95 }, { onlyOne: true, swallowed: true, timed: true }).band, 'hard');
  assert.equal(scoreLine({ ...item, drug_name: '', confidence: 0.9 }, {}).band, 'hard');
  const struck = scoreLine({ ...item, confidence: 0.95 }, { struck: true, agree: { name: true, strength: true, frequency: true, duration: true } });
  assert.ok(struck.score <= 80 && struck.band === 'check', 'a crossed-out line is never clear');
  const sheet = scoreSheet([{ score: 90, band: 'clear' }, { score: 70, band: 'check' }], ['blurred', 'glare', 'not-a-problem']);
  assert.equal(sheet.score, 60);
  assert.deepEqual([sheet.clear, sheet.check, sheet.hard], [1, 1, 0]);
  assert.deepEqual(sheet.reasons, ['The photo is blurred', 'Light is reflecting off the page']);
  assert.equal(scoreSheet([], []).score, 0);
});

test('a line with something missing is never called clear, even when two readers agree on the rest', () => {
  const item = S.normalizeVisionItem({ drug_name: 'Pantoprazole', form: 'tablet', strength: '40', unit: 'mg', frequency_code: '1-0-0', confidence: 0.97 }, { strict: true });
  assert.equal(item.duration_days, null);
  const read = S.reviewOf(item, {}, { agree: { name: true, strength: true, frequency: true, duration: true }, readers: 2 });
  assert.equal(read.band, 'check');
  assert.equal(read.score, 84);
  assert.match(read.reasons.join(' '), /No number of days is written/);
  // The same holds for a line that comes back from a screen with a higher figure on it.
  const back = S.reviewOf({ ...item, confidence: 0.99 }, {}, { final: true });
  assert.equal(back.band, 'check');
  assert.deepEqual(back.reasons, ['No number of days is written']);
});

test('a line that came back from the screen keeps its score: checking twice never moves it', () => {
  const read = S.normalizeVisionItem({ drug_name: 'Inderal', strength: '10', unit: 'mg', form: 'tablet', frequency_code: '0-0-1', duration_days: 10, confidence: 0.72 }, { strict: true });
  const first = S.reviewOf(read, { unclear: ['strength'], struck_out: true });
  const again = S.reviewOf({ ...read, confidence: first.score / 100 }, { unclear: first.unclear, reasons: first.reasons }, { final: true });
  assert.equal(again.score, first.score);
  assert.deepEqual(again.reasons, first.reasons);
  assert.deepEqual(again.unclear, first.unclear);
});

test('the checks on a whole sheet catch the wrong person, an old date, a missing page and a medicine twice', () => {
  const line = (drug_name, no, more = {}) => ({ item: { drug_name, form: 'tablet', is_sos_prn: false, ...more }, review: { no } });
  const run = (over) => S.sheetChecks({ header: {}, items: [], reviews: [], patientName: 'Lakshmi Devi', today: '2026-12-18', ...over });
  const codes = (over) => run(over).map((w) => `${w.level}:${w.code}`);
  assert.deepEqual(codes({ kind: 'lab_report' }), ['stop:wrong_kind']);
  assert.match(run({ kind: 'medicine_pack' })[0].text, /medicine pack, not a prescription/);
  assert.deepEqual(codes({ header: { patientName: 'Ramesh Kumar' } }), ['stop:name_differs']);
  assert.deepEqual(codes({ header: { patientName: 'LAKSHMI DEVI' } }), []);
  assert.deepEqual(codes({ header: { date: '2026-12-25' } }), ['warn:date_ahead']);
  assert.deepEqual(codes({ header: { date: '2026-11-20', validDays: 15 } }), ['warn:sheet_old']);
  assert.deepEqual(codes({ header: { date: '2026-12-10', validDays: 15 } }), []);
  assert.deepEqual(codes({ header: { date: '2026-10-01' } }), ['warn:sheet_old'], 'more than 30 days old with no validity printed');
  assert.deepEqual(codes({ problems: ['blurred'] }), ['warn:blurred']);
  const two = [line('Aspirin', 3), line('Atorvastatin', 4)];
  assert.deepEqual(codes({ header: { hospital: 'A Clinic' }, items: two.map((l) => l.item), reviews: two.map((l) => l.review) }), ['warn:page_missing']);
  const gap = [line('Aspirin', 1), line('Atorvastatin', 3)];
  assert.deepEqual(codes({ header: { hospital: 'A Clinic' }, items: gap.map((l) => l.item), reviews: gap.map((l) => l.review) }), ['warn:line_missing']);
  const twice = [line('Aspirin', 1), line('Aspirin', 2)];
  assert.deepEqual(codes({ header: { hospital: 'A Clinic' }, items: twice.map((l) => l.item), reviews: twice.map((l) => l.review) }), ['warn:twice']);
  const brands = [line('Telvas H', 1), line('Telma H', 2)];
  assert.deepEqual(codes({ header: { hospital: 'A Clinic' }, items: brands.map((l) => l.item), reviews: brands.map((l) => l.review) }), ['warn:same_medicine']);
  const blank = [line('Aspirin', 1), line('', 2)];
  assert.deepEqual(codes({ header: { hospital: 'A Clinic' }, items: blank.map((l) => l.item), reviews: blank.map((l) => l.review) }), ['warn:line_unread']);
  assert.deepEqual(codes({ items: [line('Aspirin', 1).item], reviews: [{ no: 1 }] }), ['info:no_hospital']);
  assert.deepEqual(codes({ header: { hospital: 'A Clinic', doctors: ['Dr. A', 'Dr. B'] }, items: [line('Aspirin', 1).item], reviews: [{ no: 1 }] }), ['info:many_doctors']);
});

test('a letterhead is cleaned before it can reach a call line or a screen', () => {
  const h = S.headerOf({ hospital: '  <b>Viswasa</b> Hospital "{name}" \n', hospital_latin: 'Viswasa Hospital', doctors: ['Dr. A. Rao', 'Dr. A. Rao', 'x'], date: '13/Nov/2026', patient_name: 'Mrs. D. Soudha Mani', valid_days: 15 });
  assert.equal(h.hospital, 'bViswasa/b Hospital name', 'markup and braces are stripped, so nothing can be filled in or run');
  assert.equal(h.doctor, 'Dr. A. Rao', 'one doctor on the letterhead wrote the sheet');
  assert.deepEqual(h.doctors, ['Dr. A. Rao']);
  assert.equal(h.date, '2026-11-13');
  assert.equal(h.validDays, 15);
  const telugu = S.headerOf({ hospital: 'శ్రీ బాలాజీ హాస్పిటల్', hospital_latin: 'Sri Balaji Hospital', doctors: ['Dr. A', 'Dr. B'] });
  assert.equal(telugu.hospital, 'శ్రీ బాలాజీ హాస్పిటల్');
  assert.equal(telugu.hospitalLatin, 'Sri Balaji Hospital');
  assert.equal(telugu.doctor, '', 'with two doctors on the letterhead nobody is chosen');
  assert.equal(S.headerOf({ hospital: 'A'.repeat(300) }).hospital.length <= 60, true);
  assert.equal(S.headerOf({ hospital: 'x' }).hospital, '', 'one or two letters are not a name');
  assert.equal(S.headerOf({ valid_days: 9999 }).validDays, null);
  assert.equal(S.headerOf({}).date, null);
});

// One reader's answer for a sheet, as the reader hands it to the comparison.
const reading = (provider, lines, header = {}) => ({ provider, kind: 'prescription', problems: [], header: S.headerOf(header), notes: {}, transcript: [],
  lines: lines.map((raw) => ({ item: S.normalizeVisionItem(raw, { strict: true }), given: raw })) });

test('two readings of one sheet are compared line by line, and no reading is thrown away', () => {
  const a = reading('gemini', [
    { no: 1, drug_name: 'Aspirin', strength: '75', unit: 'mg', form: 'tablet', frequency_code: '0-1-0', duration_days: 30, confidence: 0.9 },
    { no: 2, drug_name: 'Metoprolol', strength: '25', unit: 'mg', form: 'tablet', frequency_code: '1-0-1', duration_days: 30, confidence: 0.8 },
    { no: 3, drug_name: 'Pantoprazole', strength: '40', unit: 'mg', form: 'capsule', frequency_code: '1-0-0', duration_days: 30, confidence: 0.9 },
  ], { hospital: 'Sunrise Heart Clinic', doctor: 'Dr. Rao' });
  const b = reading('chatgpt', [
    { no: 1, drug_name: 'Aspirin', strength: '75', unit: 'mg', form: 'tablet', frequency_code: '0-1-0', duration_days: 30, confidence: 0.92 },
    { no: 2, drug_name: 'Metoprolol', strength: '50', unit: 'mg', form: 'tablet', frequency_code: '1-0-1', duration_days: 30, confidence: 0.85 },
    { no: 4, drug_name: 'Sorbitrate', strength: '5', unit: 'mg', form: 'tablet', frequency_code: 'SOS', confidence: 0.8 },
  ], { hospital: 'Sunrise Heart Clinic', doctor: 'Dr. Reddy' });
  const m = mergeSheets([a, b]);
  assert.deepEqual(m.lines.map((l) => l.item.drug_name), ['Aspirin', 'Metoprolol', 'Pantoprazole', 'Sorbitrate'], 'a line only one reader found is kept');
  const [aspirin, metoprolol, panto, sorbitrate] = m.lines.map((l) => S.reviewOf(l.item, l.given, l.facts));
  assert.equal(aspirin.band, 'clear');
  assert.equal(metoprolol.band, 'check');
  assert.ok(metoprolol.unclear.includes('strength'));
  assert.match(metoprolol.note, /Dose read as 25 mg or 50 mg/, 'both readings are shown to the nurse');
  assert.equal(panto.band, 'hard', 'found by one reader only');
  assert.match(panto.reasons.join(' '), /Only one of the two readers/);
  assert.equal(sorbitrate.band, 'hard');
  assert.deepEqual(m.header.doubt, ['doctor']);
  assert.equal(m.header.other.doctor, 'Dr. Reddy');
  assert.equal(m.header.hospital, 'Sunrise Heart Clinic');

  // Two readers naming the same medicine by brand and by contents agree on the name.
  const brand = mergeSheets([reading('gemini', [{ no: 1, drug_name: 'Telvas H', form: 'tablet', frequency_code: '1-0-0', duration_days: 30, confidence: 0.8 }]),
    reading('chatgpt', [{ no: 1, drug_name: 'Telma H', form: 'tablet', frequency_code: '1-0-0', duration_days: 30, confidence: 0.8 }])]);
  assert.equal(brand.lines[0].facts.agree.name, true);
  // A line both readers found at the same place but read as two different names stays one line,
  // with both names shown.
  const twoNames = mergeSheets([reading('gemini', [{ no: 1, drug_name: 'Zolfresh', strength: '10', unit: 'mg', form: 'tablet', frequency_code: '0-0-1', duration_days: 5, confidence: 0.6 }]),
    reading('chatgpt', [{ no: 1, drug_name: 'Zifi', strength: '200', unit: 'mg', form: 'tablet', frequency_code: '1-0-1', duration_days: 5, confidence: 0.6 }])]);
  assert.equal(twoNames.lines.length, 1);
  assert.equal(S.reviewOf(twoNames.lines[0].item, twoNames.lines[0].given, twoNames.lines[0].facts).band, 'hard');
  assert.equal(S.reviewOf(twoNames.lines[0].item, twoNames.lines[0].given, twoNames.lines[0].facts).alternatives.length, 1, 'the other name is offered to the nurse');
  // One reader alone: every line says so, and nothing is marked agreed.
  const single = mergeSheets([a]);
  assert.equal(single.lines[0].facts.readers, 1);
  assert.equal(single.lines[0].facts.agree, undefined);
});

test('two readers agree on a name only when it is the same name: a letter or a suffix apart is for the nurse to settle', () => {
  const { sameName } = require('../server/vision/consensus');
  for (const [a, b] of [['Telma', 'Telma H'], ['Inderal', 'Inderal LA'], ['Glycomet', 'Glycomet GP'], ['Flupistor', 'Flupiston'], ['Glycomet GP1', 'Glycomet GP2'], ['Zolfresh', '']]) assert.equal(sameName(a, b), false, `${a} / ${b}`);
  for (const [a, b] of [['Ginkoren-D', 'Ginkoren D'], ['Pantoprazole 40', 'Pantoprazole'], ['ASPIRIN', 'Aspirin'], ['Dolo 650', 'Paracetamol']]) assert.equal(sameName(a, b), true, `${a} / ${b}`);
  const one = (drug_name, more = {}) => ({ no: 1, drug_name, strength: '40', unit: 'mg', form: 'tablet', frequency_code: '1-0-0', duration_days: 30, confidence: 0.95, ...more });
  const suffix = mergeSheets([reading('gemini', [one('Telma')]), reading('chatgpt', [one('Telma H')])]);
  assert.equal(suffix.lines.length, 1, 'still one line of the sheet');
  const seen = S.reviewOf(suffix.lines[0].item, suffix.lines[0].given, suffix.lines[0].facts);
  assert.equal(seen.band, 'hard');
  assert.ok(seen.unclear.includes('drug_name'));
  assert.match(seen.note, /Name read as Telma or Telma H/);
  assert.equal(seen.alternatives.length, 1, 'the other reading is one tap away for the nurse');
  // The same times written two ways are the same times.
  const times = mergeSheets([reading('gemini', [one('Metoprolol', { frequency_code: 'BD' })]), reading('chatgpt', [one('Metoprolol', { frequency_code: '1-0-1' })])]);
  assert.equal(times.lines[0].facts.agree.frequency, true);
  const other = mergeSheets([reading('gemini', [one('Metoprolol', { frequency_code: 'OD' })]), reading('chatgpt', [one('Metoprolol', { frequency_code: '1-0-1' })])]);
  assert.equal(other.lines[0].facts.agree.frequency, false);
  // A date one day apart is a different date, however alike the digits look.
  const dates = mergeSheets([reading('gemini', [one('Aspirin')], { date: '2026-12-15' }), reading('chatgpt', [one('Aspirin')], { date: '2026-12-16' })]);
  assert.deepEqual(dates.header.doubt, ['date']);
  assert.equal(dates.header.other.date, '2026-12-16');
});

test('an expiry date is read off the pack and compared with today, to the last day of its month', () => {
  const pack = (expiry, more = {}) => K.normalizePack({ brand: 'Atorvastatin Tablets IP', composition: [{ name: 'Atorvastatin', strength: '40', unit: 'mg' }], expiry, readable: true, ...more });
  assert.equal(K.expiryOf(pack('06/2026'), '2026-12-18').status, 'expired');
  assert.equal(K.expiryOf(pack('12/2026'), '2026-12-18').status, 'soon', 'good to the last day of December, 13 days away');
  assert.equal(K.expiryOf(pack('12/2026'), '2026-12-31').status, 'soon');
  assert.equal(K.expiryOf(pack('12/2026'), '2027-01-01').status, 'expired');
  assert.equal(K.expiryOf(pack('JUL.2028'), '2026-12-18').status, 'ok');
  assert.equal(K.expiryOf(pack(null), '2026-12-18').status, 'unknown', 'no date read is unknown, never fine');
  assert.equal(K.expiryOf(pack('JUL.2028'), '2026-12-18').text, 'July 2028');
  const bestBefore = pack('Best before 24 months from the date of manufacture', { mfg: '08/2025' });
  assert.deepEqual(bestBefore.expiry, { month: 8, year: 2027 });
  assert.equal(pack('24 months').expiry, null, 'months with no manufacture date give no expiry date');
});

test('a pack is compared with the checked prescription by its printed words: eight answers', () => {
  const rx = [{ id: 'rx_1', medicine: 'Telvas H', dose: '40/12.5 mg' }, { id: 'rx_2', medicine: 'Inderal', dose: '10 mg' }, { id: 'rx_3', medicine: 'Aspirin', dose: '75 mg' }, { id: 'rx_4', medicine: 'Flupistor-P', dose: '' }];
  const m = (raw) => K.matchPack(K.normalizePack({ readable: true, ...raw }), rx);
  assert.equal(m({ brand: 'Telvas H 40/12.5', composition: [{ name: 'Telmisartan', strength: '40', unit: 'mg' }, { name: 'Hydrochlorothiazide', strength: '12.5', unit: 'mg' }] }).match, 'matched');
  assert.equal(m({ brand: 'Telma H', composition: [{ name: 'Telmisartan', strength: '40', unit: 'mg' }, { name: 'Hydrochlorothiazide', strength: '12.5', unit: 'mg' }] }).match, 'same_ingredient');
  assert.equal(m({ brand: 'Telvas H 80/12.5', composition: [{ name: 'Telmisartan', strength: '80', unit: 'mg' }, { name: 'Hydrochlorothiazide', strength: '12.5', unit: 'mg' }] }).match, 'strength_differs');
  assert.equal(m({ brand: 'Inderal 10', composition: [] }).match, 'matched', 'a number in the brand name can confirm the strength');
  assert.equal(m({ brand: 'Inderal', composition: [] }).match, 'name_only');
  assert.equal(m({ brand: 'Aspirin Gastro-resistant Tablets IP', composition: [{ name: 'Aspirin', strength: '150', unit: 'mg' }] }).match, 'strength_differs');
  assert.equal(m({ brand: '', composition: [{ name: '...amol' }], likely: 'Flupistor-P (flupirtine and paracetamol)', partial: true }).match, 'partial', 'a torn pack that still fits one medicine on the list');
  assert.equal(m({ brand: 'Cetirizine Tablets IP', composition: [{ name: 'Cetirizine', strength: '10', unit: 'mg' }] }).match, 'different');
  assert.equal(K.matchPack(K.normalizePack({ readable: false }), rx).match, 'unread');
  assert.equal(K.matchPack(null, rx).match, 'unread');
  // A close relative of a medicine on the list is not that medicine. Each of these passed as a
  // match before: the name on the sheet is inside the name on the pack, and the first number fits.
  const TH = [{ name: 'Telmisartan', strength: '40', unit: 'mg' }, { name: 'Hydrochlorothiazide', strength: '12.5', unit: 'mg' }];
  const on = (medicine, dose, raw) => K.matchPack(K.normalizePack({ readable: true, ...raw }), [{ id: 'rx_9', medicine, dose }]).match;
  assert.equal(on('Telma', '40 mg', { brand: 'Telma H 40/12.5', composition: TH }), 'name_differs', 'Telma H is not Telma');
  assert.equal(on('Telmisartan', '40 mg', { brand: 'Telvas H 40/12.5', composition: TH }), 'name_differs', 'a combination is not the single medicine');
  assert.equal(on('Inderal', '40 mg', { brand: 'Inderal LA 40', composition: [{ name: 'Propranolol', strength: '40', unit: 'mg' }] }), 'name_differs', 'a long-acting form is not the plain one');
  assert.equal(on('Pantoprazole', '40 mg', { brand: 'Pan-D', composition: [{ name: 'Pantoprazole', strength: '40', unit: 'mg' }, { name: 'Domperidone', strength: '30', unit: 'mg' }] }), 'name_differs');
  assert.equal(on('Zyxa', '', { brand: 'Zyxa Plus' }), 'name_differs', 'for a name the lists do not know, one extra word is enough');
  assert.equal(on('Inderal', '10 mg', { brand: 'Inderol 10' }), 'name_differs', 'one letter away is close, not the same');
  // The ordinary ways a right pack differs from the words on the sheet still match.
  assert.equal(on('Dolo', '650 mg', { brand: 'Dolo 650 Paracetamol Tablets IP', composition: [{ name: 'Paracetamol', strength: '650', unit: 'mg' }] }), 'matched');
  assert.equal(on('Aspirin', '75 mg', { brand: 'Ecosprin 75', composition: [{ name: 'Aspirin', strength: '75', unit: 'mg' }] }), 'matched');
  assert.equal(on('Pantoprazole', '40 mg', { brand: 'Pantoprazole Gastro-resistant Tablets IP', composition: [{ name: 'Pantoprazole', strength: '40', unit: 'mg' }] }), 'matched');
  assert.equal(on('Ginkoren-D', '', { brand: 'Ginkoren-D', composition: [{ name: 'Ginkgo Biloba', strength: '40', unit: 'mg' }, { name: 'Vitamin D3', strength: '600', unit: 'IU' }] }), 'matched');
  // A combination written as one number on the sheet is the sum of what the pack prints.
  const AC = { brand: 'Amoxycillin and Potassium Clavulanate Tablets IP', composition: [{ name: 'Amoxycillin', strength: '500', unit: 'mg' }, { name: 'Clavulanic Acid', strength: '125', unit: 'mg' }] };
  assert.equal(on('Amoxiclav', '625 mg', AC), 'matched');
  assert.equal(on('Amoxiclav', '375 mg', AC), 'strength_differs');
  assert.equal(m({ brand: 'Telvas H' }).rx.id, 'rx_1');
  // A torn pack that fits two medicines on the list fits none: it is not guessed.
  const two = [{ medicine: 'Paracetamol', dose: '500 mg' }, { medicine: 'Aceclofenac and Paracetamol', dose: '' }];
  assert.equal(K.matchPack(K.normalizePack({ readable: true, partial: true, composition: [{ name: '...cetamol' }] }), two).match, 'different');
  assert.equal(m({ brand: 'Telvas H' }, []).match !== undefined, true);
  assert.equal(K.matchPack(K.normalizePack({ readable: true, brand: 'Aspirin' }), []).match, 'different', 'with no checked prescription nothing matches');
});

test('every real pack that was photographed gives the answer a careful person would', () => {
  const regimen = [{ id: 'a', medicine: 'Telvas H', dose: '40/12.5 mg' }, { id: 'b', medicine: 'Omlek RD SR', dose: '' }, { id: 'c', medicine: 'Inderal', dose: '10 mg' },
    { id: 'd', medicine: 'Ginkoren-D', dose: '' }, { id: 'e', medicine: 'Flupistor-P', dose: '' }, { id: 'f', medicine: 'Esomeprazole and Domperidone', dose: '' }];
  const check = (name, n = 0) => K.checkPack(K.normalizePack(F.PACKS[name][n]), regimen, '2026-12-18');
  assert.equal(check('telvas_h').match, 'matched');
  assert.equal(check('telvas_h').expiryStatus.text, 'July 2028');
  assert.equal(check('omlek_rd').match, 'matched');
  // The same strip against a sheet that says Omlek RD: the same contents, one more word on the
  // pack. Not passed as a match, and not an alarm: a nurse looks.
  const shorter = K.checkPack(K.normalizePack(F.PACKS.omlek_rd[0]), [{ id: 'b', medicine: 'Omlek RD', dose: '' }], '2026-12-18');
  assert.deepEqual([shorter.match, shorter.sameContents], ['name_differs', true]);
  assert.equal(check('inderal_cut').match, 'matched', 'a cut strip whose name and number survive');
  assert.equal(check('inderal_cut').expiryStatus.status, 'unknown', 'its batch block was cut off');
  assert.equal(check('ginkoren_box').match, 'matched');
  assert.equal(check('flupistor_cut').match, 'matched');
  assert.equal(check('easywin_torn').match, 'matched', 'the sheet names the two medicines, the torn pack still shows them');
  assert.equal(check('metital_used').match, 'different', 'not on this list');
  assert.equal(check('metital_used').empty, false);
  assert.equal(check('redotil').unitsLeft, 1);
  assert.equal(check('plain_foil').match, 'unread', 'the plain side of a strip has no name to read');
  assert.match(check('plain_foil').note, /Turn it over/);
  assert.equal(check('expired').expiryStatus.status, 'expired');
  assert.equal(F.PACKS.three.length, 3, 'three strips in one photo are three packs');
  for (const name of Object.keys(F.PACKS)) for (const raw of F.PACKS[name]) assert.ok(K.checkPack(K.normalizePack(raw), regimen, '2026-12-18').score >= 0, `${name} can be checked`);
  assert.equal(scorePack(K.normalizePack(F.PACKS.aspirin_torn[0]), {}).band, 'hard', 'a pack with most of its name torn off is hard to read');
  assert.equal(scorePack(K.normalizePack(F.PACKS.telvas_h[0]), { agree: true, knownName: true }).band, 'clear');
});

test('the batch block of a pack is read from plain OCR text when no model answered', () => {
  const p = K.packFromText('TELVAS-H 40/12.5\nTelmisartan 40 mg and Hydrochlorothiazide 12.5 mg Tablets IP\nB.No. SPH261295\nMFG.AUG.2026\nEXP.JUL.2028\nM.R.P. Rs.99.00 FOR 10 TABS');
  assert.equal(p.batch, 'SPH261295');
  assert.deepEqual(p.mfg, { month: 8, year: 2026 });
  assert.deepEqual(p.expiry, { month: 7, year: 2028 });
  assert.equal(p.mrp, '99.00');
  assert.equal(p.readable, true);
  assert.deepEqual(p.composition.map((c) => c.name.toLowerCase()), ['telmisartan', 'hydrochlorothiazide']);
  assert.equal(K.packFromText('').readable, false);
  assert.equal(K.packFromText('Keep out of reach of children. Store in a cool dry place.').readable, false);
});

test('a result is outside its range only when the report marks it or one plain printed range says so', () => {
  assert.deepEqual(R.rangeOf('13.0 - 17.0'), { low: 13, high: 17 });
  assert.deepEqual(R.rangeOf('<200'), { high: 200 });
  assert.deepEqual(R.rangeOf('>= 40'), { low: 40 });
  assert.deepEqual(R.rangeOf('Up to 40'), { high: 40 });
  assert.equal(R.rangeOf('Deficient <20, Insufficient 20-30'), null, 'a table of bands in words is not worked out');
  assert.equal(R.rangeOf('Normal or high: >= 90'), null);
  assert.equal(R.rangeOf(''), null);
  const row = (value, range, more = {}) => R.normalizeResult({ test: 'HDL Cholesterol', value, unit: 'mg/dL', range, ...more });
  assert.equal(row('37', '40-60').outside, 'low');
  assert.equal(row('37', '40-60').markedBy, 'range');
  assert.equal(row('52', '40-60').outside, null);
  assert.equal(row('166 H', '0-150').outside, 'high');
  assert.equal(row('166 H', '0-150').markedBy, 'report');
  assert.equal(row('166 H', '0-150').value, '166', 'the mark is taken off the value');
  assert.equal(row('6.9 CH', '3.5-5.1').outside, 'critical_high');
  assert.equal(row('20.95', 'Deficient <20', { flag: 'low' }).outside, 'low', 'the report marked it, so it is marked');
  assert.equal(row('20.95', 'Deficient <20').outside, null, 'the app does not work out bands in words');
  assert.equal(row('<0.5', '0-1').outside, null, 'a value given as a limit is not compared');
  assert.equal(row('Negative', '').outside, null);
  const s = R.summaryOf([row('37', '40-60'), row('52', '40-60'), row('6.9 CH', '3.5-5.1')]);
  assert.deepEqual([s.total, s.outside, s.critical], [3, 2, 1]);
  assert.equal(R.summaryOf([]).band, 'hard');
});

test('result rows are found in plain text, and the words around them are left out', () => {
  const text = ['Lipid Profile', 'Test Description    Value    Unit    Reference Range', 'Cholesterol - HDL      37      mg/dL      40-60',
    'Triglycerides      166      mg/dL      0-150', 'Method: Enzymatic colorimetric', 'Optimal      <200      <150', 'Name      Arjun      Age      24',
    'Thyroid Profile', 'TSH      2.31      uIU/mL      0.35 - 4.94', 'Interpretation: values vary with age'].join('\n');
  const rows = R.rowsFromText(text);
  assert.deepEqual(rows.map((r) => [r.panel, r.test, r.value, r.unit, r.range]), [
    ['Lipid Profile', 'Cholesterol - HDL', '37', 'mg/dL', '40-60'], ['Lipid Profile', 'Triglycerides', '166', 'mg/dL', '0-150'], ['Thyroid Profile', 'TSH', '2.31', 'uIU/mL', '0.35 - 4.94']]);
  assert.deepEqual(R.rowsFromText(''), []);
});

test('the sample reports hold real result rows and no person, lab or number that could name anyone', () => {
  const text = JSON.stringify(F.REPORTS);
  for (const k of ['panel_october', 'checkup_november']) {
    const n = R.normalizeReport(F.REPORTS[k]);
    assert.ok(n.results.length > 50, `${k} has its rows`);
    assert.ok(R.summaryOf(n.results).outside > 5, `${k} has rows outside their range`);
    assert.equal(n.header.patientName, 'Arjun', 'the sample patient, a made-up person');
    assert.ok(F.SAMPLE_REPORT_FILES[k].file.startsWith('/img/docs/'));
  }
  assert.doesNotMatch(text, /\+?91[\s-]?\d{10}|\b\d{10}\b/, 'no phone number');
  assert.doesNotMatch(text, /@[a-z0-9-]+\.[a-z]{2,}/i, 'no email address');
  assert.doesNotMatch(text, /barcode|\bUHID\b|\bMRN\b|aadhaar/i, 'no record numbers');
});

test('the reading steps are written down in order, and each form asks for what it sees before what it means', () => {
  for (const kind of ['sheet', 'pack', 'report']) {
    const s = P.SYSTEM[kind];
    assert.match(s, /Look first/);
    assert.match(s, /Never invent a name, a number, a date or a time/);
    assert.match(s, /Do not give advice/);
    assert.doesNotMatch(s, /[\u2013\u2014]/, 'no long dashes');
  }
  const sheet = P.SYSTEM.sheet;
  assert.ok(sheet.indexOf('"transcript"') < sheet.indexOf('"header"') && sheet.indexOf('"header"') < sheet.indexOf('"items"'), 'copy, then the printed parts, then the handwriting');
  assert.ok(sheet.lastIndexOf('"raw_text"') < sheet.lastIndexOf('"drug_name"'), 'the line as written comes before the name read from it');
  assert.match(P.ask('sheet', { ocr: 'Tab. X', pages: 2 }), /the photo is the truth[\s\S]*There are 2 pages/);
  assert.doesNotMatch(P.ask('pack'), /OCR/);
});
