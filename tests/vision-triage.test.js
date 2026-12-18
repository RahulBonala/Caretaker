'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const fs = require('fs');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'caretaker-vision-triage-'));
for (const k of ['SARVAM_API_KEY', 'TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_FROM', 'LLM_API_KEY', 'GEMINI_API_KEY', 'OPENAI_API_KEY']) {
  delete process.env[k];
}

const { createApp } = require('../server/app');
const store = require('../server/store');
const vision = require('../server/adapters/vision');
const { classifySeverity } = require('../server/intents');
const lang = require('../server/lang');

let server;
let base;
test.before(async () => {
  store.load();
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());

const post = async (p, body) => {
  const res = await fetch(base + p, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body || {}),
  });
  return { status: res.status, body: await res.json() };
};

test('vision JSON schema: every normalized medication item contains all 13 required fields', async () => {
  const res = await vision.scanPrescription({
    text: '1. Tab. Amoxiclav 625 mg 1-0-1 after food x 5 days\n2. Tab. Paracetamol 650 mg SOS for fever x 3 days',
  });
  assert.equal(res.mode, 'parsed');
  assert.equal(res.items.length, 2);
  for (const item of res.items) {
    assert.deepEqual(Object.keys(item), vision.SCHEMA_KEYS);
  }
  assert.equal(res.items[0].drug_name, 'Amoxiclav');
  assert.equal(res.items[0].strength, '625');
  assert.equal(res.items[0].unit, 'mg');
  assert.equal(res.items[0].form, 'tablet');
  assert.equal(res.items[0].frequency_code, '1-0-1');
  assert.equal(res.items[0].meal_timing, 'after');
  assert.equal(res.items[0].duration_days, 5);
  assert.equal(res.items[0].is_sos_prn, false);
  assert.equal(res.items[0].high_risk_flag, false);
  assert.equal(res.items[0].needs_review, false);

  assert.equal(res.items[1].drug_name, 'Paracetamol');
  assert.equal(res.items[1].is_sos_prn, true);
  assert.equal(res.items[1].frequency_code, 'SOS');
  assert.equal(res.items[1].needs_review, true, 'SOS/PRN items always require nurse review');
});

test('high-risk flagging: anticoagulants, insulin, and trailing-zero decimals are flagged for nurse review', async () => {
  const w = vision.parseMedicationLine('Tab. Warfarin 5.0 mg 0-0-1 after dinner x 14 days');
  assert.equal(w.high_risk_flag, true);
  assert.match(w.high_risk_reason, /Anticoagulant/i);
  assert.equal(w.needs_review, true);

  const ins = vision.parseMedicationLine('Inj. Insulin Mixtard 10 iu before breakfast x 30 days');
  assert.equal(ins.high_risk_flag, true);
  assert.match(ins.high_risk_reason, /Hypoglycemia/i);
  assert.equal(ins.needs_review, true);

  const trailingZero = vision.parseMedicationLine('Tab. Cetirizine 5.0 mg at night x 5 days');
  assert.equal(trailingZero.high_risk_flag, true);
  assert.match(trailingZero.high_risk_reason, /decimal/i);
  assert.equal(trailingZero.needs_review, true);
});

