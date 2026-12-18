'use strict';
// The live path with the outside services stubbed: what is sent to Sarvam, Gemini and ChatGPT,
// who is asked when, and what the reader does when a service is slow, wrong, refuses a setting,
// does not know a model name, or says the photo is something else. No network is used.
const test = require('node:test');
const assert = require('node:assert/strict');

Object.assign(process.env, { GEMINI_API_KEY: 'test-gemini-key', OPENAI_API_KEY: 'test-openai-key', VISION_TIMEOUT_MS: '900', VISION_TOTAL_MS: '1500', VISION_REPORT_MS: '1500', VISION_OCR_MS: '1200' });
for (const k of ['SARVAM_API_KEY', 'Sarvamapi', 'LLM_LIVE', 'VISION_FIRST', 'VISION_SECOND_OPINION', 'GEMINI_VISION_MODEL', 'GEMINI_MODEL', 'OPENAI_VISION_MODEL', 'OPENAI_MODEL', 'GEMINI_VISION_THINKING']) delete process.env[k];

const vision = require('../server/adapters/vision');
const models = require('../server/vision/models');

const PHOTO = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/';
const PAGE2 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const PDF = `data:application/pdf;base64,${Buffer.from('%PDF-1.4 sample').toString('base64')}`;

// ---- the stub: every request is recorded, and each service answers as the test says
const realFetch = global.fetch;
let calls = [];
let answer = {};
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const never = (init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
const geminiSays = (obj) => json({ candidates: [{ content: { parts: [{ text: typeof obj === 'string' ? obj : JSON.stringify(obj) }] } }] });
const chatgptSays = (obj) => json({ choices: [{ message: { content: typeof obj === 'string' ? obj : JSON.stringify(obj) } }] });
const who = (url) => (url.includes('generativelanguage') ? 'gemini' : url.includes('openai.com') ? 'chatgpt' : url.includes('sarvam') ? 'sarvam' : 'other');
test.before(() => {
  global.fetch = async (url, init = {}) => {
    const call = { url: String(url), who: who(String(url)), headers: init.headers || {}, body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body };
    calls.push(call);
    const fn = answer[call.who];
    if (!fn) throw new Error(`unexpected request to ${call.url}`);
    return fn(call, init);
  };
});
test.after(() => { global.fetch = realFetch; });
test.beforeEach(() => { calls = []; answer = {}; models.forget(); for (const k of ['SARVAM_API_KEY', 'LLM_LIVE', 'VISION_FIRST', 'VISION_SECOND_OPINION', 'GEMINI_VISION_MODEL']) delete process.env[k]; });
const by = (name) => calls.filter((c) => c.who === name);

const HEADER = { hospital: 'Viswasa Hospital', hospital_latin: 'Viswasa Hospital', doctors: ['Dr. K. Rao'], doctor: 'Dr. K. Rao', date: '2026-12-15', patient_name: 'Lakshmi Devi', age: '67', sex: 'F', valid_days: 15 };
const line = (no, drug_name, strength, frequency_code, duration_days, confidence = 0.9, more = {}) => ({ no, raw_text: `Tab. ${drug_name} ${strength} mg ${frequency_code} x ${duration_days} days`, drug_name, alternatives: [], form: 'tablet',
  strength, unit: 'mg', frequency_code, meal_timing: 'after', duration_days, quantity: null, instructions: null, is_sos_prn: false, struck_out: false, confidence, unclear: [], note: null, ...more });
const sheet = (items, more = {}) => ({ kind: 'prescription', quality: { problems: [], note: null }, transcript: ['Viswasa Hospital', 'Tab. Aspirin 75 mg'], header: HEADER, items, notes: { complaints: null, diagnosis: null, vitals: null, tests_advised: [], follow_up: null }, ...more });

test('a sheet goes to both readers at once, as the photo itself, and two readings that agree make a line clear', async () => {
  answer.gemini = () => geminiSays(sheet([line(1, 'Aspirin', '75', '0-1-0', 30), line(2, 'Atorvastatin', '40', '0-0-1', 30)]));
  answer.chatgpt = () => chatgptSays(sheet([line(1, 'Aspirin', '75', '0-1-0', 30, 0.88), line(2, 'Atorvastatin', '40', '0-0-1', 30)]));
  const r = await vision.scanPrescription({ images: [PHOTO, PAGE2], patientName: 'Lakshmi Devi', today: '2026-12-18' });
  assert.equal(r.mode, 'live');
  assert.equal(r.provider, 'gemini+chatgpt');
  assert.equal(r.readers, 2);
  assert.equal(r.pages, 2);
  assert.deepEqual(r.review.map((x) => x.band), ['clear', 'clear']);
  assert.match(r.review[0].reasons.join(' '), /Two readers read this line the same way/);
  assert.equal(r.header.hospital, 'Viswasa Hospital');
  assert.equal(r.header.doctor, 'Dr. K. Rao');
  assert.deepEqual(r.warnings, []);
  assert.equal(r.sheet.band, 'clear');
  assert.deepEqual(r.steps.map((s) => [s.stage, s.ok]).sort(), [['chatgpt', true], ['gemini', true]]);

  // What was sent.
  const g = by('gemini')[0];
  assert.match(g.url, /\/v1beta\/models\/gemini-flash-latest:generateContent$/);
  assert.doesNotMatch(g.url, /key=/, 'the key travels in a header, never in the address');
  assert.equal(g.headers['x-goog-api-key'], 'test-gemini-key');
  const parts = g.body.contents[0].parts;
  assert.deepEqual(parts.slice(0, 2).map((p) => p.inlineData.mimeType), ['image/jpeg', 'image/png'], 'both pages, in order');
  assert.match(parts[2].text, /Read this prescription sheet\. There are 2 pages, in order\./);
  assert.match(g.body.systemInstruction.parts[0].text, /Copy before you interpret/);
  assert.equal(g.body.generationConfig.responseMimeType, 'application/json');
  assert.deepEqual(g.body.generationConfig.thinkingConfig, { thinkingLevel: 'low' });
  assert.equal(g.body.generationConfig.temperature, undefined, 'no temperature is sent');
  const c = by('chatgpt')[0];
  assert.equal(c.url, 'https://api.openai.com/v1/chat/completions');
  assert.equal(c.headers.authorization, 'Bearer test-openai-key');
  assert.equal(c.body.messages[0].role, 'system');
  assert.deepEqual(c.body.messages[1].content.map((p) => p.type), ['text', 'image_url', 'image_url']);
  assert.equal(c.body.messages[1].content[1].image_url.detail, 'high');
  assert.deepEqual(c.body.response_format, { type: 'json_object' });
  assert.equal(c.body.temperature, undefined);
});

test('where the two readers differ the nurse is shown both readings and the line is marked', async () => {
  answer.gemini = () => geminiSays(sheet([line(1, 'Metoprolol', '25', '1-0-1', 30)]));
  answer.chatgpt = () => chatgptSays(sheet([line(1, 'Metoprolol', '50', '1-0-1', 30)]));
  const r = await vision.scanPrescription({ image: PHOTO });
  assert.equal(r.review[0].band, 'check');
  assert.ok(r.review[0].unclear.includes('strength'));
  assert.match(r.review[0].note, /Dose read as 25 mg or 50 mg/);
  assert.ok(r.items[0].confidence < 0.85, 'the score is the confidence the nurse gate uses');
  assert.equal(r.needs_review, true);
});

test('one reader alone can never make a line clear, and a reader that writes no JSON is set aside', async () => {
  answer.gemini = () => geminiSays(sheet([line(1, 'Aspirin', '75', '0-1-0', 30, 0.8)]));
  answer.chatgpt = () => chatgptSays('I am sorry, I cannot read this image.');
  const r = await vision.scanPrescription({ image: PHOTO });
  assert.equal(r.provider, 'gemini');
  assert.equal(r.readers, 1);
  assert.equal(r.review[0].band, 'check');
  assert.equal(r.steps.find((s) => s.stage === 'chatgpt').error, 'the answer was not the form asked for');
});

test('a model name the service does not know is skipped, and the one that answered is remembered', async () => {
  answer.chatgpt = () => chatgptSays(sheet([line(1, 'Aspirin', '75', '0-1-0', 30)]));
  answer.gemini = (call) => (call.url.includes('gemini-flash-latest') ? json({ error: { message: 'models/gemini-flash-latest is not found for API version v1beta' } }, 404) : geminiSays(sheet([line(1, 'Aspirin', '75', '0-1-0', 30)])));
  const r = await vision.scanPrescription({ image: PHOTO });
  assert.equal(r.readers, 2);
  assert.deepEqual(by('gemini').map((c) => /models\/([^:]+):/.exec(c.url)[1]), ['gemini-flash-latest', 'gemini-3.6-flash']);
  calls = [];
  await vision.scanPrescription({ image: PHOTO });
  assert.deepEqual(by('gemini').map((c) => /models\/([^:]+):/.exec(c.url)[1]), ['gemini-3.6-flash'], 'the next photo goes straight to the model that worked');
  // A name set in the settings is tried first.
  models.forget();
  process.env.GEMINI_VISION_MODEL = 'gemini-custom';
  calls = [];
  await vision.scanPrescription({ image: PHOTO });
  assert.equal(/models\/([^:]+):/.exec(by('gemini')[0].url)[1], 'gemini-custom');
});

test('a model that refuses a setting is asked again without it: the thinking level, then JSON mode', async () => {
  const good = sheet([line(1, 'Aspirin', '75', '0-1-0', 30)]);
  answer.gemini = (call) => {
    const think = call.body.generationConfig.thinkingConfig;
    if (think && think.thinkingLevel) return json({ error: { message: 'Invalid JSON payload received. Unknown name "thinkingLevel"' } }, 400);
    return geminiSays(good);
  };
  answer.chatgpt = (call) => (call.body.response_format ? json({ error: { message: 'response_format is not supported with this model' } }, 400) : chatgptSays(good));
  const r = await vision.scanPrescription({ image: PHOTO });
  assert.equal(r.readers, 2);
  assert.deepEqual(by('gemini').map((c) => c.body.generationConfig.thinkingConfig), [{ thinkingLevel: 'low' }, { thinkingBudget: 0 }]);
  assert.deepEqual(by('chatgpt').map((c) => [c.body.reasoning_effort || null, !!c.body.response_format]), [['low', true], [null, true], [null, false]],
    'ChatGPT is asked to think little and answer in JSON, then without the first, then without either');
  calls = [];
  await vision.scanPrescription({ image: PHOTO });
  assert.deepEqual(by('gemini').map((c) => c.body.generationConfig.thinkingConfig), [{ thinkingBudget: 0 }], 'the form that worked is remembered');
  assert.deepEqual(by('chatgpt').map((c) => [c.body.reasoning_effort || null, !!c.body.response_format]), [[null, false]], 'for ChatGPT too');
});

test('ChatGPT reads with little thinking by default, the quick model first, and OPENAI_VISION_EFFORT changes or drops the setting', async () => {
  const good = sheet([line(1, 'Aspirin', '75', '0-1-0', 30)]);
  answer.gemini = () => geminiSays(good);
  answer.chatgpt = () => chatgptSays(good);
  await vision.scanPrescription({ image: PHOTO });
  assert.deepEqual(by('chatgpt').map((c) => [c.body.model, c.body.reasoning_effort]), [['gpt-6-luna', 'low']]);
  for (const [setting, sent] of [['high', 'high'], ['default', undefined]]) {
    models.forget();
    calls = [];
    process.env.OPENAI_VISION_EFFORT = setting;
    try { await vision.scanPrescription({ image: PHOTO }); } finally { delete process.env.OPENAI_VISION_EFFORT; }
    assert.equal(by('chatgpt')[0].body.reasoning_effort, sent, `OPENAI_VISION_EFFORT=${setting}`);
  }
});

test('when both readers are asked, the slower one is waited for only a short while after the first has answered', async () => {
  const good = sheet([line(1, 'Aspirin', '75', '0-1-0', 30)]);
  process.env.VISION_GRACE_MS = '120';
  answer.gemini = () => geminiSays(good);
  answer.chatgpt = () => new Promise((resolve) => setTimeout(() => resolve(chatgptSays(good)), 900));
  try {
    const began = Date.now();
    const r = await vision.scanPrescription({ image: PHOTO });
    assert.ok(Date.now() - began < 700, 'the nurse is not kept waiting for the slower reader');
    assert.equal(r.readers, 1);
    assert.match(JSON.stringify(r.steps), /not waited for: the other reader had answered/);
    assert.ok(r.review.every((v) => v.score < 85 && /Read by one reader/.test(v.reasons.join(' '))), 'one reader alone is never scored Clear: there was no second reading to compare it with');
  } finally { delete process.env.VISION_GRACE_MS; }
});

test('a model that takes no photos, is busy or is out of quota is passed over for the next name on the list', async () => {
  const good = sheet([line(1, 'Aspirin', '75', '0-1-0', 30)]);
  process.env.VISION_SECOND_OPINION = 'never';
  for (const [status, message] of [[400, 'image_url is only supported by certain models'], [503, 'The model is overloaded'], [429, 'Quota exceeded for this model']]) {
    models.forget();
    calls = [];
    answer.gemini = (call) => (call.url.includes('gemini-flash-latest') ? json({ error: { message } }, status) : geminiSays(good));
    const r = await vision.scanPrescription({ image: PHOTO });
    assert.equal(r.mode, 'live', `after a ${status}`);
    assert.equal(by('gemini').length, 2, `a ${status} costs one request, then the next model is asked`);
  }
});

test('a wrong key is one refused request for each reader, not a storm of retries, and the key is in no message', async () => {
  answer.gemini = () => json({ error: { message: 'API key not valid. Please pass a valid API key.' } }, 403);
  answer.chatgpt = () => json({ error: { message: 'Incorrect API key provided' } }, 401);
  const r = await vision.scanPrescription({ image: PHOTO });
  assert.equal(calls.length, 2);
  assert.equal(r.mode, 'unread');
  assert.deepEqual(r.items, []);
  assert.doesNotMatch(JSON.stringify(r), /test-gemini-key|test-openai-key/);
});

test('slow readers are given up on in time, and a real photo is then unread, never a sample', async () => {
  answer.gemini = (call, init) => never(init);
  answer.chatgpt = (call, init) => never(init);
  const t0 = Date.now();
  const r = await vision.scanPrescription({ image: PHOTO });
  assert.ok(Date.now() - t0 < 2500, 'the whole job has a time limit');
  assert.equal(r.mode, 'unread');
  assert.equal(r.provider, 'none');
  assert.deepEqual(r.items, []);
  assert.ok(r.steps.every((s) => !s.ok && /no answer in time|no time left/.test(s.error)));
  // Asked for a named sample (the sample buttons), the sample is used and says so.
  const named = await vision.scanPrescription({ image: PHOTO, fixture: 'cardiology' });
  assert.equal(named.mode, 'fixture');
});

test('with live reading switched off no request leaves the server', async () => {
  process.env.LLM_LIVE = 'off';
  const r = await vision.scanPrescription({ image: PHOTO, fixture: 'handwritten' });
  assert.equal(calls.length, 0);
  assert.equal(r.mode, 'fixture');
  assert.equal(vision.canRead(), false);
  delete process.env.LLM_LIVE;
  assert.equal(vision.canRead(), true);
});

test('the reader can say a photo is something else, and the sheet is then stopped with where it belongs', async () => {
  answer.gemini = () => geminiSays({ kind: 'medicine_pack', quality: { problems: ['glare'], note: null }, transcript: [], header: {}, items: [], notes: {} });
  answer.chatgpt = () => chatgptSays({ kind: 'medicine_pack', quality: { problems: [], note: null }, transcript: [], header: {}, items: [], notes: {} });
  const r = await vision.scanPrescription({ image: PHOTO });
  assert.equal(r.kind, 'medicine_pack');
  assert.deepEqual(r.items, []);
  assert.deepEqual(r.warnings.map((w) => `${w.level}:${w.code}`), ['stop:wrong_kind', 'warn:glare']);
  assert.match(r.warnings[1].text, /Turn the page away from the light/);
});

test('nothing a reader says is taken further than the photo: no time, dose or day is made up for it', async () => {
  const bare = { no: 1, raw_text: 'Tab Azithromycin 500 x 3 days', drug_name: 'Azithromycin', form: 'tablet', strength: '500', unit: null, frequency_code: null, meal_timing: null, duration_days: 3, is_sos_prn: false, confidence: 0.9, unclear: [] };
  const noDays = { no: 2, raw_text: 'Tab Pantoprazole 40 mg 1-0-0', drug_name: 'Pantoprazole', form: 'tablet', strength: '40', unit: 'mg', frequency_code: '1-0-0', meal_timing: 'before', duration_days: null, is_sos_prn: false, confidence: 0.9, unclear: [] };
  answer.gemini = () => geminiSays(sheet([bare, noDays]));
  answer.chatgpt = () => chatgptSays(sheet([bare, noDays]));
  const r = await vision.scanPrescription({ image: PHOTO });
  assert.equal(r.items[0].frequency_code, vision.NO_TIMES);
  assert.equal(r.items[0].unit, '');
  assert.equal(r.items[1].duration_days, null);
  assert.ok(r.review[0].unclear.includes('frequency_code') && r.review[0].unclear.includes('strength'));
  assert.ok(r.review[1].unclear.includes('duration_days'));
  assert.notEqual(r.review[0].band, 'clear', 'two readers agreeing on a line with no times still leaves it to the nurse');
});

test('Sarvam reads the text first when its key is set: a hint for the readers and support for the score', async () => {
  process.env.SARVAM_API_KEY = 'test-sarvam-key';
  answer.sarvam = (call) => {
    if (call.url.endsWith('/job/parse')) return json({ job_id: 'job 1', status: 'pending' });
    if (call.url.endsWith('/status')) return json({ status: 'completed' });
    return json({ pages: [{ blocks: [{ text: 'Tab. Aspirin 75 mg 0-1-0', reading_order: 2 }, { text: 'Viswasa Hospital', reading_order: 1 }] }] });
  };
  answer.gemini = () => geminiSays(sheet([line(1, 'Aspirin', '75', '0-1-0', 30, 0.8)]));
  answer.chatgpt = (call, init) => never(init);
  const r = await vision.scanPrescription({ image: PHOTO, language: 'te-IN' });
  assert.equal(r.provider, 'sarvam-ocr+gemini');
  assert.equal(by('sarvam')[0].headers['api-subscription-key'], 'test-sarvam-key');
  assert.match(by('sarvam')[1].url, /job%201\/status$/, 'the job id is escaped in the address');
  assert.match(by('gemini')[0].body.contents[0].parts.at(-1).text, /the photo is the truth\):\nViswasa Hospital\nTab\. Aspirin 75 mg 0-1-0\n\nRead this prescription sheet\./, 'the text is in reading order and marked as a hint');
  assert.equal(r.review[0].score, 84, 'OCR support lifts the score inside its band, never into clear');

  // Sarvam failing leaves the readers working; no model answering leaves the OCR text read by rule.
  calls = [];
  answer.sarvam = () => json({ error: 'down' }, 500);
  const noOcr = await vision.scanPrescription({ image: PHOTO });
  assert.equal(noOcr.provider, 'gemini');
  assert.equal(noOcr.steps.find((s) => s.stage === 'sarvam-ocr').ok, false);
  answer.sarvam = (call) => (call.url.endsWith('/job/parse') ? json({ job_id: 'j2', status: 'completed' }) : json({ pages: [{ blocks: [{ text: 'Tab. Aspirin 75 mg 0-1-0 x 30 days' }] }] }));
  answer.gemini = () => json({ error: { message: 'overloaded' } }, 503);
  answer.chatgpt = () => json({ error: { message: 'overloaded' } }, 503);
  const rules = await vision.scanPrescription({ image: PHOTO });
  assert.equal(rules.provider, 'sarvam-ocr+rules');
  assert.equal(rules.items[0].drug_name, 'Aspirin');
  assert.equal(rules.items[0].needs_review, true);
  delete process.env.SARVAM_API_KEY;
});

