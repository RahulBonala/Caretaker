'use strict';
// The reader: what the app does with a photo or a PDF. Three jobs share one way of working.
//   1. Sarvam reads the text (when its key is set). 2. Gemini and ChatGPT look at the photo with
//   the steps in protocol.js (see models.js for who is asked when). 3. The code checks the answer:
//   two readings are compared (consensus.js), names are checked against the medicine lists
//   (lexicon.js), and every line, pack or report gets a score with its reasons (score.js).
// With no key at all, the named samples in fixtures.js are used and the result says so. A real
// photo that a keyed reader could not read is returned as unread, never swapped for a sample.
const P = require('./protocol');
const M = require('./models');
const S = require('./sheet');
const K = require('./pack');
const R = require('./labreport');
const F = require('./fixtures');
const { mergeSheets } = require('./consensus');
const { tidy, lettersOnly, similar } = require('./text');
const { PAGE_WORDS } = require('./score');

const KINDS = ['prescription', 'medicine_pack', 'lab_report', 'other'];
const MAX_PAGES = 4;
// The steps of one read. With input.onStep, each step is also told as it starts and as it ends, so
// a screen can show the read happening (see the stream in routes/sheets.js).
function stepsOf(input) {
  const steps = [];
  if (typeof input.onStep !== 'function') return steps;
  steps.tell = (event) => { try { input.onStep(event); } catch { /* a watcher that has gone away never stops a read */ } };
  steps.push = (...xs) => { for (const x of xs) steps.tell({ ...x, state: 'done' }); return Array.prototype.push.apply(steps, xs); };
  return steps;
}
const kindOf = (j, usual) => (KINDS.includes(j.kind) ? j.kind : usual);
const problemsOf = (j) => [...new Set((Array.isArray((j.quality || {}).problems) ? j.quality.problems : []).map((p) => String(p).toLowerCase()).filter((p) => PAGE_WORDS[p]))];
const filesOf = (input) => [...(Array.isArray(input.images) ? input.images : []), input.image, input.file].map(M.fileParts).filter(Boolean).slice(0, MAX_PAGES);
const goLive = (input, files) => files.length > 0 && input.live !== false && M.liveOn();
const providerOf = (ocr, readers) => [ocr ? 'sarvam-ocr' : '', ...readers].filter(Boolean).join('+');
const inText = (ocr, name) => { const key = lettersOnly(name); return key.length >= 4 && lettersOnly(ocr).includes(key); };
const sheetNotesOf = (n = {}) => ({ complaints: tidy(n.complaints, 200) || null, diagnosis: tidy(n.diagnosis, 200) || null, vitals: tidy(n.vitals, 120) || null,
  tests_advised: (Array.isArray(n.tests_advised) ? n.tests_advised : []).map((x) => tidy(x, 80)).filter(Boolean).slice(0, 8), follow_up: tidy(n.follow_up, 160) || null });

// ---- a prescription sheet ---------------------------------------------------------------------
const toReading = (provider, j) => ({
  provider, kind: kindOf(j, 'prescription'), problems: problemsOf(j), header: S.headerOf(j.header || {}), notes: sheetNotesOf(j.notes),
  transcript: (Array.isArray(j.transcript) ? j.transcript : []).slice(0, 80).map((x) => tidy(x, 200)).filter(Boolean),
  lines: (Array.isArray(j.items) ? j.items : []).slice(0, S.MAX_LINES).map((raw) => ({ item: S.normalizeVisionItem(raw || {}, { strict: true }), given: raw || {} })).filter((l) => l.item.drug_name || tidy(l.given.raw_text)),
});
const sheetResult = (mode, provider, reading, steps, pages) => ({ mode, provider, readers: reading.lines.some((l) => (l.facts || {}).readers === 2) ? 2 : 1, kind: reading.kind,
  problems: reading.problems, header: reading.header, items: reading.lines.map((l) => l.item), given: reading.lines.map((l) => l.given), facts: reading.lines.map((l) => l.facts || {}),
  sheetNotes: reading.notes, transcript: reading.transcript, steps, pages });
const emptyReading = { kind: 'prescription', problems: [], header: S.headerOf({}), notes: sheetNotesOf({}), transcript: [], lines: [] };

