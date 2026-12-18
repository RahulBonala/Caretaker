'use strict';
// Two readers, one sheet. When Gemini and ChatGPT have both read a prescription, their lines are
// paired up and compared field by field. Where they agree the line can be trusted more; where
// they differ, the nurse is shown both readings and the field is marked to look at twice. No
// reading is thrown away: a line only one reader found is kept, and marked.
const { similar, tidy, lettersOnly, numbers } = require('./text');
const L = require('./lexicon');
const { sameNumbers, scheduleOf, kindOfLine } = require('./sheet');

// Near enough to be the same line of the sheet: used only to pair lines up.
const sameMedicine = (a, b) => (!!a && !!b && (similar(a, b) >= 0.8 || L.sameIngredients(a, b)));
// The two readers agree on a name only when its letters are the same (a strength inside one name
// and not the other is no difference), or the medicine lists say both hold the same ingredients.
// One letter or one suffix apart is not agreement: Telma and Telma H, Inderal and Inderal LA are
// different medicines, and that is exactly what a nurse must look at.
function sameName(a, b) {
  if (!a || !b) return false;
  const [n, m] = [numbers(a), numbers(b)];
  return (lettersOnly(a) === lettersOnly(b) && (!n.length || !m.length || n.join() === m.join())) || L.sameIngredients(a, b);
}
// The same times of day, however each reader wrote them (BD and 1-0-1 are one schedule).
const sameTimes = (a, b) => String(a.frequency_code) === String(b.frequency_code)
  || (kindOfLine(a) === 'timed' && kindOfLine(b) === 'timed' && scheduleOf(a).slots.join() === scheduleOf(b).slots.join());
// Pairs each line of the first reading with a line of the second: by its number on the sheet, by
// its name, and last by position when both readers found the same number of lines.
function pairUp(first, second) {
  const used = new Set();
  const pairs = first.map((x) => {
    let best = -1;
    let bestScore = 0;
    second.forEach((y, j) => {
      if (used.has(j)) return;
      const byNo = x.given.no && y.given.no && Number(x.given.no) === Number(y.given.no) ? 0.75 : 0;
      const s = Math.max(byNo, sameMedicine(x.item.drug_name, y.item.drug_name) ? 1 : similar(x.item.drug_name, y.item.drug_name));
      if (s > bestScore) { best = j; bestScore = s; }
    });
    if (best < 0 || bestScore < 0.5) return { x, y: null };
    used.add(best);
    return { x, y: second[best] };
  });
  // What is left over: lines the two readers read so differently that the names did not pair. When
  // each reader has as many left as the other and no pair carries two different sheet numbers,
  // they are the same lines read two ways, and are paired in order. Otherwise each stays alone:
  // two lines with different numbers are two medicines, and neither is dropped.
  const lonelyX = pairs.filter((p) => !p.y);
  const lonelyY = second.filter((_, j) => !used.has(j));
  const sameSpot = (x, y) => !x.given.no || !y.given.no || Number(x.given.no) === Number(y.given.no);
  if (lonelyX.length === lonelyY.length && lonelyX.every((p, n) => sameSpot(p.x, lonelyY[n]))) lonelyX.forEach((p, n) => { p.y = lonelyY[n]; });
  else for (const y of lonelyY) pairs.push({ x: null, y });
  return pairs;
}

const either = (a, b) => `${a || 'nothing'} or ${b || 'nothing'}`;
function mergeLine({ x, y }) {
  if (!x || !y) { const one = x || y; return { ...one, facts: { readers: 2, onlyOne: true } }; }
  const [a, b] = [x.item, y.item];
  const agree = { name: sameName(a.drug_name, b.drug_name), strength: sameNumbers(a.strength, b.strength), frequency: sameTimes(a, b), duration: a.duration_days === b.duration_days };
  // The line kept is the one whose name the medicine lists know, else the one its reader was surer of.
  const knows = (i) => (L.known(i.drug_name).kind ? 1 : 0);
  const keepX = knows(a) !== knows(b) ? knows(a) > knows(b) : a.confidence >= b.confidence;
  const [base, other] = keepX ? [x, y] : [y, x];
  const doubts = [];
  if (!agree.name) doubts.push(`Name read as ${either(a.drug_name, b.drug_name)}.`);
  if (!agree.strength) doubts.push(`Dose read as ${either(`${a.strength} ${a.unit}`.trim(), `${b.strength} ${b.unit}`.trim())}.`);
  if (!agree.frequency) doubts.push(`Times of day read as ${either(a.frequency_code, b.frequency_code)}.`);
  if (!agree.duration) doubts.push(`Days read as ${either(a.duration_days, b.duration_days)}.`);
  const unsure = [!agree.name && 'drug_name', !agree.strength && 'strength', !agree.frequency && 'frequency_code', !agree.duration && 'duration_days'].filter(Boolean);
  const all = agree.name && agree.strength && agree.frequency && agree.duration;
  return {
    item: { ...base.item, confidence: all ? Math.max(a.confidence, b.confidence) : base.item.confidence, needs_review: base.item.needs_review || !all },
    given: { ...base.given, unclear: [...new Set([...(base.given.unclear || []), ...(other.given.unclear || []), ...unsure])],
      note: tidy([base.given.note, ...doubts].filter(Boolean).join(' '), 240) || null, struck_out: !!(base.given.struck_out || other.given.struck_out) },
    facts: { readers: 2, agree, alternatives: agree.name ? [] : [other.item.drug_name].filter(Boolean) },
  };
}

// One letterhead from two: a field both read alike is kept; a field they read differently is kept
// from the first reader, listed in doubt with the other reading beside it, for the nurse to settle.
// A name may be spelt a little differently by each reader; a date is the same date or it is not.
const alike = (a, b, k) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase() || (k !== 'date' && similar(a, b) >= 0.75);
function mergeHeader(a, b) {
  const out = { ...a, doubt: [], other: {} };
  for (const k of ['hospital', 'doctor', 'patientName', 'date']) {
    if (!a[k] && b[k]) out[k] = b[k];
    else if (a[k] && b[k] && !alike(a[k], b[k], k) && !(k === 'hospital' && a.hospitalLatin && b.hospitalLatin && alike(a.hospitalLatin, b.hospitalLatin))) {
      out.doubt.push(k);
      out.other[k] = b[k];
    }
  }
  out.hospitalLatin = a.hospitalLatin || b.hospitalLatin;
  out.doctors = [...new Set([...(a.doctors || []), ...(b.doctors || [])])].slice(0, 6);
  out.validDays = a.validDays || b.validDays;
  return out;
}

// readings: [{ provider, kind, problems, header, lines: [{ item, given }], notes, transcript }], the first is the lead.
function mergeSheets(readings) {
  const [a, b] = readings;
  if (!b) return { ...a, lines: a.lines.map((l) => ({ ...l, facts: { readers: 1 } })), header: { ...a.header, doubt: [], other: {} } };
  const lines = pairUp(a.lines, b.lines).map(mergeLine);
  // Lines stay in sheet order: by their number where the sheet numbers them.
  const numbered = lines.every((l) => l.given.no);
  if (numbered) lines.sort((p, q) => Number(p.given.no) - Number(q.given.no));
  return { ...a, kind: a.kind && a.kind !== 'other' ? a.kind : b.kind || a.kind, problems: [...new Set([...a.problems, ...b.problems])],
    header: mergeHeader(a.header, b.header), lines, notes: { ...b.notes, ...a.notes }, transcript: a.transcript.length ? a.transcript : b.transcript };
}

module.exports = { mergeSheets, sameName };