const packOf = (more = {}) => ({ kind: 'medicine_pack', quality: { problems: [], note: null }, transcript: [], packs: [{ pack_type: 'strip', side: 'back', brand: 'Telvas H 40/12.5',
  composition: [{ name: 'Telmisartan', strength: '40', unit: 'mg' }, { name: 'Hydrochlorothiazide', strength: '12.5', unit: 'mg' }], likely: null, batch: 'SPH261295', mfg: 'AUG.2026', expiry: 'JUL.2028',
  units_total: null, units_left: null, hand_notes: null, partial: false, readable: true, confidence: 0.94, note: null, ...more }] });

test('a pack goes to one reader, and to the second only when the first was unsure', async () => {
  answer.gemini = () => geminiSays(packOf());
  answer.chatgpt = () => chatgptSays(packOf());
  const sure = await vision.readPack({ image: PHOTO });
  assert.equal(sure.mode, 'live');
  assert.equal(by('chatgpt').length, 0, 'a clear pack is read once');
  assert.equal(sure.packs[0].brand, 'Telvas H 40/12.5');
  assert.deepEqual(sure.packs[0].expiry, { month: 7, year: 2028 });
  assert.match(by('gemini')[0].body.contents[0].parts.at(-1).text, /Read the medicine pack or packs/);

  // A torn pack: the first reader saw part of the name, the second read all of it. The fuller
  // reading leads, and a part of a name is neither proof nor a clash.
  calls = [];
  answer.gemini = () => geminiSays(packOf({ partial: true, confidence: 0.6, brand: 'Telv', composition: [] }));
  const torn = await vision.readPack({ image: PHOTO });
  assert.equal(by('chatgpt').length, 1, 'a torn or unsure pack gets a second opinion');
  assert.equal(torn.provider, 'gemini+chatgpt');
  assert.equal(torn.packs[0].brand, 'Telvas H 40/12.5');
  assert.equal(torn.packs[0].facts.agree, undefined);

  // Two readers reading two different names: the pack is hard to read, and says why.
  calls = [];
  answer.gemini = () => geminiSays(packOf({ confidence: 0.7 }));
  answer.chatgpt = () => chatgptSays(packOf({ brand: 'Telma 80', composition: [{ name: 'Telmisartan', strength: '80', unit: 'mg' }] }));
  const clash = await vision.readPack({ image: PHOTO });
  assert.equal(clash.packs[0].facts.agree, false);
  const checked = vision.checkPack(clash.packs[0], [{ medicine: 'Telvas H', dose: '40/12.5 mg' }], '2026-12-18', clash.packs[0].facts);
  assert.equal(checked.band, 'hard');
  assert.match(checked.reasons.join(' '), /read the name differently/);
  answer.chatgpt = () => chatgptSays(packOf());

  // Both readers failing: unread for a real photo.
  calls = [];
  answer.gemini = () => json({ error: { message: 'x' } }, 500);
  answer.chatgpt = () => json({ error: { message: 'x' } }, 500);
  const none = await vision.readPack({ image: PHOTO });
  assert.equal(none.mode, 'unread');
  assert.deepEqual(none.packs, []);
});

