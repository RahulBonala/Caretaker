'use strict';
// Documents kept with a patient: lab reports and other papers, the rows read off them, what the
// care team is told, and the visit pack a patient takes to the next doctor.
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const fs = require('fs');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'caretaker-docs-'));
for (const k of ['SARVAM_API_KEY', 'Sarvamapi', 'TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_FROM', 'LLM_API_KEY', 'GEMINI_API_KEY', 'Gemini_api_key', 'OPENAI_API_KEY', 'Chatgpt_api_key']) delete process.env[k];

const { createApp } = require('../server/app');
const store = require('../server/store');
const vision = require('../server/adapters/vision');

const pdf = (text) => `data:application/pdf;base64,${Buffer.from(`%PDF-1.4 ${text}`).toString('base64')}`;
const PHOTO = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/';
let server; let base;
const realRead = vision.readReport;
test.before(async () => {
  store.load();
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());
test.afterEach(() => { vision.readReport = realRead; });
const call = async (method, p, body) => {
  const res = await fetch(base + p, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' });
  return { status: res.status, body: res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text(), headers: res.headers };
};
const post = (p, body) => call('POST', p, body || {});
const get = (p) => call('GET', p);
const named = async (name) => (await get('/api/patients')).body.find((p) => p.name.startsWith(name));
const openFlags = async (p) => (await get(`/api/flags?status=open&patientId=${p.id}`)).body.filter((f) => f.type === 'report');
// A reading as a reader would return it, for the cases the samples do not have.
const reading = (results, more = {}) => async () => ({ mode: 'live', provider: 'gemini', kind: 'lab_report', problems: [], steps: [],
  header: { lab: 'Test Lab', title: 'Kidney panel', patientName: 'Lakshmi Devi', age: '67', sex: 'F', collected: '2026-12-10', reported: '2026-12-11', referredBy: '' },
  results: results.map((r) => vision.normalizeResult(r)), summary: vision.summaryOf(results.map((r) => vision.normalizeResult(r))), ...more });

test('a report is kept as the file it was, and only a PDF or a photo is taken', async () => {
  await post('/api/reset');
  const p = await named('Lakshmi');
  const file = pdf('one');
  const up = await post('/api/documents', { patientId: p.id, file, name: 'cbc <b>report</b>.pdf', source: 'desk', by: 'Nurse Asha', read: false });
  assert.equal(up.status, 200);
  assert.equal(up.body.mime, 'application/pdf');
  assert.equal(up.body.read, null, 'kept without reading when asked');
  assert.equal(up.body.flag, null);
  const back = await call('GET', `/api/documents/${up.body.id}/file`);
  assert.equal(back.status, 200);
  assert.equal(back.headers.get('content-type'), 'application/pdf');
  assert.equal(back.body, '%PDF-1.4 one');
  assert.match(back.headers.get('content-disposition'), /^inline; filename="cbc _b_report__b_\.pdf"$/, 'the name is made safe for a header');
  assert.equal(back.headers.get('cache-control'), 'private, no-store');
  assert.equal((await post('/api/documents', { patientId: p.id, file: PHOTO, name: 'page.jpg', read: false })).body.mime, 'image/jpeg');

  for (const bad of [undefined, '', 'data:text/html;base64,PGI+', 'data:image/svg+xml;base64,PHN2Zz4=', 'javascript:alert(1)', 'https://example.com/a.pdf', `data:application/pdf;base64,${'A'.repeat(4000001)}`]) {
    const r = await post('/api/documents', { patientId: p.id, file: bad, read: false });
    assert.equal(r.status, 400, `${String(bad).slice(0, 30)} is refused`);
  }
  assert.match((await post('/api/documents', { patientId: p.id, file: `data:application/pdf;base64,${'A'.repeat(4000001)}`, read: false })).body.error, /under 3 MB/);
  assert.equal((await post('/api/documents', { patientId: 'nobody', file, read: false })).status, 400);
  assert.equal((await get('/api/documents/nope')).status, 404);
  assert.equal((await get('/api/documents/nope/file')).status, 404);
  assert.equal((await get(`/api/documents?patientId=${p.id}`)).body.length, 2);
});

test('the rows are read off a report as printed, kept beside the file, and fetched when it is opened', async () => {
  await post('/api/reset');
  const p = await named('Arjun');
  const up = (await post('/api/documents', { patientId: p.id, file: pdf('lipids'), name: 'health check.pdf', fixture: 'checkup_november', source: 'desk' })).body;
  assert.equal(up.kind, 'lab_report');
  assert.equal(up.read.mode, 'fixture');
  assert.deepEqual([up.read.summary.total, up.read.summary.outside, up.read.summary.critical], [56, 11, 0]);
  assert.equal(up.read.outside.length, 11);
  assert.equal(up.read.results, undefined, 'the list does not carry every row');
  assert.equal(up.title, 'Preventive health package');
  assert.equal(up.nameDoubt, null);
  const open = (await get(`/api/documents/${up.id}`)).body;
  assert.equal(open.read.results.length, 56);
  assert.deepEqual(open.read.results.find((r) => r.test === 'Cholesterol - HDL'), { panel: open.read.results.find((r) => r.test === 'Cholesterol - HDL').panel, test: 'Cholesterol - HDL', value: '37', unit: 'mg/dL', range: '40-60', outside: 'low', markedBy: 'range', confidence: 0.9 });
  // The state keeps the counts and the rows outside their range, not every row.
  const kept = store.get().documents.find((x) => x.id === up.id);
  assert.equal(kept.read.results, undefined);
  assert.ok(kept.rowsKey && kept.blobKey && kept.rowsKey !== kept.blobKey);
  assert.equal(fs.readdirSync(path.join(process.env.DATA_DIR, 'documents')).length, 2, 'the file and its rows, each in its own place');
  assert.equal(up.flag.severityLabel, 'Soon');
  const flag = (await openFlags(p))[0];
  assert.match(flag.reason, /^Lab report added: 56 results read, 11 outside the printed range \(Cholesterol - HDL, Triglycerides, [^)]+ and more\)\. For the doctor to read\.$/);
  assert.doesNotMatch(flag.reason, /should|must|advise|take|stop/i, 'the app says what the report shows, never what to do about it');
});

test('what the care team is told depends on who added the document and what the report marks', async () => {
  await post('/api/reset');
  const p = await named('Lakshmi');
  const normal = [{ panel: 'Kidney', test: 'Creatinine', value: '0.9', unit: 'mg/dL', range: '0.6-1.2' }];
  vision.readReport = reading(normal);
  const desk = (await post('/api/documents', { patientId: p.id, file: pdf('a'), source: 'desk' })).body;
  assert.equal(desk.flag, null, 'a report added at the desk with nothing marked needs no flag');
  const phone = (await post('/api/documents', { patientId: p.id, file: pdf('b'), source: 'lens' })).body;
  assert.equal(phone.flag.severityLabel, 'Routine', 'one a patient sent always reaches the board');
  assert.match((await openFlags(p))[0].reason, /added from the patient's phone: 1 result read, none marked outside the printed range\./);

  vision.readReport = reading([...normal, { panel: 'Kidney', test: 'Potassium', value: '6.9 CH', unit: 'mmol/L', range: '3.5-5.1' }]);
  const critical = (await post('/api/documents', { patientId: p.id, file: pdf('c'), source: 'desk' })).body;
  assert.equal(critical.flag.severityLabel, 'Urgent');
  const flag = (await openFlags(p)).find((f) => f.id === critical.flag.id);
  assert.match(flag.reason, /1 outside the printed range \(Potassium\)\. The report marks 1 as critical\. For the doctor to read\./);
  assert.equal(flag.documentId, critical.id);

  // A report with another person's name on it says so.
  vision.readReport = reading(normal, { header: { lab: 'Test Lab', title: '', patientName: 'Ramesh Kumar', age: '', sex: '', collected: null, reported: null, referredBy: '' } });
  const other = (await post('/api/documents', { patientId: p.id, file: pdf('d'), source: 'phone' })).body;
  assert.equal(other.nameDoubt, 'Ramesh Kumar');
  assert.match(store.get().flags.find((f) => f.id === other.flag.id).reason, /The name on it reads Ramesh Kumar: check it is this patient's\./);

  // A file the app cannot read is still kept, and the nurse is told to open it.
  vision.readReport = realRead;
  const unread = (await post('/api/documents', { patientId: p.id, file: pdf('e'), source: 'lens' })).body;
  assert.equal(unread.read.mode, 'unread');
  assert.match(store.get().flags.find((f) => f.id === unread.flag.id).reason, /The app could not read it: open it to see it\./);
  assert.equal((await call('GET', `/api/documents/${unread.id}/file`)).status, 200);
});

test('the same file is kept once, and a patient has room for twenty', async () => {
  await post('/api/reset');
  const p = await named('Meena');
  const first = (await post('/api/documents', { patientId: p.id, file: pdf('same'), source: 'lens' })).body;
  const again = (await post('/api/documents', { patientId: p.id, file: pdf('same'), source: 'lens' })).body;
  assert.equal(again.id, first.id);
  assert.equal(again.duplicate, true);
  assert.equal((await openFlags(p)).length, 1, 'no second flag for the same file');
  const other = await named('Lakshmi');
  assert.notEqual((await post('/api/documents', { patientId: other.id, file: pdf('same'), read: false })).body.id, first.id, 'the same file for another patient is that patient\'s own');
  for (let n = 1; n < 20; n++) assert.equal((await post('/api/documents', { patientId: p.id, file: pdf(`n${n}`), read: false })).status, 200);
  const full = await post('/api/documents', { patientId: p.id, file: pdf('n20'), read: false });
  assert.equal(full.status, 400);
  assert.match(full.body.error, /already has 20 documents/);
});

test('a document can be read again, renamed and removed, and nothing is left behind', async () => {
  await post('/api/reset');
  const p = await named('Lakshmi');
  const doc = (await post('/api/documents', { patientId: p.id, file: pdf('later'), source: 'desk' })).body;
  assert.equal(doc.read.mode, 'unread');
  assert.equal(doc.flag, null);
  vision.readReport = reading([{ panel: 'Sugar', test: 'HbA1c', value: '8.1 H', unit: '%', range: '< 5.7' }]);
  const read = (await post(`/api/documents/${doc.id}/read`)).body;
  assert.equal(read.read.mode, 'live');
  assert.equal(read.read.summary.outside, 1);
  assert.ok(read.flagId, 'a reading that finds something marked raises the flag then');
  // A second try that finds nothing never wipes a reading that found something.
  vision.readReport = realRead;
  const kept = (await post(`/api/documents/${doc.id}/read`)).body;
  assert.equal(kept.kept, true);
  assert.equal(kept.read.summary.outside, 1);
  assert.equal((await openFlags(p)).length, 1, 'and no second flag');

  const renamed = (await call('PATCH', `/api/documents/${doc.id}`, { title: '  HbA1c, December  ', note: 'For Dr. Rao\n<script>' })).body;
  assert.equal(renamed.title, 'HbA1c, December');
  assert.equal(renamed.note, 'For Dr. Rao <script>', 'kept as plain text on one line');
  assert.equal((await call('PATCH', '/api/documents/nope', { title: 'x' })).status, 404);

  const gone = await call('DELETE', `/api/documents/${doc.id}`, { by: 'Nurse Asha' });
  assert.deepEqual(gone.body, { removed: doc.id });
  assert.equal((await get(`/api/documents/${doc.id}`)).status, 404);
  assert.equal((await call('GET', `/api/documents/${doc.id}/file`)).status, 404);
  assert.deepEqual(fs.readdirSync(path.join(process.env.DATA_DIR, 'documents')), [], 'the file and its rows are deleted');
  const flag = store.get().flags.find((f) => f.id === read.flagId);
  assert.equal(flag.status, 'closed');
  assert.equal(flag.note, 'The document was removed');
  assert.equal(flag.closedBy, 'Nurse Asha');
  assert.equal((await call('DELETE', `/api/documents/${doc.id}`)).status, 404);
});

test('the sample reports ship as real files, and the family view never sees a document', async () => {
  await post('/api/reset');
  const p = await named('Arjun');
  const docs = (await get(`/api/documents?patientId=${p.id}`)).body;
  assert.deepEqual(docs.map((d) => [d.title, d.sample, d.read.summary.total]), [['Preventive health package', true, 56], ['Follow-up panel', true, 69]]);
  for (const d of docs) {
    const file = await call('GET', `/api/documents/${d.id}/file`);
    assert.equal(file.status, 302);
    const onDisk = path.join(__dirname, '..', 'public', file.headers.get('location'));
    assert.equal(fs.readFileSync(onDisk).subarray(0, 5).toString(), '%PDF-', `${file.headers.get('location')} is a PDF`);
    assert.equal((await get(`/api/documents/${d.id}`)).body.read.results.length, d.read.summary.total);
  }
  const family = await get(`/api/report/${(await named('Lakshmi')).id}?view=family`);
  assert.doesNotMatch(JSON.stringify(family.body), /documents|sample-panel|doc_/, 'documents are for the patient and the care team');
  // Re-reading a sample gives the sample again.
  assert.equal((await post(`/api/documents/${docs[0].id}/read`)).body.read.summary.total, 56);
});

test('the visit pack puts the medicines, the sheets they came from, the week and the documents on one page', async () => {
  await post('/api/reset');
  const p = await named('Arjun');
  const sheet = (await post('/api/prescriptions/scan', { patientId: p.id, all: true, source: 'nurse_scan', image: PHOTO, fixture: 'skin', live: false })).body;
  await post(`/api/verify/${sheet.drafts[0].id}`, { nurse: 'Nurse Asha', ack: true });
  const v = (await get(`/api/visit/${p.id}`)).body;
  assert.equal(v.patient.name, 'Arjun');
  assert.deepEqual(v.medicines.map((m) => [m.medicine, m.hospital, m.doctor, m.verifiedBy]), [['Isotretinoin', null, null, null], ['Follijuv', 'Meadow Skin and Hair Clinic', 'Dr. Kavitha Rao', 'Nurse Asha']]);
  assert.deepEqual(v.waiting.map((m) => m.medicine), ['Minoxidil Solution', 'Azithromycin', 'Salicylic Acid Face Wash', 'Moisturiser', 'Sunscreen SPF 50', 'Tacrolimus Ointment'],
    'what a nurse has not checked yet is shown apart: the tablet with no times, and the five things that are put on');
  assert.deepEqual(v.noCalls, [], 'and its no-call lines wait with it');
  assert.equal(v.sheets[0].hospital, 'Meadow Skin and Hair Clinic');
  assert.deepEqual(v.sheets[0].testsAdvised, ['Vitamin profile']);
  assert.equal(v.sheets[0].checked, false);
  assert.equal(v.documents.length, 2);
  assert.equal(v.documents[0].read.outside.length, 11);
  assert.equal(v.week.length, 7);
  assert.equal(v.weekTotals.taken + v.weekTotals.missed, v.weekTotals.due);
  assert.ok(Array.isArray(v.flags) && Array.isArray(v.selfReports));
  assert.equal((await get('/api/visit/nobody')).status, 404);
});
