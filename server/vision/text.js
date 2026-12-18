'use strict';
// Small text tools the reader shares: tidy what a model or an OCR engine returned, compare two
// spellings, and pick numbers and dates out of printed words. Nothing here knows about medicines.

// Text and numbers only: an object or a list where a word was expected becomes nothing, not "[object Object]".
const tidy = (v, max = 160) => (typeof v === 'string' || typeof v === 'number' ? String(v).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
const letters = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const lettersOnly = (v) => String(v || '').toLowerCase().replace(/[^a-z]/g, '');
// Handwriting and OCR use many kinds of dash between dose marks: all become a plain hyphen.
const plainDashes = (v) => String(v || '').replace(/[\u2010-\u2015\u2212_~]+/g, '-');
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

function editDistance(a, b) {
  if (a === b) return 0;
  if (!a.length || !b.length) return a.length + b.length;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = row;
  }
  return prev[b.length];
}
// How alike two spellings are, from 0 to 1, by letters and digits only.
function similar(a, b) {
  const x = letters(a);
  const y = letters(b);
  if (!x || !y) return 0;
  return x === y ? 1 : 1 - editDistance(x, y) / Math.max(x.length, y.length);
}

// Every number in a text: "40/12.5 mg" gives [40, 12.5].
const numbers = (v) => (String(v || '').match(/\d+(?:\.\d+)?/g) || []).map(Number);

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const year4 = (y) => { const n = Number(y); return n < 100 ? 2000 + n : n; };
const okMonthYear = (month, year) => (month >= 1 && month <= 12 && year >= 2000 && year <= 2099 ? { month, year } : null);
// A month and year as printed on a pack: "JUL.2028", "07/2027", "Jun-2028", "2027-07", "05/28".
function monthYear(v) {
  const s = String(v || '').toLowerCase();
  let m = /(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s.\-/,]*((?:19|20)\d{2}|\d{2})(?!\d)/.exec(s);
  if (m) return okMonthYear(MONTHS.indexOf(m[1]) + 1, year4(m[2]));
  m = /(?<!\d)(0?[1-9]|1[0-2])\s*[/\-.]\s*((?:19|20)\d{2}|\d{2})(?!\d)/.exec(s);
  if (m) return okMonthYear(Number(m[1]), year4(m[2]));
  m = /(?<!\d)((?:19|20)\d{2})\s*[/\-.]\s*(0?[1-9]|1[0-2])(?!\d)/.exec(s);
  return m ? okMonthYear(Number(m[2]), Number(m[1])) : null;
}
const pad = (n) => String(n).padStart(2, '0');
// A date as written on an Indian sheet, day first: "13/Nov/2026", "18/11/2026", "01/8/25". ISO stays ISO.
function dayFirstDate(v) {
  const s = String(v || '').toLowerCase().trim();
  let m = /((?:19|20)\d{2})-(\d{1,2})-(\d{1,2})/.exec(s);
  let d;
  if (m) d = { y: Number(m[1]), mo: Number(m[2]), day: Number(m[3]) };
  if (!d) {
    m = /(\d{1,2})[\s/\-.]+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s/\-.,]+((?:19|20)\d{2}|\d{2})(?!\d)/.exec(s);
    if (m) d = { y: year4(m[3]), mo: MONTHS.indexOf(m[2]) + 1, day: Number(m[1]) };
  }
  if (!d) {
    m = /(?<!\d)(\d{1,2})\s*[/\-.]\s*(\d{1,2})\s*[/\-.]\s*((?:19|20)\d{2}|\d{2})(?!\d)/.exec(s);
    if (m) d = { y: year4(m[3]), mo: Number(m[2]), day: Number(m[1]) };
  }
  if (!d || d.mo < 1 || d.mo > 12 || d.day < 1 || d.day > 31 || d.y < 2000 || d.y > 2099) return null;
  const iso = `${d.y}-${pad(d.mo)}-${pad(d.day)}`;
  return new Date(`${iso}T00:00:00Z`).toISOString().slice(0, 10) === iso ? iso : null;
}
const daysBetween = (fromIso, toIso) => Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86400000);

// Two names for one person? Titles and single initials are ignored, spellings may differ a little
// ("Soudha Mani" and "Sowdamani"). Returns same, different, or unknown when a name is missing.
const TITLES = new Set(['mr', 'mrs', 'ms', 'miss', 'dr', 'smt', 'sri', 'shri', 'shree', 'kumari', 'kum', 'master', 'baby', 'md', 'late']);
const nameParts = (v) => String(v || '').toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !TITLES.has(w));
function sameName(a, b) {
  const x = nameParts(a);
  const y = nameParts(b);
  if (!x.length || !y.length) return 'unknown';
  if (similar(x.join(''), y.join('')) >= 0.7) return 'same';
  return x.some((w) => y.some((v) => similar(w, v) >= 0.8)) ? 'same' : 'different';
}

// The JSON a model wrote, even inside a code fence or with words around it. Never throws.
function parseJson(text) {
  const s = String(text || '').trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
  try { return JSON.parse(s); } catch { /* try the first whole object below */ }
  const from = s.indexOf('{');
  const to = s.lastIndexOf('}');
  if (from < 0 || to <= from) return null;
  try { return JSON.parse(s.slice(from, to + 1)); } catch { return null; }
}

// A lookup table keyed by words that come from outside (a reader's answer, a request): it has no
// inherited keys, so "constructor" or "__proto__" is simply not in it.
const table = (obj) => Object.freeze(Object.assign(Object.create(null), obj));

module.exports = { table, tidy, letters, lettersOnly, plainDashes, clamp, similar, numbers, monthYear, dayFirstDate, daysBetween, sameName, parseJson };
