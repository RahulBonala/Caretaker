'use strict';
// Prescription sheets: read a photo (one to four pages), show what was read, and save it as
// drafts for a nurse to check. Reading never starts a call: every route here ends in
// draft_unverified prescriptions, and the verify route in app.js is the only way out of that.
const { createHash } = require('crypto');
const store = require('../store');
const T = require('../time');
const M = require('../model');
const lang = require('../lang');
const vision = require('../adapters/vision');
const S = require('../scans');

const SCAN_SOURCES = ['patient_scan', 'nurse_scan', 'lens_scan'];
const { FROM_PATIENT } = S;
const MODES = ['live', 'fixture', 'parsed'];
// A patient may have this many sheets from their own phone waiting for the nurse. More would bury
// the board under one person's photos: the next one is refused in plain words until a nurse has looked.
const MAX_WAITING_FROM_PATIENT = 3;
// days is a number everywhere it is used. A draft whose sheet gave none carries daysNeeded, and
// this stand-in is never shown and never used: the verify route refuses until a nurse enters the days.
const DAYS_UNTIL_ENTERED = 1;

module.exports = function sheetRoutes(app, { act, bad, db }) {
  const VALID_SLOTS = T.SLOT_ORDER;
  // Reads the sheet before the store is changed, so a slow reader never holds the store.
  const scanStep = async (req, res, next) => {
    const b = req.body || {};
    const pages = S.pagesOf(b);
    const problem = S.pagesProblem(pages);
    if (problem) { res.status(400).json({ error: problem }); return; }
    // Nothing given is nothing to read: no sample is ever put in its place. (The first version of
    // the save route, with no "all", still takes one typed medicine: see the end of this file.)
    const empty = !pages.length && !String(b.text || '').trim() && !b.fixture && !(Array.isArray(b.items) && b.items.length);
    if (empty && (b.all === true || req.path.endsWith('/preview'))) { res.status(400).json({ error: 'There is nothing to read yet. Take a photo of the prescription, or type the medicines in.' }); return; }
    const d = db();
    const p = b.patientId ? M.patient(d, b.patientId) : null;
    const patientName = p ? p.name : String(b.patientName || '').trim().slice(0, 80);
    const today = T.dateOf(d.clock);
    try {
      if (Array.isArray(b.items) && b.items.length) {
        // The desk saves exactly what it showed: the lines it previewed come back and are checked
        // again here by the same rules, so a second reading can never differ from the first.
        const given = b.items.slice(0, vision.MAX_LINES).map((i) => (i && typeof i === 'object' && !Array.isArray(i) ? i : {}));
        const items = vision.applyComboRules(given.map((i) => vision.normalizeVisionItem(i, { strict: true })));
        const review = items.map((i, n) => vision.reviewOf(i, given[n], { final: true }));
        const header = vision.headerOf(b.header || {});
        const problems = Array.isArray(b.problems) ? b.problems.map(String) : [];
        req.scanResult = { mode: MODES.includes(b.mode) ? b.mode : 'parsed', provider: String(b.provider || 'previewed').slice(0, 60), readers: Number(b.readers) === 2 ? 2 : 1, kind: 'prescription',
          problems, header, items, review, steps: [], pages: pages.length, sheetNotes: b.sheetNotes && typeof b.sheetNotes === 'object' ? b.sheetNotes : null,
          warnings: vision.sheetChecks({ problems, header, items, reviews: review, patientName, today }), sheet: vision.scoreSheet(review, problems),
          high_risk_flag: items.some((i) => i.high_risk_flag), needs_review: true };
      } else if (pages.length && !b.text && FROM_PATIENT.includes(b.source) && (b.unread === true || (!b.fixture && !vision.canRead()))) {
        // A patient's own photo on a server with no reader is never given a sample reading: it is
        // unread, and goes to the nurse as a photo. So does a photo the patient was already told
        // could not be read (unread: true): it is sent as it is, not read a second time.
        req.scanResult = { mode: 'unread', provider: 'none', readers: 1, kind: 'prescription', problems: [], header: vision.headerOf({}), items: [], review: [], warnings: [],
          sheet: vision.scoreSheet([], []), sheetNotes: null, steps: [], pages: pages.length, high_risk_flag: false, needs_review: true };
      } else {
        const code = lang.codes().includes(b.lang) ? b.lang : p ? p.lang : 'en';
        // ?stream=1 on the preview: each step of the read is sent as it starts and as it ends, one
        // JSON line each, so the screen can show the read happening. The reading is the last line.
        const onStep = req.path.endsWith('/preview') && req.query.stream === '1' ? stream(res) : undefined;
        req.scanResult = await vision.scanPrescription({ images: pages, text: b.text, fixture: b.fixture, live: b.live, language: lang.get(code).speechCode || 'en-IN', patientName, today, onStep });
      }
      next();
    } catch (err) {
      if (!res.headersSent) { next(err); return; }
      res.write(`${JSON.stringify({ error: String((err && err.message) || 'The sheet could not be read') })}\n`);
      res.end();
    }
  };
  const stream = (res) => {
    res.status(200).set({ 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store, no-transform', 'x-accel-buffering': 'no' });
    res.flushHeaders();
    return (step) => { if (!res.writableEnded) res.write(`${JSON.stringify({ step })}\n`); };
  };
  // Each line with its meal slots, what to look at twice, its score and what it means in plain words.
  const withSchedule = (r) => (i, n) => ({ ...i, ...vision.scheduleOf(i), ...((r.review || [])[n] || vision.reviewOf(i)) });
  // What the person who sent a sheet is told: the drafts a nurse will check, the lines with no
  // calls, and the flag when one was raised.
  const savedView = (d, scan, more = {}) => {
    const flag = scan.flagId && d.flags.find((f) => f.id === scan.flagId && f.status === 'open');
    return { scanId: scan.id, status: 'draft_unverified', drafts: d.prescriptions.filter((r) => r.scanId === scan.id && r.status === 'draft_unverified'),
      asNeeded: scan.asNeeded || [], asDirected: scan.asDirected || [], items: scan.items || [], header: scan.header, warnings: scan.warnings || [], mode: scan.mode, provider: scan.provider,
      high_risk_flag: (scan.items || []).some((i) => i.high_risk_flag), needs_review: true, flag: flag ? { id: flag.id, severity: flag.severity, severityLabel: M.SEVERITY_LABELS[flag.severity] } : null, ...more };
  };

  // Read only: what the sheet says, for the person scanning to see. Nothing is saved.
  app.post('/api/prescriptions/scan/preview', scanStep, (req, res) => {
    const r = req.scanResult;
    const b = req.body || {};
    const p = b.patientId ? M.patient(db(), b.patientId) : null;
    const code = lang.codes().includes(b.lang) ? b.lang : p ? p.lang : 'en';
    // How the call will greet this patient if the hospital on the sheet is confirmed.
    const hello = lang.line(code, 'hello', { hospital: M.hospitalFor(null, r.header) });
    const out = { mode: r.mode, provider: r.provider, readers: r.readers || 1, steps: r.steps || [], kind: r.kind, problems: r.problems || [], pages: r.pages || 0, header: r.header, warnings: r.warnings || [],
      sheet: r.sheet || null, sheetNotes: r.sheetNotes || null, greeting: { text: hello.text, en: hello.en, lang: hello.lang },
      high_risk_flag: r.high_risk_flag, needs_review: r.needs_review, items: r.items.map(withSchedule(r)) };
    if (!res.headersSent) { res.json(out); return; }
    res.write(`${JSON.stringify({ result: out })}\n`);
    res.end();
  });

  app.get('/api/scans', (req, res) => res.json((db().scans || []).filter((x) => !req.query.patientId || x.patientId === req.query.patientId).map((x) => S.scanView(db(), x))));
  app.get('/api/scans/:id', async (req, res) => {
    const d = db();
    const scan = S.scanOf(d, req.params.id);
    if (!scan) return res.status(404).json({ error: 'Scan not found' });
    return res.json(S.scanView(d, scan, await S.imagesOf(scan)));
  });
  // The nurse corrects the hospital or the doctor read off the letterhead. The calls for every
  // medicine on that sheet then name that hospital. Each change is kept.
  app.patch('/api/scans/:id', act((req, d) => {
    const scan = S.scanOf(d, req.params.id);
    if (!scan) throw Object.assign(new Error('Scan not found'), { status: 404 });
    const b = req.body || {};
    const was = scan.header || vision.headerOf({});
    const typed = (k) => (b[k] === undefined ? was[k] : String(b[k]));
    const next = vision.headerOf({ ...was, hospital: typed('hospital'), hospital_latin: b.hospital === undefined ? was.hospitalLatin : String(b.hospital), doctor: typed('doctor'), doctors: was.doctors });
    for (const k of ['hospital', 'doctor']) {
      if (next[k] !== was[k]) (scan.audit = scan.audit || []).push({ at: d.clock, by: String(b.nurse || 'Nurse on duty'), field: k, from: was[k] || null, to: next[k] || null });
    }
    scan.header = { ...was, ...next, doubt: (was.doubt || []).filter((k) => b[k] === undefined) };
    for (const rx of d.prescriptions.filter((r) => r.scanId === scan.id)) Object.assign(rx, { hospital: next.hospital || null, hospitalLatin: next.hospitalLatin || null, doctor: next.doctor || null });
    const p = M.patient(d, scan.patientId);
    if (p && p.hospitalFrom === scan.id && next.hospital) Object.assign(p, { hospital: next.hospital, hospitalLatin: next.hospitalLatin || null });
    return S.scanView(d, scan);
  }));

  // A sheet with no draft to confirm (only medicines with no calls) is checked as a whole: the
  // nurse has compared its lines with the photo. Its lines are then shown to the patient, its
  // flag is closed and its photo is deleted.
  app.post('/api/scans/:id/check', act((req, d) => {
    const scan = S.scanOf(d, req.params.id);
    if (!scan) throw Object.assign(new Error('Scan not found'), { status: 404 });
    if (d.prescriptions.some((r) => r.scanId === scan.id && r.status === 'draft_unverified')) throw bad('Check each medicine from this sheet first');
    if (!(scan.items || []).length) throw bad('Nothing was read from this photo. Add the medicines at the desk, then close the flag.');
    const nurse = String((req.body || {}).nurse || 'Nurse on duty');
    if ((scan.warnings || []).some((w) => w.level === 'stop') && !scan.confirmed) {
      if ((req.body || {}).ackSheet !== true) throw bad(`${scan.warnings.find((w) => w.level === 'stop').text} Tick the box to say you checked this.`);
      scan.confirmed = { by: nurse, at: d.clock };
    }
    scan.checked = { by: nurse, at: d.clock };
    const flag = scan.flagId && d.flags.find((f) => f.id === scan.flagId && f.status === 'open');
    if (flag) {
      Object.assign(flag, { status: 'closed', closedAt: d.clock, closedBy: nurse, outcome: 'advised_per_protocol', outcomeReason: null, note: 'Checked the sheet against the photo' });
      (flag.audit = flag.audit || []).push({ at: d.clock, by: nurse, action: 'closed', outcome: 'advised_per_protocol', reason: null });
    }
    S.dropPhotos(d, req, scan);
    return S.scanView(d, scan);
  }));

  // Scan a prescription image or text. Always creates draft_unverified prescriptions.
  app.post('/api/prescriptions/scan', scanStep, act(async (req, d) => {
    const b = req.body || {};
    const p = b.patientId ? M.patient(d, b.patientId) : d.patients[0];
    if (!p) throw bad('Patient not found');
    const r = req.scanResult || { mode: 'fixture', provider: 'deterministic-fixture', items: [], high_risk_flag: false, needs_review: true };
    const source = SCAN_SOURCES.includes(b.source) ? b.source : 'vision_scan';
    const pages = S.pagesOf(b);
    // all: one draft for every medicine taken at set times. Medicines only for when needed, and
    // things used with no time of day, get no calls: they stay on the scan for the nurse to see.
    if (b.all === true) {
      const stops = (r.warnings || []).filter((w) => w.level === 'stop');
      // At the desk the nurse says a doubt is settled before saving. From a patient's phone the
      // doubt travels with the sheet, and the nurse settles it on the board.
      if (stops.length && source === 'nurse_scan' && b.confirmed !== true) throw bad(`${stops[0].text} Tick the box to say it is right, or remove the scan.`);
      const fromDesk = source === 'nurse_scan';
      // Something that is not a prescription is never saved as one: the person is told where it goes.
      if (r.kind !== 'prescription' && !r.items.length) throw bad(vision.WRONG_KIND[r.kind] || vision.WRONG_KIND.other);
      if (!r.items.length && (fromDesk || !pages.length)) throw bad('No medicine lines were read from this photo. Take it again in better light, or type the medicines in.');
      // The same photo sent again from the same place while the first is still waiting for the nurse
      // is the same sheet: a second tap, or a retry after the network dropped, never puts it on the
      // board twice.
      const hash = pages.length ? createHash('sha256').update(pages.join('|')).digest('hex').slice(0, 24) : null;
      const twin = hash && (d.scans || []).find((x) => x.patientId === p.id && x.source === source && x.hash === hash && S.waiting(d, x));
      if (twin) return savedView(d, twin, { duplicate: true });
      if (!fromDesk && (d.scans || []).filter((x) => x.patientId === p.id && FROM_PATIENT.includes(x.source) && S.waiting(d, x)).length >= MAX_WAITING_FROM_PATIENT) {
        throw bad(`Your nurse already has ${MAX_WAITING_FROM_PATIENT} sheets from you to check. Please wait for the nurse before sending another.`);
      }
      const by = String(b.by || (fromDesk ? 'Nurse on duty' : p.name));
      const items = r.items.map(withSchedule(r));
      const scan = {
        id: M.nextId(d, 'scan'), patientId: p.id, at: d.clock, by, source, hash, photoKey: pages.length ? S.keyFor(req) : null, photoKeys: pages.map((_, n) => S.keyFor(req, n)),
        mode: r.mode, provider: r.provider, readers: r.readers || 1, steps: r.steps || [], items, header: r.header || vision.headerOf({}), warnings: r.warnings || [], sheet: r.sheet || null,
        sheetNotes: r.sheetNotes || null, confirmed: stops.length && b.confirmed === true ? { by, at: d.clock } : null,
        // A named sample sheet from the demo: its reading is the sample's own, not a stand-in for a real photo.
        sampleSheet: r.mode === 'fixture' && vision.FIXTURES[String(b.fixture || '')] ? String(b.fixture) : null,
        asNeeded: items.filter((i) => i.schedule === 'as_needed'), asDirected: items.filter((i) => i.schedule === 'as_directed'),
      };
      await Promise.all(pages.map((image, n) => store.setPhoto(scan.photoKeys[n], image)));
      S.addScan(d, scan);
      // Things put on the skin or hair at times the sheet gives are drafts too. Their reminders are
      // optional: the nurse asks the patient, and one answer covers them all (see /api/verify-many).
      const drafts = items.filter((i) => i.drug_name && ['timed', 'applied'].includes(i.schedule)).map((item) => {
        const slots = item.slots.filter((x) => VALID_SLOTS.includes(x));
        const rx = {
          id: M.nextId(d, 'rx'), patientId: p.id, medicine: item.drug_name, dose: item.strength ? `${item.strength} ${item.unit || ''}`.trim() : '',
          // A line with no time of day keeps no slots, and one with no number of days is marked:
          // the nurse chooses both before it can start calls. Nothing is guessed for a patient.
          slots, days: item.duration_days || DAYS_UNTIL_ENTERED, daysNeeded: !item.duration_days, relation: item.relation,
          // How it is used decides the words of its reminder (see flow.js); optional marks a reminder
          // that happens only if the patient wants it.
          ...(item.use && item.use !== 'taken' ? { use: item.use } : {}), ...(item.form ? { form: item.form } : {}),
          ...(item.schedule === 'applied' ? { optional: true } : {}), ...(item.often ? { often: item.often } : {}),
          startDate: T.dateOf(d.clock), verified: false, status: 'draft_unverified', source, scanId: scan.id, scannedAt: d.clock,
          visionMode: r.mode, visionProvider: r.provider, visionItem: Object.fromEntries(vision.SCHEMA_KEYS.map((k) => [k, item[k]])), confidence: item.confidence,
          highRiskFlag: !!item.high_risk_flag, highRiskReason: item.high_risk_reason || null,
          needsReview: !!item.needs_review || !item.duration_days || !slots.length, createdAt: d.clock,
          // What the nurse must look at twice before this draft can start calls.
          unclear: item.unclear || [], unclearWords: item.unclear_words || [], readNote: item.note || null, meaning: item.meaning || null,
          score: item.score, band: item.band, reasons: item.reasons || [], alternatives: item.alternatives || [], instructions: item.instructions || null, lineNo: item.no || null,
          hospital: scan.header.hospital || null, hospitalLatin: scan.header.hospitalLatin || null, doctor: scan.header.doctor || null, sheetDate: scan.header.date || null,
        };
        d.prescriptions.push(rx);
        return rx;
      });
      // A sheet with nothing to confirm line by line would never reach the nurse's board. One saved
      // at the desk was read by the nurse who saved it. One a patient sent is flagged, with the photo.
      if (!drafts.length && fromDesk) scan.checked = { by, at: d.clock };
      else if (!drafts.length) {
        const none = items.length - items.filter((i) => i.drug_name).length;
        const reason = !items.length ? 'A prescription photo was sent from the patient\'s phone. The app could not read it: read it from the photo and add the medicines at the desk.'
          : `A prescription sent from the patient's phone has no medicine with set times (${items.length - none} with no calls${none ? `, ${none} not read` : ''}). Check it against the photo.`;
        scan.flagId = M.addFlag(d, { patientId: p.id, type: 'sheet', scanId: scan.id, reason }).id;
      }
      return savedView(d, scan);
    }
    // One medicine, as the first version of this route made it. Kept for callers that send no "all".
    const item0 = r.items[0] || vision.normalizeVisionItem({ drug_name: b.medicine || 'Amoxiclav', raw_text: b.text || `${b.medicine || 'Amoxiclav'} ${b.dose || '625 mg'}`, strength: '625', unit: 'mg', duration_days: Number(b.days) || 5 });
    const rawSlots = Array.isArray(b.slots) && b.slots.length ? b.slots : vision.slotsFromItem(item0);
    const slots = rawSlots.filter((s) => VALID_SLOTS.includes(s));
    const rx = {
      id: M.nextId(d, 'rx'), patientId: p.id,
      medicine: String(b.medicine || item0.drug_name || 'Amoxiclav').trim(),
      dose: String(b.dose || (item0.strength ? `${item0.strength} ${item0.unit || 'mg'}`.trim() : '625 mg')).trim(),
      slots: slots.length ? slots : ['breakfast', 'dinner'],
      days: Math.max(1, Math.min(365, Math.round(Number(b.days || item0.duration_days || 5)))),
      relation: b.relation === 'before' || item0.meal_timing === 'before' ? 'before' : 'after',
      startDate: T.dateOf(d.clock), verified: false, status: 'draft_unverified', source,
      scanImage: pages[0] ? pages[0].slice(0, 50000) : null, scannedAt: d.clock,
      visionMode: r.mode, visionProvider: r.provider, visionItems: r.items, confidence: item0.confidence,
      highRiskFlag: Boolean(r.high_risk_flag || item0.high_risk_flag),
      highRiskReason: item0.high_risk_reason || (r.items.find((x) => x.high_risk_reason) || {}).high_risk_reason || null,
      needsReview: Boolean(r.needs_review || item0.needs_review), createdAt: d.clock,
    };
    d.prescriptions.push(rx);
    return { ...rx, prescription: rx, items: r.items, mode: r.mode, provider: r.provider, high_risk_flag: rx.highRiskFlag, high_risk_reason: rx.highRiskReason, needs_review: rx.needsReview };
  }));
};