test('VISION_FIRST and VISION_SECOND_OPINION change who is asked', async () => {
  answer.gemini = () => geminiSays(packOf());
  answer.chatgpt = () => chatgptSays(packOf());
  process.env.VISION_FIRST = 'chatgpt';
  await vision.readPack({ image: PHOTO });
  assert.deepEqual(calls.map((c) => c.who), ['chatgpt']);
  calls = [];
  process.env.VISION_SECOND_OPINION = 'never';
  await vision.scanPrescription({ image: PHOTO });
  assert.equal(calls.length, 1, 'with no second opinion a sheet is read once');
});

test('a report is sent as the PDF itself, and its rows come back as printed', async () => {
  const report = { kind: 'lab_report', quality: { problems: [], note: null }, report: { lab: 'Sample Labs', title: 'Lipid profile', patient_name: 'Arjun', age: '24', sex: 'M', collected: '2026-11-16', reported: '2026-11-16', referred_by: null },
    results: [{ panel: 'Lipid Profile', test: 'Cholesterol - HDL', value: '37', unit: 'mg/dL', range: '40-60', flag: null, confidence: 0.95 }, { panel: 'Lipid Profile', test: 'Triglycerides', value: '166 H', unit: 'mg/dL', range: '0-150', flag: 'high', confidence: 0.95 }] };
  answer.gemini = () => geminiSays(report);
  const r = await vision.readReport({ file: PDF });
  assert.equal(r.mode, 'live');
  assert.equal(by('chatgpt').length, 0, 'a long report is read once');
  assert.equal(by('gemini')[0].body.contents[0].parts[0].inlineData.mimeType, 'application/pdf');
  assert.deepEqual(r.results.map((x) => [x.test, x.value, x.outside, x.markedBy]), [['Cholesterol - HDL', '37', 'low', 'range'], ['Triglycerides', '166', 'high', 'report']]);
  assert.deepEqual([r.summary.total, r.summary.outside], [2, 2]);
  assert.equal(r.header.patientName, 'Arjun');

  // Gemini down: ChatGPT is asked, and gets the PDF as a file.
  calls = [];
  answer.gemini = () => json({ error: { message: 'x' } }, 500);
  answer.chatgpt = () => chatgptSays(report);
  const second = await vision.readReport({ file: PDF });
  assert.equal(second.provider, 'chatgpt');
  const part = by('chatgpt')[0].body.messages[1].content[1];
  assert.equal(part.type, 'file');
  assert.match(part.file.file_data, /^data:application\/pdf;base64,/);
  // Something that is not a file is never sent anywhere.
  calls = [];
  const bad = await vision.readReport({ file: 'data:text/html;base64,PGI+' });
  assert.equal(calls.length, 0);
  assert.equal(bad.mode, 'unread');
});