async function readSheet(input = {}) {
  const steps = stepsOf(input);
  const cleanText = String(input.text || '').trim();
  if (cleanText) {
    const items = S.parseTextToItems(cleanText);
    if (items.length) return sheetResult('parsed', 'rules', { ...emptyReading, lines: items.map((item) => ({ item, given: {} })) }, [{ stage: 'rules', ok: true, ms: 0 }], 0);
  }
  const files = filesOf(input);
  if (goLive(input, files) && M.anyReader()) {
    const until = Date.now() + M.budget('VISION_TOTAL_MS', 30000);
    const ocr = await M.readText(files, { language: input.language, steps });
    const got = await M.readWithModels('sheet', { system: P.SYSTEM.sheet, text: P.ask('sheet', { ocr, pages: files.length }), files }, { until, steps });
    const readings = got.map((g) => toReading(g.provider, g.json)).filter((r) => r.lines.length || r.kind !== 'prescription');
    if (readings.length) {
      const merged = mergeSheets(readings);
      merged.lines = merged.lines.map((l) => ({ ...l, facts: { ...l.facts, inOcr: !!ocr && inText(ocr, l.item.drug_name) } }));
      return sheetResult('live', providerOf(ocr, readings.map((r) => r.provider)), merged, steps, files.length);
    }
    // No model answered: the OCR text alone is read by the same rules as typed text.
    const fromText = ocr ? S.parseTextToItems(ocr) : [];
    if (fromText.length) return sheetResult('live', 'sarvam-ocr+rules', { ...emptyReading, lines: fromText.map((item) => ({ item: { ...item, needs_review: true }, given: {} })) }, steps, files.length);
    if (!input.fixture) return sheetResult('unread', 'none', emptyReading, steps, files.length);
  }
  const name = String(input.fixture || '').toLowerCase().replace('-', '_');
  const sample = F.SHEETS[name] || (/warfarin|insulin|high.?risk/i.test(cleanText) ? F.SHEETS.high_risk : F.SHEETS.default);
  // A sample is taken as written, the same as a reader's answer: nothing missing is filled in.
  const lines = sample.items.map((raw, n) => ({ item: S.normalizeVisionItem(raw, { strict: true }), given: (sample.notes || [])[n] || {}, facts: {} }));
  return sheetResult('fixture', 'deterministic-fixture', { ...emptyReading, header: S.headerOf(sample.header || {}), notes: sheetNotesOf(sample.sheetNotes), lines }, steps, files.length);
}

// A sheet read and checked: each line with what to look at twice and its score, the whole-sheet
// warnings, and the sheet's own score. patientName and today let the name and the date be checked.
async function scanPrescription(input = {}) {
  const r = await readSheet(input);
  const combo = S.applyComboRules(r.items);
  const review = combo.map((i, n) => S.reviewOf(i, r.given[n] || {}, r.facts[n] || {}));
  // From a photo, the score is how sure the whole reading is: it replaces the reader's own figure.
  const items = r.mode === 'parsed' ? combo : combo.map((i, n) => ({ ...i, confidence: review[n].score / 100 }));
  const warnings = S.sheetChecks({ kind: r.kind, problems: r.problems, header: r.header, items, reviews: review, patientName: input.patientName, today: input.today });
  const { given, facts, ...out } = r;
  return { ...out, items, review, warnings, sheet: S.scoreSheet(review, r.problems), high_risk_flag: items.some((i) => i.high_risk_flag), needs_review: items.some((i) => i.needs_review) };
}

