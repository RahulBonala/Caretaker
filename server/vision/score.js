'use strict';
// One scale for how far a reading can be trusted: 0 to 100, in three bands, always with the
// reasons in plain words. The score starts from how sure the reader was and moves only on things
// that can be checked: did two readers agree, was a field missing or crossed out, is the name one
// the medicine lists know, do the words appear in the OCR text. A low score never blocks anything
// by itself: it decides what a nurse is asked to look at twice.
const { clamp, table } = require('./text');

const BANDS = [{ min: 85, key: 'clear', label: 'Clear' }, { min: 60, key: 'check', label: 'Check' }, { min: 0, key: 'hard', label: 'Hard to read' }];
const bandOf = (score) => BANDS.find((b) => score >= b.min);
const CLEAR = BANDS[0].min;
const WORDS = table({ drug_name: 'medicine name', strength: 'dose', frequency_code: 'times of day', meal_timing: 'before or after food', duration_days: 'number of days' });
const out = (score, reasons) => { const s = clamp(Math.round(score), 0, 99); const b = bandOf(s); return { score: s, band: b.key, label: b.label, reasons }; };

// What is plainly not written on a line, in the words a nurse reads, and what each costs the score.
// facts: { swallowed, timed }.
function missingOf(item, facts = {}) {
  const dose = !!facts.swallowed && !item.strength;
  return [
    dose && { field: 'strength', cost: 10, why: 'No dose is written on this line' },
    !!facts.swallowed && !dose && !item.unit && { field: 'strength', cost: 8, why: 'The dose has no unit (mg or ml) beside it' },
    !!facts.timed && !item.duration_days && { field: 'duration_days', cost: 6, why: 'No number of days is written' },
    !!facts.timed && String(item.frequency_code || '').toUpperCase() === 'AS_DIRECTED' && { field: 'frequency_code', cost: 8, why: 'No time of day is written: choose the times' },
  ].filter(Boolean);
}

// One medicine line. facts: { unclear, agree, readers, onlyOne, knownName, inOcr, struck, swallowed, timed }.
function scoreLine(item, facts = {}) {
  let score = (Number(item.confidence) || 0) * 100;
  const reasons = [];
  const cap = (max, why) => { if (score > max) score = max; reasons.push(why); };
  const a = facts.agree;
  // One reader alone: nothing to compare its reading with, so a nurse looks at every line.
  if (facts.readers === 1) cap(CLEAR - 1, 'Read by one reader: there was no second reading to compare it with');
  if (facts.onlyOne) cap(55, 'Only one of the two readers found this line');
  else if (a) {
    if (a.name && a.strength && a.frequency && a.duration) { score += 5; reasons.push('Two readers read this line the same way'); }
    if (!a.name) cap(55, 'The two readers read the medicine name differently');
    if (!a.strength) cap(65, 'The two readers read the dose differently');
    if (!a.frequency) cap(65, 'The two readers read the times of day differently');
    if (!a.duration) cap(75, 'The two readers read the number of days differently');
  }
  if (!item.drug_name) cap(30, 'The medicine name could not be read');
  // A field that is missing is named as missing; a field that was read but not for sure as unsure.
  const missing = missingOf(item, facts);
  const unclear = (facts.unclear || []).filter((k) => WORDS[k] && !missing.some((m) => m.field === k));
  if (unclear.length) { score -= Math.min(24, unclear.length * 8); reasons.push(`Not sure of the ${unclear.map((k) => WORDS[k]).join(' and ')}`); }
  for (const m of missing) { score -= m.cost; reasons.push(m.why); }
  if (facts.struck) cap(75, 'Something on this line is crossed out or written over');
  // Small pieces of support move a score inside its band. Only two readers agreeing lifts a line
  // from "check" to "clear": a name being on a list does not prove it was read right.
  const support = (facts.knownName ? 3 : 0) + (facts.inOcr ? 3 : 0);
  const agreed = !!(a && a.name && a.strength && a.frequency && a.duration);
  score = score < CLEAR && !agreed ? Math.min(score + support, CLEAR - 1) : score + support;
  // A line with something missing is never called clear, however well the rest of it was read.
  if (missing.length) score = Math.min(score, CLEAR - 1);
  if (!facts.knownName && item.drug_name && score < CLEAR) reasons.push('The name is not in this app\'s medicine list');
  return out(score, reasons);
}

const PAGE_WORDS = table({ blurred: 'The photo is blurred', glare: 'Light is reflecting off the page', dark: 'The photo is dark', cut_off: 'Part of the page is outside the photo',
  upside_down: 'The page is upside down', covered: 'Something covers part of the page', far_away: 'The page is small in the photo' });
// The whole sheet: the average of its lines, less for each thing wrong with the photo itself.
function scoreSheet(lines, problems = []) {
  const known = problems.filter((p) => PAGE_WORDS[p]);
  const base = lines.length ? lines.reduce((n, l) => n + l.score, 0) / lines.length : 0;
  const count = (key) => lines.filter((l) => l.band === key).length;
  return { ...out(base - 10 * known.length, known.map((p) => PAGE_WORDS[p])), lines: lines.length, clear: count('clear'), check: count('check'), hard: count('hard') };
}

// One medicine pack. facts: { agree, knownName, inOcr }.
function scorePack(pack, facts = {}) {
  if (!pack.readable) return out(Math.min(40, (Number(pack.confidence) || 0) * 100), ['No printed name could be read']);
  let score = (Number(pack.confidence) || 0) * 100;
  const reasons = [];
  if (pack.partial) { score = Math.min(score, 70); reasons.push('Part of the name is torn, cut or hidden'); }
  if (facts.agree === true) { score += 5; reasons.push('Two readers read the same name'); }
  if (facts.agree === false) { score = Math.min(score, 55); reasons.push('The two readers read the name differently'); }
  if (facts.knownName) score += 3;
  if (facts.inOcr) score += 3;
  if (!pack.expiry) reasons.push('The expiry date could not be read');
  return out(score, reasons);
}

// A lab report: how many of its rows were read with a value.
function scoreReport(results) {
  if (!results.length) return out(0, ['No result rows could be read']);
  const base = results.reduce((n, r) => n + (Number(r.confidence) || 0.8), 0) / results.length * 100;
  const noRange = results.filter((r) => !r.range).length;
  return out(base, noRange ? [`${noRange} ${noRange === 1 ? 'row has' : 'rows have'} no printed range`] : []);
}

module.exports = { BANDS, CLEAR, bandOf, missingOf, scoreLine, scoreSheet, scorePack, scoreReport, PAGE_WORDS, FIELD_WORDS: WORDS };
