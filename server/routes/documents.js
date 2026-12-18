'use strict';
// Documents: lab reports and other papers kept with a patient, so the next doctor sees the
// prescriptions and the test results together. The file is kept as it was given. The app reads
// the result rows off it and marks the ones the report itself marks, or that are plainly outside
// the range printed beside them. It never says what a result means: that is the doctor's to say.
const { createHash, randomUUID } = require('crypto');
const store = require('../store');
const T = require('../time');
const M = require('../model');
const H = require('../health');
const vision = require('../adapters/vision');
const S = require('../scans');
const { report } = require('../report');
const { liveRx } = require('../lensflow');
const { tidy, sameName, table } = require('../vision/text');
const { normalizeReport } = require('../vision/labreport');

const MAX_FILE_CHARS = 4000000; // about 3 MB once decoded: a hosted function takes 4.5 MB in one request
const MAX_PER_PATIENT = 20;
const SOURCES = ['desk', 'lens', 'phone'];
const FROM_PATIENT = ['lens', 'phone'];
const KIND_WORDS = table({ lab_report: 'Lab report', prescription: 'Prescription', medicine_pack: 'Medicine pack', other: 'Document' });

function fileProblem(file) {
  if (!file) return 'Choose a photo or a PDF of the report.';
  if (file.length > MAX_FILE_CHARS) return 'The file is too large. Use a file under 3 MB, or take a photo of each page.';
  return vision.fileParts(file) ? null : 'That is not a file this app can keep. Use a PDF, JPEG or PNG.';
}
const hashOf = (file) => createHash('sha256').update(file).digest('hex').slice(0, 24);
const docOf = (d, id) => (d.documents || []).find((x) => x.id === id);
const notFound = () => Object.assign(new Error('Document not found'), { status: 404 });

// What a reading adds to a document. The state is loaded whole on every request, so it keeps only
// what the screens show first: who and when, the counts, and the rows outside their range. Every
// row is kept beside the file (rowsKey) and fetched when the document is opened.
const MAX_OUTSIDE = 40;
function readingOf(r, at) {
  const unread = r.mode === 'unread' || (!r.results.length && r.kind === 'lab_report');
  return { at, mode: unread ? 'unread' : r.mode, provider: r.provider, kind: r.kind, problems: r.problems || [], header: r.header, summary: r.summary,
    outside: r.results.filter((x) => x.outside).slice(0, MAX_OUTSIDE), steps: r.steps || [] };
}
const sampleName = (doc) => String(doc.hash || '').replace('sample:', '');
async function rowsOf(doc) {
  if (!doc.read) return [];
  if (doc.sampleFile) return normalizeReport(vision.REPORTS[sampleName(doc)] || {}).results;
  try { return JSON.parse((doc.rowsKey && (await store.getDoc(doc.rowsKey))) || '[]'); } catch { return []; }
}
const titleOf = (doc) => doc.title || (doc.read && doc.read.header && (doc.read.header.title || doc.read.header.lab)) || doc.name || KIND_WORDS[doc.kind] || 'Document';
// rows: every result row (fetched by the caller), or false to leave them out.
function docView(d, doc, rows = false) {
  return { id: doc.id, patientId: doc.patientId, patientName: (M.patient(d, doc.patientId) || {}).name || '', at: doc.at, by: doc.by, source: doc.source, name: doc.name, mime: doc.mime,
    kind: doc.kind, kindLabel: KIND_WORDS[doc.kind] || 'Document', title: titleOf(doc), note: doc.note || null, sample: !!doc.sampleFile, hasFile: !!(doc.blobKey || doc.sampleFile),
    nameDoubt: doc.nameDoubt || null, flagId: doc.flagId || null, read: doc.read ? { ...doc.read, ...(rows === false ? {} : { results: rows }) } : null };
}
// What the care team is told when a document arrives. A document a patient sent always reaches
// the board; one added at the desk does only when the report marks something.
function flagFor(d, doc) {
  const s = doc.read && doc.read.mode !== 'unread' ? doc.read.summary : null;
  const fromPatient = FROM_PATIENT.includes(doc.source);
  if (!fromPatient && !(s && s.outside)) return null;
  const where = fromPatient ? ' from the patient\'s phone' : '';
  const doubt = doc.nameDoubt ? ` The name on it reads ${doc.nameDoubt}: check it is this patient's.` : '';
  if (!s) return M.addFlag(d, { patientId: doc.patientId, type: 'report', severity: 'low', documentId: doc.id, reason: `A document was added${where}. The app could not read it: open it to see it.${doubt}` });
  const names = s.names.length ? ` (${s.names.join(', ')}${s.outside > s.names.length ? ' and more' : ''})` : '';
  const marked = s.critical ? ` The report marks ${s.critical} as critical.` : '';
  const rows = `${s.total} ${s.total === 1 ? 'result' : 'results'} read`;
  const text = s.outside ? `${rows}, ${s.outside} outside the printed range${names}.${marked} For the doctor to read.` : `${rows}, none marked outside the printed range.`;
  return M.addFlag(d, { patientId: doc.patientId, type: 'report', severity: s.critical ? 'high' : s.outside ? 'medium' : 'low', documentId: doc.id, reason: `${KIND_WORDS[doc.kind] || 'Document'} added${where}: ${text}${doubt}` });
}
async function applyReading(d, doc, r, rowsKey) {
  doc.read = readingOf(r, d.clock);
  doc.kind = KIND_WORDS[r.kind] ? r.kind : 'other';
  if (!doc.sampleFile && r.results.length) { doc.rowsKey = rowsKey; await store.setDoc(rowsKey, JSON.stringify(r.results)); }
  const p = M.patient(d, doc.patientId);
  const printed = doc.read.header && doc.read.header.patientName;
  doc.nameDoubt = printed && p && sameName(printed, p.name) === 'different' ? printed : null;
}