test('vision fixture fallback: works deterministically when API keys are absent', async () => {
  const def = await vision.scanPrescription({ image: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=' });
  assert.equal(def.mode, 'fixture');
  assert.equal(def.provider, 'deterministic-fixture');
  assert.ok(def.items.length >= 1);
  for (const item of def.items) {
    assert.deepEqual(Object.keys(item), vision.SCHEMA_KEYS);
  }

  const hr = await vision.scanPrescription({ fixture: 'high_risk' });
  assert.equal(hr.mode, 'fixture');
  assert.equal(hr.high_risk_flag, true);
  assert.equal(hr.needs_review, true);
  assert.equal(hr.items[0].drug_name, 'Warfarin');
});

test('POST /api/prescriptions/scan creates draft_unverified prescription and verification gate moves it to active', async () => {
  await post('/api/reset');
  const patients = await (await fetch(base + '/api/patients')).json();
  const lakshmi = patients.find((p) => p.name.startsWith('Lakshmi'));
  const slotsBefore = await (await fetch(`${base}/api/slots?patientId=${lakshmi.id}`)).json();

  const scanRes = await post('/api/prescriptions/scan', {
    patientId: lakshmi.id,
    image: 'data:image/png;base64,AA==',
    fixture: 'high_risk',
  });
  assert.equal(scanRes.status, 200);
  const rx = scanRes.body;
  assert.equal(rx.status, 'draft_unverified');
  assert.equal(rx.verified, false);
  assert.equal(rx.high_risk_flag, true);
  assert.equal(rx.needs_review, true);
  assert.equal(rx.scanImage, 'data:image/png;base64,AA==');

  const slotsMid = await (await fetch(`${base}/api/slots?patientId=${lakshmi.id}`)).json();
  assert.equal(slotsMid.filter((s) => s.prescriptionId === rx.id).length, 0, 'no slots generated before nurse verification');

  const measuresMid = await (await fetch(`${base}/api/measures`)).json();
  assert.equal(measuresMid.awaitingVerify, 1, 'measures.awaitingVerify includes patient with draft_unverified scan');

  const verifyRes = await post(`/api/verify/${rx.id}`, { nurse: 'Nurse Priya' });
  assert.equal(verifyRes.status, 200);
  assert.equal(verifyRes.body.status, 'active');
  assert.equal(verifyRes.body.prescription.status, 'active');
  assert.equal(verifyRes.body.prescription.verified, true);

  const measuresAfter = await (await fetch(`${base}/api/measures`)).json();
  assert.equal(measuresAfter.awaitingVerify, 0, 'measures.awaitingVerify returns to 0 after verify');

  const slotsAfter = await (await fetch(`${base}/api/slots?patientId=${lakshmi.id}`)).json();
  assert.ok(slotsAfter.length > slotsBefore.length, 'slots generated only after nurse verification');
  assert.ok(slotsAfter.some((s) => s.prescriptionId === rx.id));
});

test('POST /api/prescriptions/:id/cancel marks prescription cancelled and wipes future pending dose slots', async () => {
  await post('/api/reset');
  const patients = await (await fetch(base + '/api/patients')).json();
  const lakshmi = patients.find((p) => p.name.startsWith('Lakshmi'));
  const rxId = lakshmi.prescriptions[0].prescriptionId;

  const slotsBefore = await (await fetch(`${base}/api/slots?patientId=${lakshmi.id}`)).json();
  const pendingBefore = slotsBefore.filter((s) => s.prescriptionId === rxId && (s.status === 'pending' || s.status === 'postponed'));
  const takenBefore = slotsBefore.filter((s) => s.prescriptionId === rxId && s.status === 'taken');
  assert.ok(pendingBefore.length > 0, 'has pending slots before cancel');
  assert.ok(takenBefore.length > 0, 'has historical taken slots before cancel');

  const cancelRes = await post(`/api/prescriptions/${rxId}/cancel`, { by: 'Nurse Priya' });
  assert.equal(cancelRes.status, 200);
  assert.equal(cancelRes.body.status, 'cancelled');
  assert.equal(cancelRes.body.wipedSlots, pendingBefore.length);

  const slotsAfter = await (await fetch(`${base}/api/slots?patientId=${lakshmi.id}`)).json();
  const pendingAfter = slotsAfter.filter((s) => s.prescriptionId === rxId && (s.status === 'pending' || s.status === 'postponed'));
  const takenAfter = slotsAfter.filter((s) => s.prescriptionId === rxId && s.status === 'taken');
  assert.equal(pendingAfter.length, 0, 'all future pending slots wiped');
  assert.equal(takenAfter.length, takenBefore.length, 'historical taken slots preserved');
});

test('POST /api/prescriptions/:id/convert clones prescription to draft_unverified requiring nurse confirmation', async () => {
  await post('/api/reset');
  const patients = await (await fetch(base + '/api/patients')).json();
  const meena = patients.find((p) => p.name === 'Meena');
  const origRxId = meena.prescriptions[0].prescriptionId;

  const convRes = await post(`/api/prescriptions/${origRxId}/convert`, {
    dose: '250 mg',
    days: 7,
  });
  assert.equal(convRes.status, 200);
  const draft = convRes.body;
  assert.notEqual(draft.id, origRxId);
  assert.equal(draft.convertedFrom, origRxId);
  assert.equal(draft.status, 'draft_unverified');
  assert.equal(draft.verified, false);
  assert.equal(draft.dose, '250 mg');
  assert.equal(draft.days, 7);

  const slotsBeforeVerify = await (await fetch(`${base}/api/slots?patientId=${meena.id}`)).json();
  assert.equal(slotsBeforeVerify.filter((s) => s.prescriptionId === draft.id).length, 0, 'draft clone has 0 slots before verify');

  const verifyRes = await post(`/api/verify/${draft.id}`, { nurse: 'Nurse Priya' });
  assert.equal(verifyRes.status, 200);
  assert.equal(verifyRes.body.status, 'active');

  const slotsAfterVerify = await (await fetch(`${base}/api/slots?patientId=${meena.id}`)).json();
  assert.ok(slotsAfterVerify.filter((s) => s.prescriptionId === draft.id).length > 0, 'slots generated after nurse verify');
  assert.equal(
    slotsAfterVerify.filter((s) => s.prescriptionId === origRxId && (s.status === 'pending' || s.status === 'postponed')).length,
    0,
    'superseded prescription future pending slots are cancelled on verify'
  );
});

test('triage severity classification categorises critical, high, medium, and low events without medical advice', async () => {
  const s1 = classifySeverity('I took it twice by mistake', { lang: 'en' });
  assert.equal(s1.severity, 'critical');
  assert.equal(s1.urgent, true);

  const s2 = classifySeverity('chest pain and breathless', { lang: 'en' });
  assert.equal(s2.severity, 'critical');
  assert.equal(s2.urgent, true);

  const s3 = classifySeverity('vesukunna kani kallu tirugutunnai', { lang: 'te' });
  assert.equal(s3.severity, 'high');
  assert.equal(s3.urgent, true);

  const s4 = classifySeverity({ type: 'stoppedEarly', intent: 'stopped', text: 'stopped taking it' });
  assert.equal(s4.severity, 'medium');
  assert.equal(s4.escalate, true);

  const s5 = classifySeverity('yes I took it', { lang: 'en' });
  assert.equal(s5.severity, 'low');
  assert.equal(s5.urgent, false);

  const apiSev = await post('/api/triage/severity', { text: 'galti se do baar le li', lang: 'hi' });
  assert.equal(apiSev.status, 200);
  assert.equal(apiSev.body.severity, 'critical');

  const parsedRx = await post('/api/parse-rx', { text: 'Tab. Warfarin 5.0 mg after dinner for 14 days' });
  assert.equal(parsedRx.status, 200);
  assert.equal(parsedRx.body.vision.high_risk_flag, true);

  const flags = await (await fetch(`${base}/api/flags`)).json();
  for (const f of flags) {
    assert.ok(['critical', 'high', 'medium', 'low'].includes(f.severity), `flag ${f.id} has valid severity ${f.severity}`);
  }
});

test('Family View privacy: GET /api/report/:id?view=family never leaks private symptom transcripts', async () => {
  await post('/api/reset');
  const patients = await (await fetch(base + '/api/patients')).json();
  const lakshmi = patients.find((p) => p.name.startsWith('Lakshmi'));

  let call = (await post('/api/slots/next', { patientId: lakshmi.id })).body;
  call = (await post(`/api/calls/${call.id}/answer`)).body;
  call = (await post(`/api/calls/${call.id}/reply`, { text: 'అవును' })).body;
  call = (await post(`/api/calls/${call.id}/reply`, { text: 'అవును' })).body;
  call = (await post(`/api/calls/${call.id}/reply`, { text: 'vesukunna kani kallu tirugutunnai' })).body;
  assert.equal(call.outcome, 'urgent');

  const clinicianRep = await (await fetch(`${base}/api/report/${lakshmi.id}`)).json();
  assert.ok(clinicianRep.quotes.some((q) => q.words.includes('kallu tirugutunnai')), 'clinician report retains exact symptom words');
  assert.ok(clinicianRep.flags.some((f) => f.words && f.words.includes('kallu tirugutunnai')), 'clinician flag retains exact symptom words');

  const familyRep = await (await fetch(`${base}/api/report/${lakshmi.id}?view=family`)).json();
  assert.equal(
    familyRep.quotes.some((q) => q.words.includes('kallu tirugutunnai') || q.intent === 'unwell'),
    false,
    'family report must never leak unwell symptom transcripts in quotes'
  );
  assert.equal(
    familyRep.flags.some((f) => (f.words && f.words.includes('kallu tirugutunnai')) || /side effects/i.test(f.reason || '')),
    false,
    'family report must redact private symptom words and raw clinical reasons in flags'
  );
});

test('audio fallback and ephemeral storage config: all 11 languages serve audio without 404 errors', async () => {
  const cfg = await (await fetch(base + '/api/config')).json();
  assert.ok(cfg.storage && cfg.storage.ephemeral === true && cfg.storage.mode === 'ephemeral');

  for (const code of lang.codes()) {
    assert.ok(Array.isArray(cfg.audio[code]) && cfg.audio[code].length > 0, `${code} has audio clips in config`);
    const r1 = await fetch(`${base}/audio/${code}/greeting.mp4`);
    assert.equal(r1.status, 200, `/audio/${code}/greeting.mp4 returned ${r1.status}`);
    const r2 = await fetch(`${base}/audio/${code}/unrecorded_clip_test.mp4`);
    assert.equal(r2.status, 200, `/audio/${code}/unrecorded_clip_test.mp4 fallback returned ${r2.status}`);
    assert.equal(r2.headers.get('x-audio-fallback'), 'true');
  }
});
