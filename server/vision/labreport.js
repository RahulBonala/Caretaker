'use strict';
// A lab report or other document after a reader has looked at it: who and when, and every result
// row as printed (test, value, unit, range). A value is marked outside its range only when the
// report itself marks it, or when it is plainly outside the range printed beside it. The app never
// says what a result means: that is for the doctor at the next visit.
const { tidy, dayFirstDate, plainDashes, numbers, clamp } = require('./text');
const { cleanName } = require('./sheet');
const { scoreReport } = require('./score');

// The range printed beside a result, when it is one plain range: "13.0 - 17.0", "<200", ">= 40".
function rangeOf(text) {
  const t = plainDashes(text).toLowerCase().replace(/,/g, '').replace(/\b(?:up\s*to|upto|less than|more than|below|above)\b/g, (w) => (/up|less|below/.test(w) ? '<' : '>'));
  // Ranges in words ("Deficient <20", "Normal or high: >= 90") have several bands: they are not worked out here.
  if (/[a-z]{4,}|:/.test(t)) return null;
  const nums = numbers(t);
  if (!nums.length || nums.length > 2) return null;
  if (nums.length === 2) return /\d\s*(?:-|to)\s*\d/.test(t) && nums[0] <= nums[1] ? { low: nums[0], high: nums[1] } : null;
  if (t.includes('<')) return { high: nums[0] };
  return t.includes('>') ? { low: nums[0] } : null;
}
const PRINTED = [[/\bC\s*H\b|critical\s*high/i, 'critical_high'], [/\bC\s*L\b|critical\s*low/i, 'critical_low'], [/\bH\b|\bhigh\b/i, 'high'], [/\bL\b|\blow\b/i, 'low']];
const FLAGS = ['high', 'low', 'critical_high', 'critical_low'];
// One result row. outside: high, low, critical_high or critical_low, with where that came from.
function normalizeResult(raw = {}) {
  const valueText = tidy(raw.value, 40);
  const value = /^[<>]/.test(valueText) ? null : numbers(valueText.replace(/,/g, ''))[0];
  const range = tidy(raw.range, 80);
  const marked = (PRINTED.find(([re]) => re.test(valueText.replace(/[\d.,\s]/g, ' '))) || [])[1] || (FLAGS.includes(raw.flag) ? raw.flag : null);
  const r = rangeOf(range);
  const computed = value === undefined || value === null || !r ? null : r.low !== undefined && value < r.low ? 'low' : r.high !== undefined && value > r.high ? 'high' : null;
  const conf = Number(raw.confidence);
  return { panel: tidy(raw.panel, 60), test: tidy(raw.test, 80), value: valueText.replace(/\s*(?:C?[HL])\s*\*?$/i, '').trim() || valueText, unit: tidy(raw.unit, 24), range,
    outside: marked || computed, markedBy: marked ? 'report' : computed ? 'range' : null, confidence: Number.isFinite(conf) ? clamp(conf, 0, 1) : 0.9 };
}
function normalizeReport(raw = {}) {
  const h = raw.report || {};
  const results = (Array.isArray(raw.results) ? raw.results : []).slice(0, 300).map(normalizeResult).filter((r) => r.test && r.value);
  return {
    header: { lab: cleanName(h.lab), title: tidy(h.title, 80), patientName: cleanName(h.patient_name || h.patientName, 60), age: tidy(h.age, 12), sex: tidy(h.sex, 10),
      collected: dayFirstDate(h.collected), reported: dayFirstDate(h.reported), referredBy: cleanName(h.referred_by || h.referredBy, 60) },
    results,
  };
}

// Result rows from plain text: a PDF's own text or OCR output, one row per line with the columns
// set apart by spaces, tabs or table bars. A fallback for when no model answered.
const NOT_A_ROW = /^(?:name|age|sex|gender|contact|dob|patient|order|sample|report|referr|collection|barcode|method|note|page|interpretation|reference|test description|investigation|optimal|deficient|insufficient|sufficient)\b/i;
const PANEL = /\b(profile|panel|count|function|picture|test|cbc|lft|kft|lipid|thyroid|electrolyte|vitamin|sugar|glucose|h[a]?emoglobin|hba1c|ferritin|iron|esr|crp|urine|insulin|tsh|calcium|uric|creatinine|urea)\b/i;
const NOT_A_PANEL = /deficiency|significance|interpretation|method|clinical|criteria|note|reference/i;
function rowsFromText(text) {
  const rows = [];
  let panel = '';
  for (const line of String(text || '').split(/\r?\n/)) {
    const cells = line.split(/\s{2,}|\t|\|/).map((c) => c.trim()).filter(Boolean);
    if (cells.length === 1 && PANEL.test(cells[0]) && !NOT_A_PANEL.test(cells[0]) && cells[0].length <= 50 && !/\d{2}/.test(cells[0])) { panel = cells[0]; continue; }
    if (cells.length < 3 || NOT_A_ROW.test(cells[0]) || !/[a-z]{3}/i.test(cells[0]) || !/^[<>]?\s*-?\d[\d.,]*\s*(?:C?[HL]\*?)?$/i.test(cells[1])) continue;
    const [test, value, ...rest] = cells;
    const unit = rest.length > 1 ? rest[0] : '';
    const range = rest.length > 1 ? rest.slice(1).join(' ') : rest[0];
    // Rows of an explanation table ("Optimal  <200  <150") have a limit where the unit belongs, or words where the range belongs.
    if (/^[<>\u2264\u2265]/.test(unit) || (/[a-z]{3}/i.test(range) && !/\d/.test(range))) continue;
    rows.push({ panel, test, value, unit, range, confidence: 0.8 });
  }
  return rows;
}

// What the nurse and the doctor see first: how many rows, how many outside their printed range.
function summaryOf(results) {
  const out = results.filter((r) => r.outside);
  const scored = scoreReport(results);
  return { total: results.length, outside: out.length, critical: out.filter((r) => r.outside.startsWith('critical')).length, names: out.slice(0, 6).map((r) => r.test),
    score: scored.score, band: scored.band, bandLabel: scored.label, reasons: scored.reasons };
}

module.exports = { normalizeReport, normalizeResult, rangeOf, rowsFromText, summaryOf };