module.exports = function documentRoutes(app, { act, bad, db }) {
  // The file is read before the store is changed, so a long report never holds the store.
  const readStep = async (req, res, next) => {
    const b = req.body || {};
    const problem = fileProblem(b.file ? String(b.file) : '');
    if (problem && !(b.fixture && !b.file)) { res.status(400).json({ error: problem }); return; }
    try {
      if (b.read !== false) req.docRead = await vision.readReport({ file: b.file, fixture: b.fixture, live: b.live });
      next();
    } catch (err) { next(err); }
  };
  app.post('/api/documents', readStep, act(async (req, d) => {
    const b = req.body || {};
    const p = M.patient(d, b.patientId);
    if (!p) throw bad('Patient not found');
    const list = (d.documents = d.documents || []);
    const file = b.file ? String(b.file) : null;
    const hash = file ? hashOf(file) : `sample:${b.fixture}`;
    const twin = list.find((x) => x.patientId === p.id && x.hash === hash);
    if (twin) return { ...docView(d, twin), duplicate: true };
    if (list.filter((x) => x.patientId === p.id).length >= MAX_PER_PATIENT) throw bad(`This patient already has ${MAX_PER_PATIENT} documents. Remove one before adding another.`);
    const source = SOURCES.includes(b.source) ? b.source : 'desk';
    // Made once per request, so a change that runs twice writes to the same two places.
    const keys = (req.docKeys = req.docKeys || [randomUUID(), randomUUID()]);
    const sample = !file && vision.SAMPLE_REPORT_FILES[b.fixture];
    if (!file && !sample) throw bad('Choose a photo or a PDF of the report.');
    const doc = { id: M.nextId(d, 'doc'), patientId: p.id, at: d.clock, by: tidy(b.by, 60) || (source === 'desk' ? 'Nurse on duty' : p.name), source, name: tidy(b.name, 80) || (sample ? sample.name : 'Document'),
      mime: file ? vision.fileParts(file).mime : 'application/pdf', hash, blobKey: file ? keys[0] : null, rowsKey: null, sampleFile: sample ? sample.file : null, kind: 'other', title: null,
      note: tidy(b.note, 200) || null, read: null };
    if (file) await store.setDoc(doc.blobKey, file);
    if (req.docRead) await applyReading(d, doc, req.docRead, keys[1]);
    list.push(doc);
    const flag = flagFor(d, doc);
    if (flag) doc.flagId = flag.id;
    return { ...docView(d, doc), flag: flag ? { id: flag.id, severity: flag.severity, severityLabel: M.SEVERITY_LABELS[flag.severity] } : null };
  }));

  app.get('/api/documents', (req, res) => {
    const d = db();
    res.json((d.documents || []).filter((x) => !req.query.patientId || x.patientId === req.query.patientId).reverse().map((x) => docView(d, x)));
  });
  app.get('/api/documents/:id', async (req, res) => {
    const doc = docOf(db(), req.params.id);
    return doc ? res.json(docView(db(), doc, await rowsOf(doc))) : res.status(404).json({ error: 'Document not found' });
  });
  // The file itself, as it was given. A sample document is a file that ships with the app.
  app.get('/api/documents/:id/file', async (req, res) => {
    const doc = docOf(db(), req.params.id);
    if (!doc) return res.status(404).json({ error: 'Document not found' });
    if (doc.sampleFile) return res.redirect(302, doc.sampleFile);
    const part = vision.fileParts(doc.blobKey ? await store.getDoc(doc.blobKey) : '');
    if (!part) return res.status(410).json({ error: 'This file is no longer kept. The results that were read from it are still here.' });
    res.setHeader('content-type', part.mime);
    res.setHeader('content-disposition', `inline; filename="${String(doc.name || 'document').replace(/[^\w. -]/g, '_')}"`);
    res.setHeader('cache-control', 'private, no-store');
    return res.end(Buffer.from(part.b64, 'base64'));
  });
  // Read a kept document again: after a reader key was set, or when the first try found nothing.
  app.post('/api/documents/:id/read', async (req, res, next) => {
    const doc = docOf(db(), req.params.id);
    if (!doc) { res.status(404).json({ error: 'Document not found' }); return; }
    try {
      const file = doc.blobKey ? await store.getDoc(doc.blobKey) : null;
      if (!file && !doc.sampleFile) { res.status(410).json({ error: 'This file is no longer kept, so it cannot be read again.' }); return; }
      req.docRead = await vision.readReport({ file, fixture: doc.sampleFile ? sampleName(doc) : (req.body || {}).fixture, live: (req.body || {}).live });
      next();
    } catch (err) { next(err); }
  }, act(async (req, d) => {
    const doc = docOf(d, req.params.id);
    if (!doc) throw notFound();
    const had = doc.read && doc.read.mode !== 'unread';
    // A second try that finds nothing never wipes a reading that found something.
    if (req.docRead.mode === 'unread' && had) return { ...docView(d, doc), kept: true };
    await applyReading(d, doc, req.docRead, doc.rowsKey || (req.rowsKey = req.rowsKey || randomUUID()));
    const open = doc.flagId && d.flags.find((f) => f.id === doc.flagId && f.status === 'open');
    if (!open) { const flag = flagFor(d, doc); if (flag) doc.flagId = flag.id; }
    return docView(d, doc);
  }));
  app.patch('/api/documents/:id', act((req, d) => {
    const doc = docOf(d, req.params.id);
    if (!doc) throw notFound();
    const b = req.body || {};
    if (b.title !== undefined) doc.title = tidy(b.title, 80) || null;
    if (b.note !== undefined) doc.note = tidy(b.note, 200) || null;
    return docView(d, doc);
  }));
  // Removing a document removes the file and the results read from it. A flag still open about it
  // is closed with a note saying so, so the board never points at something that is gone.
  app.delete('/api/documents/:id', act((req, d) => {
    const doc = docOf(d, req.params.id);
    if (!doc) throw notFound();
    const by = tidy((req.body || {}).by || req.query.by, 60) || 'Nurse on duty';
    req.dropDocs.push(...[doc.blobKey, doc.rowsKey].filter(Boolean));
    d.documents = d.documents.filter((x) => x.id !== doc.id);
    const flag = doc.flagId && d.flags.find((f) => f.id === doc.flagId && f.status === 'open');
    if (flag) {
      Object.assign(flag, { status: 'closed', closedAt: d.clock, closedBy: by, outcome: 'no_action_needed', outcomeReason: 'The document was removed', note: 'The document was removed' });
      (flag.audit = flag.audit || []).push({ at: d.clock, by, action: 'closed', outcome: 'no_action_needed', reason: 'The document was removed' });
    }
    return { removed: doc.id };
  }));

  // ---- the visit pack: what a patient takes to the next doctor, on one page -------------------
  // The medicines a nurse has checked (with the hospital and doctor each came from), the sheets
  // they were read from, what was taken this week, what the patient reported, and the documents.
  app.get('/api/visit/:patientId', (req, res) => {
    const d = db();
    const p = M.patient(d, req.params.patientId);
    if (!p) return res.status(404).json({ error: 'Patient not found' });
    const r = report(d, p.id);
    const sheets = (d.scans || []).filter((x) => x.patientId === p.id && (x.items || []).length).reverse().map((x) => {
      const h = x.header || {};
      const n = x.sheetNotes || {};
      return { id: x.id, at: x.at, date: h.date || null, hospital: h.hospital || null, doctor: h.doctor || null, lines: x.items.length,
        diagnosis: n.diagnosis || null, complaints: n.complaints || null, testsAdvised: n.tests_advised || [], followUp: n.follow_up || null,
        checked: !d.prescriptions.some((rx) => rx.scanId === x.id && rx.status === 'draft_unverified') };
    });
    const health = H.summary(d, p.id, { lang: 'en' });
    return res.json({
      at: d.clock, date: T.dateOf(d.clock),
      patient: { id: p.id, name: p.name, age: p.age || null, lang: p.lang, hospital: p.hospital || null },
      medicines: d.prescriptions.filter(liveRx(p)).map((rx) => {
        const c = r.courses.find((x) => x.prescriptionId === rx.id) || {};
        return { id: rx.id, medicine: rx.medicine, dose: rx.dose || '', slots: rx.slots, relation: rx.relation || 'after', day: c.day, days: rx.days, taken: c.taken, missed: c.missed, adherencePct: c.adherencePct,
          hospital: rx.hospital || null, doctor: rx.doctor || null, source: rx.source || 'manual', verifiedBy: rx.verifiedBy || null, verifiedAt: rx.verifiedAt || null, highRisk: !!rx.highRiskFlag };
      }),
      noCalls: S.noCallLines(d, p),
      waiting: d.prescriptions.filter((rx) => rx.patientId === p.id && rx.status === 'draft_unverified').map((rx) => ({ id: rx.id, medicine: rx.medicine, dose: rx.dose || '' })),
      sheets,
      week: r.week,
      weekTotals: { due: r.week.reduce((n, x) => n + x.taken + x.missed, 0), taken: r.week.reduce((n, x) => n + x.taken, 0), missed: r.week.reduce((n, x) => n + x.missed, 0) },
      flags: r.flags.filter((f) => f.status === 'open').map((f) => ({ id: f.id, type: f.type, label: M.FLAG_LABELS[f.type], severity: f.severity, severityLabel: M.SEVERITY_LABELS[f.severity] || null, reason: f.reason, words: f.words || null, at: f.createdAt })),
      selfReports: [...(d.selfReports || [])].filter((x) => x.patientId === p.id).reverse().slice(0, 10),
      readings: health ? health.last : null,
      documents: (d.documents || []).filter((x) => x.patientId === p.id).reverse().map((x) => docView(d, x)),
    });
  });
};
module.exports.docView = docView;