// ---- a medicine pack --------------------------------------------------------------------------
const unsurePack = (j) => !Array.isArray(j.packs) || !j.packs.length || j.packs.some((p) => !p || !p.readable || p.partial || !(Number(p.confidence) >= 0.75));
// The batch block is plain print: where OCR read a date the model did not, it is filled in; where
// the two read different expiry dates, the date is left out and the pack says so.
function withOcr(pack, ocr) {
  if (!ocr) return { pack, facts: {} };
  const t = K.packFromText(ocr);
  const out = { ...pack };
  if (!out.expiry && t.expiry) out.expiry = t.expiry;
  else if (out.expiry && t.expiry && (out.expiry.month !== t.expiry.month || out.expiry.year !== t.expiry.year)) {
    out.note = tidy(`${out.note} The expiry date was read two ways: ${K.monthText(out.expiry)} and ${K.monthText(t.expiry)}.`, 200);
    out.expiryDoubt = true;
  }
  if (!out.mfg && t.mfg) out.mfg = t.mfg;
  if (!out.batch && t.batch) out.batch = t.batch;
  return { pack: out, facts: { inOcr: inText(ocr, out.brand || (out.composition[0] || {}).name) } };
}
// Do two readings of one pack say the same thing? true: the same words. false: different words.
// undefined: one could not read it, or one read a part of what the other read (neither proof nor a clash).
function sameWords(a, b) {
  if (!a.readable || !b.readable) return undefined;
  if (similar(K.printedLine(a), K.printedLine(b)) >= 0.7 || similar(a.brand, b.brand) >= 0.8) return true;
  const [x, y] = [lettersOnly(K.printedLine(a)), lettersOnly(K.printedLine(b))];
  return x.length >= 4 && y.length >= 4 && (x.includes(y) || y.includes(x)) ? undefined : false;
}
async function readPack(input = {}) {
  const steps = stepsOf(input);
  const files = filesOf(input).slice(0, 1);
  if (goLive(input, files) && M.anyReader()) {
    const until = Date.now() + M.budget('VISION_TOTAL_MS', 30000);
    const [ocr, got] = await Promise.all([
      M.readText(files, { language: input.language, steps, max: 3000 }),
      M.readWithModels('pack', { system: P.SYSTEM.pack, text: P.ask('pack'), files }, { until, steps, unsure: unsurePack }),
    ]);
    if (got.length) {
      const [first, second] = got.map((g) => (Array.isArray(g.json.packs) ? g.json.packs : []).slice(0, 6).map((p) => K.normalizePack(p || {})));
      // The second reading is compared pack by pack only when both readers counted the same packs.
      const paired = second && second.length === first.length;
      const packs = (first.length || !second ? first : second).map((p, n) => {
        const other = paired ? second[n] : null;
        // Where the first reader saw only part of a name and the second read all of it, the fuller reading leads.
        const lead = other && other.readable && (!p.readable || (p.partial && !other.partial)) ? other : p;
        const w = withOcr(lead, ocr);
        return { ...w.pack, facts: { ...w.facts, agree: other ? sameWords(p, other) : undefined } };
      });
      return { mode: 'live', provider: providerOf(ocr, got.map((g) => g.provider)), kind: kindOf(got[0].json, 'medicine_pack'), problems: problemsOf(got[0].json), packs, steps };
    }
    if (ocr) { const p = K.packFromText(ocr); if (p.readable) return { mode: 'live', provider: 'sarvam-ocr+rules', kind: 'medicine_pack', problems: [], packs: [{ ...p, facts: {} }], steps }; }
    if (!input.fixture) return { mode: 'unread', provider: 'none', kind: 'medicine_pack', problems: [], packs: [], steps };
  }
  const sample = F.PACKS[String(input.fixture || '').toLowerCase().replace('-', '_')];
  if (!sample) return { mode: 'unread', provider: 'none', kind: 'medicine_pack', problems: [], packs: [], steps };
  return { mode: 'fixture', provider: 'deterministic-fixture', kind: 'medicine_pack', problems: [], packs: sample.map((p) => ({ ...K.normalizePack(p), facts: {} })), steps };
}

// ---- a lab report or other document -----------------------------------------------------------
const reportResult = (mode, provider, raw, steps, more = {}) => { const n = R.normalizeReport(raw); return { mode, provider, kind: 'lab_report', problems: [], ...n, summary: R.summaryOf(n.results), steps, ...more }; };
async function readReport(input = {}) {
  const steps = stepsOf(input);
  const files = filesOf(input);
  if (goLive(input, files) && M.anyReader()) {
    const until = Date.now() + M.budget('VISION_REPORT_MS', 55000);
    const got = await M.readWithModels('report', { system: P.SYSTEM.report, text: P.ask('report', { pages: files.length }), files }, { until, steps });
    if (got.length) return reportResult('live', got[0].provider, got[0].json, steps, { kind: kindOf(got[0].json, 'lab_report'), problems: problemsOf(got[0].json) });
    // No model answered: the text Sarvam read is searched for result rows.
    const ocr = await M.readText(files, { language: input.language, steps, ms: Math.min(20000, until - Date.now()), max: 20000 });
    const rows = R.rowsFromText(ocr);
    if (rows.length) return reportResult('live', 'sarvam-ocr+rules', { results: rows }, steps);
    if (!input.fixture) return reportResult('unread', 'none', {}, steps);
  }
  const sample = F.REPORTS[String(input.fixture || '')];
  return sample && sample.results ? reportResult('fixture', 'deterministic-fixture', sample, steps) : reportResult('unread', 'none', {}, steps);
}

module.exports = { readSheet, scanPrescription, readPack, readReport, MAX_PAGES };
