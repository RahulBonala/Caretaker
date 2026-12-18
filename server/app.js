'use strict';
const fs = require('fs');
const path = require('path');
const screens = require('./screens');
const express = require('express');
const store = require('./store');
const T = require('./time');
const M = require('./model');
const flow = require('./flow');
const intents = require('./intents');
const lang = require('./lang');
const { parseRx } = require('./rxparse');
const { report, measures, courseStats } = require('./report');
const H = require('./health');
const { parseReading } = require('./readingparse');
const { detect: detectLang } = require('./langdetect');
const keys = require('./adapters/keys');
const sarvam = require('./adapters/sarvam');
const llm = require('./adapters/llm');
const vision = require('./adapters/vision');
const twilio = require('./adapters/twilio');
const phoneVoice = require('./adapters/phone-voice');
const S = require('./scans');
const { lensDone } = require('./lensflow');
const sheetRoutes = require('./routes/sheets');
const lensRoutes = require('./routes/lens');
const documentRoutes = require('./routes/documents');

const VALID_SLOTS = T.SLOT_ORDER;

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  // A file is always taken as the type the server says it is, never guessed from its bytes: a report
  // or a photo someone uploaded can then never run as a page.
  app.use((req, res, next) => { res.setHeader('X-Content-Type-Options', 'nosniff'); next(); });
  // Photos and documents are larger than every other request. A photo is made small in the browser
  // first; a sheet may have four pages and a report is a PDF, so those routes take up to 4.4 MB
  // (a hosted function accepts 4.5 MB in one request).
  app.use(['/api/prescriptions/scan', '/api/documents'], express.json({ limit: '4400kb' }));
  app.use(['/api/lens/sync', '/api/lens/strip'], express.json({ limit: '2mb' }));
  app.use(express.json({ limit: '200kb' }));
  // The raw form body is kept for Twilio's signature check (see phone-voice.js).
  app.use(express.urlencoded({ extended: false, verify: (req, res, buf) => { if (req.url.startsWith('/api/twilio/')) req.rawBody = buf.toString('utf8'); } }));
  app.get(['/', '/index.html'], (req, res, next) => {
    const html = screens.homePage();
    return html ? res.type('html').send(html) : next();
  });
  app.use(express.static(path.join(__dirname, '..', 'public'), { extensions: ['html'] }));
  // Audio fallback: if a language clip is not recorded yet, serve that language's sample or English clip (never 404).
  app.get('/audio/:lang/:file', (req, res, next) => {
    const code = String(req.params.lang || '').replace(/[^a-z]/gi, '').toLowerCase();
    const file = path.basename(String(req.params.file || ''));
    const baseName = file.replace(/\.(mp4|m4a|mp3|wav|ogg)$/i, '');
    const audioRoot = path.join(__dirname, '..', 'public', 'audio');
    const candidates = [
      path.join(audioRoot, code, `${baseName}.mp4`),
      path.join(audioRoot, code, 'sample.mp4'),
      path.join(audioRoot, code, 'greeting.mp4'),
      path.join(audioRoot, 'en', `${baseName}.mp4`),
      path.join(audioRoot, 'en', 'greeting.mp4'),
    ];
    const found = candidates.find((p) => fs.existsSync(p));
    if (!found) return next();
    res.set('x-audio-fallback', 'true');
    return res.sendFile(found);
  });
  // A real address for each app screen, with that screen's title and description.
  app.get('/:screen', (req, res, next) => {
    const html = screens.screenPage(req.params.screen);
    return html ? res.type('html').send(html) : next();
  });

  // Live captions on a real call: Twilio posts what it hears while the patient is still speaking
  // (partialResultCallback, UnstableSpeechResult). Kept apart from the call record (see store.js),
  // so it never changes the flow or a dose log; registered before the state is loaded, as it needs
  // none of it. Twilio takes no TwiML here, so the answer is empty.
  app.post('/api/twilio/partial', async (req, res) => {
    const check = phoneVoice.checkRequest(req);
    if (!check.ok) {
      console.error(`twilio refused ${req.path} call=${req.query.callId || '-'}: ${check.why}`);
      return res.status(403).end();
    }
    const text = String((req.body || {}).UnstableSpeechResult || '').replace(/\s+/g, ' ').trim().slice(0, 200);
    try {
      await store.setPartial(String(req.query.callId), { seq: Number(req.query.seq) || 0, text, at: Date.now() });
    } catch (err) { console.error(`twilio partial call=${req.query.callId} not kept: ${err.message}`); }
    return res.status(204).end();
  });

  const db = () => store.get();
  // Shared mode: each /api request works on its own copy of the state, loaded fresh (see store.js).
  // A spoken line for a real call, by its own address. Before the shared store on purpose: no call
  // state is loaded, so Twilio starts playing sooner. The same words always have the same address,
  // so Twilio and the CDN may keep the sound for a year.
  app.get('/api/twilio/line/:key.mp3', async (req, res) => {
    try {
      const audio = await phoneVoice.voiceLine(req.params.key, req.query.t);
      if (!audio) return res.status(404).end();
      res.set('cache-control', 'public, max-age=31536000, s-maxage=31536000, immutable');
      res.type('audio/mpeg').send(audio);
    } catch { res.status(404).end(); }
  });
  app.use('/api', store.middleware());

  // Wraps a mutating handler: run, save, reply. Errors become 400 (or 503 for "key not set").
  // In shared mode, if another request saved first, the change runs again on the fresh state.
  // A change may run again if another instance saved first, so a handler never deletes a photo
  // or a document itself: it lists the keys in req.dropPhotos and req.dropDocs, and they are
  // deleted once the change is saved.
  const act = (fn) => async (req, res) => {
    try {
      const out = await store.change(() => { req.dropPhotos = []; req.dropDocs = []; return fn(req, db()); });
      await Promise.all([...(req.dropPhotos || []).map((key) => store.delPhoto(key)), ...(req.dropDocs || []).map((key) => store.delDoc(key))]);
      res.json(out);
    } catch (err) {
      const status = err.status || (err instanceof store.StoreConflict ? 409 : err instanceof flow.FlowError || err instanceof H.HealthError || err.userError ? 400 : 500);
      if (status === 500) console.error(err);
      res.status(status).json({ error: err.message });
    }
  };
  const bad = (msg) => Object.assign(new Error(msg), { userError: true });

  app.get('/healthz', (req, res) => res.json({ ok: true }));

  // Which recorded fallback clips exist, so the browser only asks for files that are there.
  // Supports .mp4, .m4a, .mp3, .wav and .ogg voiceover files in public/audio/{code}/.
  const AUDIO_RE = /\.(mp4|m4a|mp3|wav|ogg)$/i;
  const audioClips = () => {
    const out = {};
    for (const code of lang.codes()) {
      const dir = path.join(__dirname, '..', 'public', 'audio', code);
      try {
        const files = fs.readdirSync(dir).filter((f) => AUDIO_RE.test(f)).sort();
        const ids = files.map((f) => f.replace(AUDIO_RE, ''));
        out[code] = [...new Set([...files, ...ids])];
      } catch {
        out[code] = [];
      }
    }
    return out;
  };
  app.get('/api/config', (req, res) => res.json({ keys: keys.status(), twilioApiKey: keys.twilioApiKeyState(), langs: lang.publicInfo(), audio: audioClips(), slots: VALID_SLOTS, slotTimes: T.SLOT_TIMES,
    maxRings: flow.MAX_RINGS, retryMinutes: flow.RETRY_MINUTES, voice: { mode: keys.voiceMode() }, deskPhone: keys.deskPhone(),
    storage: { mode: store.SHARED ? 'shared' : 'ephemeral', shared: store.SHARED, ephemeral: !store.SHARED } }));
  app.get('/api/clock', (req, res) => res.json({ clock: db().clock, date: T.dateOf(db().clock), time: T.timeOf(db().clock), realTime: !!db().realTime }));

  // ---- patients and prescriptions
  const RX_STATUS_ORDER = { active: 0, draft_unverified: 1, listed: 2, converted: 3, cancelled: 4 };
  function patientView(d, p) {
    const rxs = d.prescriptions
      .filter((r) => r.patientId === p.id)
      .sort((a, b) => (RX_STATUS_ORDER[a.status || (a.verified ? 'active' : 'draft_unverified')] ?? 1)
        - (RX_STATUS_ORDER[b.status || (b.verified ? 'active' : 'draft_unverified')] ?? 1));
    const next = flow.nextSlotFor(d, p.id);
    const rep = report(d, p.id);
    const latestQuote = rep && rep.quotes && rep.quotes[0] ? rep.quotes[0] : null;
    return { ...p, prescriptions: rxs.map((rx) => courseStats(d, rx)), nextDue: next ? next.due : null,
      openFlags: d.flags.filter((f) => f.patientId === p.id && f.status === 'open').length,
      activeCall: flow.activeCall(d, p.id) ? flow.activeCall(d, p.id).id : null,
      latestQuote };
  }
  app.get('/api/patients', (req, res) => res.json(db().patients.map((p) => patientView(db(), p))));
  app.get('/api/patients/:id', (req, res) => {
    const p = M.patient(db(), req.params.id);
    return p ? res.json(patientView(db(), p)) : res.status(404).json({ error: 'Patient not found' });
  });
  // Typed words are kept as words, at a length a screen can show.
  const text = (v, max) => String(v === null || v === undefined || typeof v === 'object' ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
  app.post('/api/patients', act((req, d) => {
    const b = req.body || {};
    const name = text(b.name, 80);
    if (!name) throw bad('Name is required');
    if (!lang.codes().includes(b.lang)) throw bad('Choose a language');
    const consent = b.consent || {};
    if (!consent.calls || !consent.stopInfo) throw bad('Both consent boxes must be ticked');
    const recordedBy = text(consent.recordedBy, 60);
    if (!recordedBy) throw bad('Enter the name of the nurse recording consent');
    const age = Math.round(Number(b.age));
    const family = b.family && typeof b.family === 'object' ? b.family : {};
    const p = {
      id: M.nextId(d, 'pat'), name, age: age > 0 && age <= 120 ? age : null, lang: b.lang,
      phoneType: b.phoneType === 'smart' ? 'smart' : 'keypad', phone: text(b.phone, 24),
      notes: text(b.notes, 400), shareWithFamily: !!b.shareWithFamily,
      family: { name: text(family.name, 60), relation: text(family.relation, 40), phone: text(family.phone, 24), note: '' },
      consent: { calls: true, stopInfo: true, language: b.lang, recordedBy, at: d.clock },
      verified: false, callsStopped: false, createdAt: d.clock,
    };
    d.patients.push(p);
    return p;
  }));
  function syncPatientLanguage(d, p, newLang) {
    p.lang = newLang;
    p.langChangedAt = d.clock;
    if (p.consent) p.consent.language = newLang;
    const L = lang.get(newLang);
    const first = p.name.split(' ')[0];
    const takenSample = (L.samples && L.samples[0]) || (L.keywords && L.keywords.taken && L.keywords.taken[0]) || 'Yes, I took it';
    const yesSample = (L.keywords && L.keywords.yes && L.keywords.yes[0]) || 'Yes';

    for (const c of d.calls.filter((x) => x.patientId === p.id)) {
      c.lang = newLang;
      const s = M.slot(d, c.slotId);
      const rx = s ? M.rxOf(d, s.prescriptionId) : null;
      const baseAt = (c.pendingTaken && c.pendingTaken.at) || c.endedAt || c.startedAt || d.clock;
      const rebuildLine = (item) => {
        if (!item || !item.lineId) return;
        const minMatch = item.en && /(\d+)\s+minutes?\b/.exec(item.en);
        const vars = {
          name: first,
          slot: s ? s.slot : 'breakfast',
          n: s ? s.day : 1,
          total: rx ? rx.days : 5,
          // The moment a line was about, kept on the line; older lines use the call's own time.
          at: item.timeAt || baseAt,
          ref: item.timeRef,
          minutes: minMatch ? Number(minMatch[1]) : 30,
          medicine: rx ? rx.medicine : '',
          hospital: M.hospitalFor(p, rx),
          day: item.en && /tomorrow/.test(item.en) ? lang.script.days.tomorrow : lang.script.days.today,
          ...(flow.tabletVars(rx) || {}),
          count: rx ? Number(rx.tablets) || 1 : 1,
        };
        const fresh = lang.line(newLang, item.lineId, vars);
        item.text = fresh.text;
        item.en = fresh.en;
        item.lang = fresh.lang;
      };
      if (Array.isArray(c.transcript)) {
        for (const t of c.transcript) {
          if (t.who === 'bot') rebuildLine(t);
          else if (t.who === 'patient' && t.via !== 'key' && t.via !== 'silence') {
            if (t.intent === 'taken') { t.text = takenSample; t.heard = takenSample; }
            else if (t.intent === 'yes') { t.text = yesSample; t.heard = yesSample; }
          }
        }
      }
      if (c.turn && Array.isArray(c.turn.say)) {
        for (const l of c.turn.say) rebuildLine(l);
      }
    }

    for (const l of d.doseLogs.filter((x) => x.patientId === p.id && x.via !== 'key')) {
      l.words = takenSample;
      l.confirmWords = yesSample;
    }
    for (const m of d.misheard.filter((x) => x.patientId === p.id)) {
      m.lang = newLang;
      if (newLang === 'en' && /[^\x00-\x7F]/.test(m.text || '')) m.text = 'uh... hello';
    }
  }

  app.patch('/api/patients/:id', act((req, d) => {
    const p = M.patient(d, req.params.id);
    if (!p) throw bad('Patient not found');
    if (typeof req.body.shareWithFamily === 'boolean') p.shareWithFamily = req.body.shareWithFamily;
    if (req.body.phoneType !== undefined) {
      if (!['smart', 'keypad'].includes(req.body.phoneType)) throw bad('Phone type is smart or keypad');
      p.phoneType = req.body.phoneType;
    }
    if (req.body.lang !== undefined) {
      if (!lang.codes().includes(req.body.lang)) throw bad('Unknown language');
      syncPatientLanguage(d, p, req.body.lang);
    }
    // The desk corrects a patient's details: each field given is cleaned the same way as when the
    // patient was registered, and a name is never emptied.
    const b = req.body;
    if (b.name !== undefined) { const name = text(b.name, 80); if (!name) throw bad('Name is required'); p.name = name; }
    if (b.age !== undefined) { const age = Math.round(Number(b.age)); p.age = age > 0 && age <= 120 ? age : null; }
    if (b.phone !== undefined) p.phone = text(b.phone, 24);
    if (b.notes !== undefined) p.notes = text(b.notes, 400);
    if (b.family && typeof b.family === 'object') {
      p.family = { ...(p.family || {}), name: text(b.family.name, 60), relation: text(b.family.relation, 40), phone: text(b.family.phone, 24) };
    }
    return p;
  }));

  // The nurse's tablet count settings: tablets given for the course (null: the full course), and
  // whether the next call asks for a count, whatever day of the course it is.
  app.patch('/api/prescriptions/:id', act((req, d) => {
    const rx = M.rxOf(d, req.params.id);
    if (!rx) throw Object.assign(new Error('Prescription not found'), { status: 404 });
    const b = req.body || {};
    if (b.tabletsGiven !== undefined) {
      if (b.tabletsGiven === null || b.tabletsGiven === '') delete rx.dispensed;
      else {
        const n = Number(b.tabletsGiven);
        if (!Number.isInteger(n) || n < 1 || n > 1000) throw bad('Tablets given is a whole number from 1 to 1000');
        rx.dispensed = n;
      }
    }
    if (b.countNext !== undefined) {
      if (typeof b.countNext !== 'boolean') throw bad('countNext is true or false');
      if (b.countNext) rx.countAsk = 'next';
      else delete rx.countAsk;
    }
    return courseStats(d, rx);
  }));
  app.get('/api/prescriptions', (req, res) => {
    const list = db().prescriptions.filter((r) => !req.query.patientId || r.patientId === req.query.patientId);
    res.json(list);
  });
  app.post('/api/prescriptions', act((req, d) => {
    const b = req.body || {};
    const p = M.patient(d, b.patientId);
    if (!p) throw bad('Patient not found');
    const medicine = String(b.medicine || '').trim();
    const slots = (Array.isArray(b.slots) ? b.slots : []).filter((s) => VALID_SLOTS.includes(s));
    const days = Math.round(Number(b.days));
    if (!medicine) throw bad('Medicine is required');
    if (!slots.length) throw bad('Choose at least one meal slot');
    if (!(days >= 1 && days <= 365)) throw bad('Days must be between 1 and 365');
    const dose = String(b.dose || '').trim();
    const risk = vision.checkHighRisk(medicine, `${medicine} ${dose}`, dose.split(/\s+/)[0] || '', dose.split(/\s+/)[1] || 'mg');
    const rx = { id: M.nextId(d, 'rx'), patientId: p.id, medicine, dose, slots, days,
      relation: b.relation === 'before' ? 'before' : 'after', startDate: T.dateOf(d.clock),
      verified: false, status: 'draft_unverified',
      highRiskFlag: risk.high_risk_flag, highRiskReason: risk.high_risk_reason, needsReview: risk.high_risk_flag,
      createdAt: d.clock };
    d.prescriptions.push(rx);
    return rx;
  }));
  // Reading a prescription sheet from a photo: see routes/sheets.js.
  sheetRoutes(app, { act, bad, db });
  // Cancel a prescription and wipe all future pending or postponed dose slots.
  app.post('/api/prescriptions/:id/cancel', act((req, d) => {
    const rx = M.rxOf(d, req.params.id);
    if (!rx) throw Object.assign(new Error('Prescription not found'), { status: 404 });
    rx.status = 'cancelled';
    rx.verified = false;
    rx.cancelledAt = d.clock;
    rx.cancelledBy = String((req.body && req.body.by) || 'Nurse on duty');
    let wipedSlots = 0;
    for (const s of d.slots) {
      if (s.prescriptionId === rx.id && (s.status === 'pending' || s.status === 'postponed')) {
        s.status = 'cancelled';
        delete s.callBack;
        wipedSlots += 1;
      }
    }
    S.retireScan(d, req, rx);
    return { ...courseStats(d, rx), id: rx.id, status: 'cancelled', cancelledAt: rx.cancelledAt, wipedSlots, prescription: rx };
  }));
  // Convert/clone an existing prescription into a new draft_unverified prescription requiring nurse confirmation.
  app.post('/api/prescriptions/:id/convert', act((req, d) => {
    const rx = M.rxOf(d, req.params.id);
    if (!rx) throw Object.assign(new Error('Prescription not found'), { status: 404 });
    const b = req.body || {};
    const slots = Array.isArray(b.slots) ? b.slots.filter((s) => VALID_SLOTS.includes(s)) : [...rx.slots];
    if (!slots.length) throw bad('Choose at least one meal slot');
    const days = b.days !== undefined ? Math.round(Number(b.days)) : rx.days;
    if (!(days >= 1 && days <= 365)) throw bad('Days must be between 1 and 365');
    const medicine = String(b.medicine || rx.medicine || '').trim();
    if (!medicine) throw bad('Medicine is required');
    const dose = String(b.dose !== undefined ? b.dose : (rx.dose || '')).trim();
    const risk = vision.checkHighRisk(medicine, `${medicine} ${dose}`, dose.split(/\s+/)[0] || '', dose.split(/\s+/)[1] || 'mg');
    const draft = {
      id: M.nextId(d, 'rx'),
      patientId: rx.patientId,
      medicine,
      dose,
      slots,
      days,
      relation: b.relation === 'before' ? 'before' : (b.relation === 'after' ? 'after' : (rx.relation || 'after')),
      tablets: Number(b.tablets || rx.tablets) || 1,
      tablet: b.medicine && b.medicine !== rx.medicine ? null : (rx.tablet || null),
      startDate: T.dateOf(d.clock),
      verified: false,
      status: 'draft_unverified',
      convertedFrom: rx.id,
      highRiskFlag: risk.high_risk_flag,
      highRiskReason: risk.high_risk_reason,
      needsReview: true,
      createdAt: d.clock,
    };
    d.prescriptions.push(draft);
    return { ...draft, prescription: draft };
  }));
  // Which language is this text in? Used by "detect from voice" on the desk and in the patient app.
  app.post('/api/detect-language', (req, res) => {
    const r = detectLang((req.body || {}).text || '');
    res.json(r ? { ...r, name: lang.get(r.lang).name, nativeName: lang.get(r.lang).nativeName } : { lang: null });
  });
  app.post('/api/parse-rx', (req, res) => {
    const text = (req.body || {}).text;
    const parsed = parseRx(text);
    const item = vision.parseMedicationLine(text);
    res.json({ ...parsed, vision: item });
  });
  app.post('/api/triage/severity', (req, res) => res.json(intents.classifySeverity(req.body || {}, { lang: (req.body || {}).lang })));

  // Only verified patients and verified prescriptions get slots. Accepts patientId or prescriptionId.
  // One medicine (or, with a patient's id, all of that patient's) confirmed by a nurse. body is
  // what the nurse sent for it: who, corrections, the tick, and for something put on whether the
  // patient wants reminders.
  function verifyOne(req, d, id, body = {}) {
    const byRx = M.rxOf(d, id);
    const p = byRx ? M.patient(d, byRx.patientId) : M.patient(d, id);
    if (!p) throw bad('Patient not found');
    if (!p.consent || !p.consent.calls || !p.consent.stopInfo) throw bad('Consent is not recorded for this patient');
    const rxs = byRx ? [byRx] : d.prescriptions.filter((r) => r.patientId === p.id && r.status !== 'cancelled');
    if (!rxs.length) throw bad('Add a prescription before verifying');
    const nurse = String(body.nurse || 'Nurse on duty');
    // A nurse may correct a draft against the sheet while checking it. Every change is kept.
    const edits = byRx && body.edits;
    if (edits && typeof edits === 'object' && (!byRx.verified || byRx.status === 'draft_unverified')) {
      const next = {};
      if (edits.medicine !== undefined) { next.medicine = String(edits.medicine).trim(); if (!next.medicine) throw bad('Enter the medicine name'); }
      if (edits.dose !== undefined) next.dose = String(edits.dose).trim();
      if (edits.slots !== undefined) {
        next.slots = VALID_SLOTS.filter((x) => Array.isArray(edits.slots) && edits.slots.includes(x));
        if (!next.slots.length) throw bad('Choose at least one meal slot');
      }
      if (edits.days !== undefined) {
        next.days = Math.round(Number(edits.days));
        if (!(next.days >= 1 && next.days <= 365)) throw bad('Days must be from 1 to 365');
      }
      if (edits.relation !== undefined) next.relation = edits.relation === 'before' ? 'before' : 'after';
      for (const [field, to] of Object.entries(next)) {
        // Days the sheet did not give were never a value: entering them is a change from nothing.
        const from = field === 'days' && byRx.daysNeeded ? null : byRx[field] ?? null;
        if (JSON.stringify(from) === JSON.stringify(to)) continue;
        (byRx.audit = byRx.audit || []).push({ at: d.clock, by: nurse, field, from, to });
        byRx[field] = to;
      }
      if (next.days !== undefined) byRx.daysNeeded = false;
    }
    // A scanned line that was hard to read, or a high-risk medicine, starts calls only after the
    // nurse says it was checked against the photo. This is the human in the loop, kept by the server.
    // So does every line of a sheet a patient photographed at home: nobody at the hospital has seen
    // that paper, and its reading came back through the patient's own phone.
    const mustCheck = (rx) => !!rx.scanId && rx.status === 'draft_unverified' && ((rx.unclear || []).length > 0 || rx.highRiskFlag || S.FROM_PATIENT.includes(rx.source)
      || (rx.confidence !== null && rx.confidence !== undefined && Number(rx.confidence) < 0.85));
    const acked = body.ack === true;
    const fresh = rxs.filter((rx) => !rx.verified || rx.status === 'draft_unverified');
    // Something put on the skin or hair gets reminders only if the patient wants them. With
    // remind false it is checked and listed for the patient, and nothing is called for it.
    // It still needs the nurse's tick where the line was hard to read: it is shown to the patient.
    const listed = fresh.filter((rx) => rx.optional && body.remind === false);
    const starting = fresh.filter((rx) => !listed.includes(rx));
    // A line read with no time of day has no slots: the nurse chooses them, the app never guesses.
    const noTimes = starting.find((rx) => !(rx.slots || []).length);
    if (noTimes) throw bad(`Choose the times of day for ${noTimes.medicine} first: the sheet does not say them`);
    const noDays = starting.find((rx) => rx.daysNeeded);
    if (noDays) throw bad(`Enter the number of days for ${noDays.medicine} first: the sheet does not say`);
    if (fresh.some((rx) => mustCheck(rx)) && !acked) throw bad('Tick each unclear or high-risk line as checked against the photo first');
    // A doubt about the whole sheet (another person's name on it, an old date) is settled once, by a nurse.
    const sheets = [...new Set(fresh.map((rx) => rx.scanId).filter(Boolean))].map((id) => S.scanOf(d, id)).filter(Boolean);
    const doubted = sheets.filter((scan) => (scan.warnings || []).some((w) => w.level === 'stop') && !scan.confirmed);
    if (doubted.length && body.ackSheet !== true) throw bad(`${doubted[0].warnings.find((w) => w.level === 'stop').text} Tick the box to say you checked this.`);
    for (const scan of doubted) scan.confirmed = { by: nurse, at: d.clock };
    for (const rx of fresh) if (mustCheck(rx)) rx.checked = { by: nurse, at: d.clock, fields: rx.unclear || [], highRisk: !!rx.highRiskFlag };
    for (const rx of listed) {
      Object.assign(rx, { verified: true, status: 'listed', remind: false, verifiedAt: d.clock, verifiedBy: nurse, needsReview: false });
      S.retireScan(d, req, rx);
    }
    // The hospital on the newest checked sheet becomes the patient's hospital; each medicine keeps
    // the hospital of its own sheet, and that is the name its calls use (see M.hospitalFor).
    const named = starting.filter((rx) => rx.hospital).pop();
    if (named) Object.assign(p, { hospital: named.hospital, hospitalLatin: named.hospitalLatin || null, hospitalFrom: named.scanId || null });
    p.verified = true;
    p.verifiedAt = d.clock;
    p.verifiedBy = nurse;
    for (const rx of starting) {
      rx.verified = true;
      rx.status = 'active';
      if (rx.optional) rx.remind = true;
      rx.verifiedAt = d.clock;
      rx.verifiedBy = nurse;
      rx.needsReview = false;
      if (rx.convertedFrom) {
        const prev = M.rxOf(d, rx.convertedFrom);
        if (prev && prev.id !== rx.id) {
          prev.status = 'converted';
          for (const s of d.slots) {
            if (s.prescriptionId === prev.id && (s.status === 'pending' || s.status === 'postponed')) {
              s.status = 'cancelled';
              delete s.callBack;
            }
          }
        }
      }
      startCourse(d, rx);
      S.retireScan(d, req, rx);
    }
    const view = patientView(d, p);
    return byRx ? { ...view, prescription: byRx, status: byRx.status } : view;
  }
  // The dose times of a course that starts now. A course confirmed after today's last dose time
  // starts tomorrow, and dose times already past on the first day are not called. On the real-time
  // clock one thing differs: a dose time that passed in the last few hours is still today's, so a
  // patient registered in the evening can be asked about tonight's dose, not tomorrow morning's.
  const LATE_FIRST_MINUTES = 240;
  function startCourse(d, rx) {
    const late = d.realTime ? T.addMinutes(d.clock, -LATE_FIRST_MINUTES) : d.clock;
    const times = T.SLOT_ORDER.filter((x) => (rx.slots || []).includes(x)).map((x) => T.at(rx.startDate, T.SLOT_TIMES[x]));
    if (times.length && times[times.length - 1] < late && rx.startDate === T.dateOf(d.clock)) rx.startDate = T.addDays(rx.startDate, 1);
    M.generateSlots(d, rx);
    const past = d.slots.filter((x) => x.prescriptionId === rx.id && x.status === 'pending' && x.due < d.clock).sort((a, b) => a.due.localeCompare(b.due));
    const keep = d.realTime && past.length && past[past.length - 1].due >= late ? past[past.length - 1] : null;
    for (const x of past) if (x !== keep) x.status = 'cancelled';
  }
  app.post('/api/verify/:id', act((req, d) => verifyOne(req, d, req.params.id, req.body || {})));
  // A whole sheet confirmed in one request: every id with its own corrections, one tick for the
  // lines that needed a second look, one answer about reminders for the things that are put on.
  // All of it happens or none of it does, so the board never shows a sheet half confirmed.
  app.post('/api/verify-many', act((req, d) => {
    const b = req.body || {};
    const ids = (Array.isArray(b.ids) ? b.ids : []).map(String).filter((id, n, all) => all.indexOf(id) === n).slice(0, 40);
    if (!ids.length) throw bad('Nothing to confirm');
    const edits = b.edits && typeof b.edits === 'object' ? b.edits : {};
    const bodyFor = (id) => ({ nurse: b.nurse, edits: edits[id], ack: b.ack === true, ackSheet: b.ackSheet === true, remind: b.remind });
    // First on a copy: a line that cannot be confirmed (no times chosen, a tick missing) stops the
    // whole sheet here, before anything real has changed.
    const trial = structuredClone(d);
    const quiet = { dropPhotos: [], dropDocs: [] };
    for (const id of ids) {
      if (!M.rxOf(trial, id)) throw bad('Prescription not found');
      verifyOne(quiet, trial, id, bodyFor(id));
    }
    let view = null;
    for (const id of ids) view = verifyOne(req, d, id, bodyFor(id));
    return { ...view, confirmed: ids.length };
  }));
  // Reminders for something put on the skin or hair, switched on or off after the nurse has
  // checked it: by the nurse, or by the patient on their own phone. It is the patient's choice,
  // and it changes no medicine: only whether Care Taker calls about it.
  app.post('/api/prescriptions/:id/reminders', act((req, d) => {
    const rx = M.rxOf(d, req.params.id);
    if (!rx) throw bad('Prescription not found');
    if (!rx.optional || !rx.verified || !['active', 'listed'].includes(rx.status)) throw bad('Reminders can be switched only for something put on that a nurse has checked');
    const on = !!(req.body && req.body.on === true);
    const by = String((req.body && req.body.by) || 'Patient').slice(0, 60);
    if (on === (rx.status === 'active')) return { prescription: rx, status: rx.status };
    (rx.audit = rx.audit || []).push({ at: d.clock, by, field: 'reminders', from: !on, to: on });
    if (on) {
      if (!(rx.slots || []).length) throw bad('Choose the times of day first');
      Object.assign(rx, { status: 'active', remind: true });
      if (!d.slots.some((x) => x.prescriptionId === rx.id)) { rx.startDate = T.dateOf(d.clock); startCourse(d, rx); }
      else for (const x of d.slots) if (x.prescriptionId === rx.id && x.status === 'cancelled' && x.offByChoice && x.due >= d.clock) { x.status = 'pending'; delete x.offByChoice; }
    } else {
      Object.assign(rx, { status: 'listed', remind: false });
      for (const x of d.slots) if (x.prescriptionId === rx.id && ['pending', 'postponed'].includes(x.status)) { x.status = 'cancelled'; x.offByChoice = true; delete x.callBack; }
    }
    return { prescription: rx, status: rx.status };
  }));

  // ---- slots and calls
  app.get('/api/slots', (req, res) => {
    let list = db().slots;
    if (req.query.patientId) list = list.filter((s) => s.patientId === req.query.patientId);
    if (req.query.date) list = list.filter((s) => s.date === req.query.date);
    res.json(list);
  });
  app.post('/api/slots/next', act((req, d) => flow.startNext(d, (req.body || {}).patientId)));

  app.get('/api/calls', async (req, res) => {
    let list = db().calls;
    if (req.query.patientId) list = list.filter((c) => c.patientId === req.query.patientId);
    if (req.query.active) list = list.filter((c) => c.status !== 'ended');
    list = [...list].reverse().slice(0, Number(req.query.limit) || 50);
    // A live real call carries what the patient is saying right now, for its current turn only.
    const live = list.filter((c) => c.via === 'twilio' && c.status !== 'ended' && c.turn);
    let now = {};
    try { now = await store.getPartials(live.map((c) => c.id)); } catch { now = {}; }
    res.json(list.map((c) => {
      const p = now[c.id];
      return p && p.text && c.status !== 'ended' && c.turn && p.seq === c.turn.seq ? { ...c, partial: { text: p.text, at: p.at, heard: !!p.heard } } : c;
    }));
  });
  const call = (d, id) => {
    const c = d.calls.find((x) => x.id === id);
    if (!c) throw bad('Call not found');
    return c;
  };
  // A real phone call is answered or declined on the phone itself, never from this page.
  const onScreen = (c) => {
    if (c.via === 'twilio') throw bad('This call is ringing a real phone. Answer or decline it on that phone.');
    return c;
  };
  app.post('/api/calls/:id/answer', act((req, d) => flow.answer(d, onScreen(call(d, req.params.id)))));
  app.post('/api/calls/:id/decline', act((req, d) => flow.decline(d, onScreen(call(d, req.params.id)), (req.body || {}).reason || 'Declined')));
  // A long reply, or one the keyword rules could not read, is also read by a language model
  // (Gemini, ChatGPT or Claude, whichever key is set). That happens before the store is changed,
  // so a slow model never holds the store; after a short wait the keyword rules decide alone.
  const readByModel = async (callId, text) => {
    if (!text || !llm.liveOn()) return null;
    const c = db().calls.find((x) => x.id === callId);
    if (!c || c.status !== 'active' || !['identity', 'consent', 'ask', 'takeNow', 'confirm', 'callbackWhen'].includes(c.stage)) return null;
    const k = intents.parse(text, { lang: c.lang });
    // At "when are you free" the model is asked only for a time the words did not give.
    if (c.stage === 'callbackWhen' && (k.minutesHeard || !['unclear', 'later'].includes(k.intent))) return null;
    const words = (k.heard || '').split(' ').filter(Boolean).length;
    if (k.intent !== 'unclear' && words < 5 && c.stage !== 'callbackWhen') return null;
    if (['unwell', 'doubleDose', 'optOut', 'wantPerson'].includes(k.intent)) return null;
    const s = M.slot(db(), c.slotId);
    const question = c.q ? lang.line('en', c.q.lineId, c.q.vars || {}).en : '';
    return llm.understand({ text, langName: lang.get(c.lang).name, question, slot: s ? s.slot : '', now: T.twelve(db().clock) }, { budgetMs: llm.LIVE_BUDGET_MS });
  };
  app.post('/api/calls/:id/reply', async (req, res, next) => {
    const b = req.body || {};
    try { req.understood = b.silence ? null : await readByModel(req.params.id, String(b.text || '')); } catch { req.understood = null; }
    next();
  }, act((req, d) => {
    const b = req.body || {};
    const c = call(d, req.params.id);
    const out = flow.reply(d, c, { text: String(b.text || ''), confidence: typeof b.confidence === 'number' ? b.confidence : undefined,
      silence: !!b.silence, live: b.live === true, via: b.via === 'typed' ? 'typed' : 'voice', understood: req.understood });
    lensDone(d, c);
    return out;
  }));
  app.post('/api/calls/:id/key', act((req, d) => flow.key(d, call(d, req.params.id), (req.body || {}).key ?? null)));
  // End on the page's phone: a simulated call hangs up here; a real call is ended through Twilio.
  // A real call is ended through Twilio first, outside the store's save, so a busy store never
  // delays or repeats it: Decline on the page stops the real phone at once.
  const endRealCall = async (req, res, next) => {
    const c = db().calls.find((x) => x.id === req.params.id);
    if (!c || c.via !== 'twilio' || c.status === 'ended') return next();
    if (!c.phone || !c.phone.sid) return res.status(400).json({ error: 'Twilio has not given this call an id yet' });
    try { await twilio.hangupCall(c.phone.sid, { answered: !!c.answered }); } catch (err) {
      return res.status(err.status || (err.userError ? 400 : 502)).json({ error: err.message });
    }
    return next();
  };
  app.post('/api/calls/:id/hangup', endRealCall, act(async (req, d) => {
    const c = call(d, req.params.id);
    if (c.via === 'twilio') {
      if (c.status === 'ended') return c;
      console.log(`twilio hangup call=${c.id} sid=${twilio.shortSid(c.phone.sid)} from=page`);
      c.phone.hungUpFromPage = new Date().toISOString();
      flow.phoneEnded(d, c, { status: c.answered ? 'completed' : 'canceled' });
      return c;
    }
    const out = flow.hangUp(d, c);
    lensDone(d, c);
    return out;
  }));

  // ---- flags, misheard, reports
  app.get('/api/flags', (req, res) => {
    let list = db().flags;
    if (req.query.status) list = list.filter((f) => f.status === req.query.status);
    if (req.query.patientId) list = list.filter((f) => f.patientId === req.query.patientId);
    // Each flag carries the medicines the patient is on, so the nurse does not have to look them up.
    const meds = (pid) => db().prescriptions.filter((r) => r.patientId === pid && r.verified && r.status !== 'cancelled' && r.status !== 'converted')
      .map((r) => `${r.medicine}${r.dose ? ` ${r.dose}` : ''}`);
    res.json(M.sortFlags(list).map((f) => ({ ...f, label: M.FLAG_LABELS[f.type], severityLabel: M.SEVERITY_LABELS[f.severity] || null,
      medicines: meds(f.patientId), patientName: (M.patient(db(), f.patientId) || {}).name })));
  });
  app.get('/api/flags/outcomes', (req, res) => res.json(M.FLAG_OUTCOMES));
  app.post('/api/flags/:id/close', act((req, d) => {
    const f = d.flags.find((x) => x.id === req.params.id);
    if (!f) throw bad('Flag not found');
    // Closing a flag records what the nurse did. "No action needed" has to say why.
    const b = req.body || {};
    const outcome = b.outcome === undefined ? 'called_patient' : String(b.outcome);
    if (!M.FLAG_OUTCOMES[outcome]) throw bad('Choose what was done before closing');
    const reason = String(b.reason || '').trim();
    if (outcome === 'no_action_needed' && !reason) throw bad('Say why no action is needed');
    f.status = 'closed';
    f.closedAt = d.clock;
    f.closedBy = String(b.nurse || 'Nurse on duty');
    f.outcome = outcome;
    f.outcomeReason = reason || null;
    f.note = String(b.note || (b.outcome === undefined ? 'Called back' : M.FLAG_OUTCOMES[outcome]));
    (f.audit = f.audit || []).push({ at: d.clock, by: f.closedBy, action: 'closed', outcome, reason: f.outcomeReason });
    S.dropPhotos(d, req, f.scanId && S.scanOf(d, f.scanId));
    return f;
  }));
  app.get('/api/misheard', (req, res) => res.json([...db().misheard].reverse().map((m) => ({ ...m, patientName: (M.patient(db(), m.patientId) || {}).name }))));
  app.post('/api/misheard/:id/suggest', act(async (req, d) => {
    const m = d.misheard.find((x) => x.id === req.params.id);
    if (!m) throw bad('Not found');
    m.suggestion = await llm.suggestIntent(m.text, lang.get(m.lang).name);
    return m;
  }));
  app.get('/api/report/:patientId', (req, res) => {
    const r = report(db(), req.params.patientId, { view: req.query.view });
    if (!r) return res.status(404).json({ error: 'Patient not found' });
    if (req.query.view === 'family' && !r.patient.shareWithFamily) return res.status(403).json({ error: 'not shared', shared: false, patient: { id: r.patient.id, name: r.patient.name } });
    res.json(r);
  });
  app.get('/api/measures', (req, res) => res.json(measures(db())));

  // ---- optional keyed services
  app.post('/api/tts', act(async (req) => {
    const b = req.body || {};
    return sarvam.tts(String(b.text || ''), lang.get(b.lang).speechCode);
  }));
  app.post('/api/stt', express.raw({ type: () => true, limit: '5mb' }), act(async (req) => {
    // lang=auto asks Sarvam to detect the language as well as the words.
    const auto = req.query.lang === 'auto';
    const out = await sarvam.stt(req.body, req.headers['content-type'], auto ? 'unknown' : lang.get(req.query.lang).speechCode);
    if (out.languageCode) {
      const code = lang.codes().find((c) => lang.get(c).speechCode === out.languageCode);
      if (code) out.lang = code;
    }
    return out;
  }));
  app.post('/api/twilio/call/:patientId', act(async (req, d) => {
    const st = keys.status();
    if (!st.twilio) throw new keys.KeyNotSet('TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM');
    if (!st.twilioPublicUrl) throw new keys.KeyNotSet('PUBLIC_URL');
    if (keys.voiceMode() !== 'phone') throw bad('Real phone calls are off. Set VOICE_MODE=phone to place one.');
    // Patients here are sample data with made-up numbers, so a real call only ever rings the
    // demo phone set in DEMO_CALL_TO (on a Twilio trial, a verified caller ID).
    if (!st.demoCallTo) throw new keys.KeyNotSet('DEMO_CALL_TO');
    const p = M.patient(d, req.params.patientId);
    if (!p) throw bad('Patient not found');
    const before = JSON.stringify(d);
    const c = flow.startNext(d, p.id);
    c.via = 'twilio';
    try {
      const placed = await twilio.placeCall(process.env.DEMO_CALL_TO, c.id);
      const params = (placed && placed.params) || [];
      // Without StatusCallback (refused by a trial), the page asks /poll for the call's status.
      c.phone = { sid: placed && placed.sid ? String(placed.sid) : null, events: [], script: null, params, poll: !params.includes('StatusCallback') };
      console.log(`twilio placed call=${c.id} sid=${twilio.shortSid(c.phone.sid)}`);
    } catch (err) {
      Object.assign(d, JSON.parse(before)); // the call never rang: undo it, so the patient is not left mid-call
      throw err;
    }
    return c;
  }));
  // Call-backs on the real-time clock. Every open Care Taker page asks every few seconds; a call-back
  // the patient asked for that is now due rings: their real phone again if they asked on a real call
  // (and real calls are set up), otherwise the phone on the page. Nothing is saved when none is due.
  const realCallsReady = () => {
    const st = keys.status();
    return !!(st.twilio && st.twilioPublicUrl && st.demoCallTo && keys.voiceMode() === 'phone');
  };
  app.post('/api/callbacks/run', async (req, res) => {
    try {
      if (!flow.dueCallbacks(db()).length) return res.json({ started: [] });
      // First the calls are written down (only one request can win this), then the phone is dialled.
      const started = await store.change(() => flow.dueCallbacks(db()).map((s) => {
        const c = flow.startCallBack(db(), s);
        if (c.callBack.via === 'twilio' && realCallsReady()) {
          c.via = 'twilio';
          c.phone = { sid: null, events: [], script: null, params: [], poll: false, placing: true };
        } else if (c.callBack.via === 'twilio') {
          c.transcript.push({ who: 'system', text: 'Real calls are not set up here, so the phone on this page rings instead.', at: db().clock });
        }
        return { id: c.id, patientId: c.patientId, via: c.via };
      }));
      const out = [];
      for (const s of started) {
        if (s.via !== 'twilio') { out.push({ ...s, ok: true }); continue; }
        try {
          const placed = await twilio.placeCall(process.env.DEMO_CALL_TO, s.id);
          const params = (placed && placed.params) || [];
          await store.change(() => {
            const c = call(db(), s.id);
            c.phone = { sid: placed && placed.sid ? String(placed.sid) : null, events: [], script: null, params, poll: !params.includes('StatusCallback') };
          });
          console.log(`twilio placed call-back call=${s.id}`);
          out.push({ ...s, ok: true });
        } catch (err) {
          // The real phone never rang: the call is taken back, and the dose waits for the next call.
          const why = twilio.hideNumbers(err.message);
          console.error(`twilio call-back call=${s.id} not placed: ${why}`);
          await store.change(() => flow.callBackNotPlaced(db(), s.id));
          out.push({ ...s, ok: false, error: `The call-back could not ring the phone: ${why}` });
        }
      }
      res.json({ started: out });
    } catch (err) {
      const status = err instanceof store.StoreConflict ? 409 : 500;
      if (status === 500) console.error(err);
      res.status(status).json({ error: err.message });
    }
  });

  // A real phone call is a live call: same call logic, same safeguards, same silence rule.
  // Each change goes through the shared store, so any server instance can take the next turn.
  const FINAL_STATUSES = ['completed', 'busy', 'no-answer', 'canceled', 'failed'];
  const HANGUP = '<?xml version="1.0" encoding="UTF-8"?><Response><Hangup/></Response>';
  const twimlReply = async (res, c) => {
    // The call's own language: it may have moved during the call before the patient's record did.
    const p = M.patient(db(), c.patientId);
    const L = lang.get(c.lang || p.lang);
    const { verbs, fellBack } = await phoneVoice.turnVerbs(c, L);
    if (fellBack && !c.voiceFallback) {
      await store.change(() => {
        const x = call(db(), c.id);
        if (x.voiceFallback) return x;
        x.voiceFallback = true;
        x.transcript.push({ who: 'system', text: `Natural voice unavailable (${fellBack}). Twilio's voice is used for those lines.`, at: db().clock });
        return x;
      });
    }
    // Lines are said in the call's language; the reply is heard with listenLang (flow.js).
    res.type('text/xml').send(twilio.twiml(c, lang.get(flow.listenLang(c, p)), verbs));
  };
  const twilioOnly = (req, res, next) => {
    const check = phoneVoice.checkRequest(req);
    if (check.ok) {
      if (check.by !== 'signature') console.log(`twilio accepted ${req.path} call=${req.query.callId || '-'} by ${check.by}`);
      return next();
    }
    // One line per refusal, with field names only, so a failed webhook is never silent.
    console.error(`twilio refused ${req.path} call=${req.query.callId || '-'}: ${check.why}${check.hosts ? ` hosts=${check.hosts}` : ''}${check.fields ? ` fields=${check.fields}` : ''}${check.headers ? ` headers=${check.headers}` : ''}`);
    return res.status(403).type('text/xml').send(HANGUP);
  };
  app.post('/api/twilio/voice', twilioOnly, async (req, res) => {
    try {
      const c = await store.change(() => {
        const x = call(db(), req.query.callId);
        // Twilio asks for our call script only once someone or something picked up.
        x.phone = x.phone || { sid: null, events: [], script: null };
        if (!x.phone.script) x.phone.script = { at: new Date().toISOString(), answeredBy: (req.body || {}).AnsweredBy || null };
        return x.status === 'ringing' ? flow.answer(db(), x) : x;
      });
      console.log(`twilio voice call=${req.query.callId} status=${(req.body || {}).CallStatus || '-'} answeredBy=${(req.body || {}).AnsweredBy || '-'}`);
      await twimlReply(res, c);
    } catch (err) {
      console.error(`twilio voice call=${req.query.callId} failed: ${twilio.hideNumbers(err.message)}`);
      res.status(400).type('text/xml').send(HANGUP);
    }
  });
  app.post('/api/twilio/gather', twilioOnly, async (req, res) => {
    try {
      let stale = false;
      const said = (req.body || {}).SpeechResult;
      let understood = null;
      if (said && !(req.body || {}).Digits && !req.query.silence) {
        // What was heard goes to the page at once, as a caption, while the model works out what
        // it means: the patient sees their own words without waiting for the reply to be ready.
        const now = db().calls.find((x) => x.id === req.query.callId);
        const shown = now && now.turn ? store.setPartial(String(req.query.callId), { seq: Number(now.turn.seq) || 0, text: String(said).replace(/\s+/g, ' ').trim().slice(0, 200), at: Date.now(), heard: true }).catch(() => {}) : null;
        try { understood = await readByModel(req.query.callId, String(said)); } catch { understood = null; }
        await shown;
      }
      const out = await store.change(() => {
        const c = call(db(), req.query.callId);
        const b = req.body || {};
        if (c.status !== 'active') { stale = true; return c; }
        // A call never runs past two minutes from the answer.
        const since = c.phone && c.phone.script ? (Date.now() - Date.parse(c.phone.script.at)) / 1000 : 0;
        if (since > flow.MAX_CALL_SECONDS) return flow.timeUp(db(), c);
        if (b.Digits) return flow.key(db(), c, b.Digits);
        if (req.query.silence || !b.SpeechResult) {
          // Silence may mean the speech model could not hear this language: switch recognizer for the next turn.
          if (lang.get(flow.listenLang(c, M.patient(db(), c.patientId))).gather && !['keypad', 'stopConfirm'].includes(c.stage)) c.plainSpeech = !c.plainSpeech;
          return ['keypad', 'stopConfirm'].includes(c.stage) ? flow.key(db(), c, null) : flow.reply(db(), c, { silence: true, live: true });
        }
        return flow.reply(db(), c, { text: b.SpeechResult, confidence: b.Confidence ? Number(b.Confidence) : undefined, live: true, understood });
      });
      const b = req.body || {};
      const heardIn = lang.get(flow.listenLang(out, M.patient(db(), out.patientId)));
      console.log(`twilio gather call=${req.query.callId} lang=${out.lang || '-'} listen=${heardIn.code} stt=${heardIn.gather && !out.plainSpeech ? heardIn.gather.speechModel : 'default'} digits=${b.Digits ? 'yes' : 'no'} speech=${b.SpeechResult ? 'yes' : 'no'}${b.Confidence ? ` confidence=${Number(b.Confidence).toFixed(2)}` : ''} stage=${out.stage}`);
      if (stale) return res.type('text/xml').send(HANGUP);
      await twimlReply(res, out);
    } catch (err) {
      console.error(`twilio gather call=${req.query.callId} failed: ${twilio.hideNumbers(err.message)}`);
      res.status(400).type('text/xml').send(HANGUP);
    }
  });
  // Twilio says when the real call is over. A call that ends before a confirmed dose is missed.
  app.post('/api/twilio/status', twilioOnly, async (req, res) => {
    try {
      const facts = { ...twilio.eventFacts(req.body), at: new Date().toISOString() };
      console.log(`twilio status call=${req.query.callId} status=${facts.status || '-'} duration=${facts.duration ?? '-'} sip=${facts.sip ?? '-'} answeredBy=${facts.answeredBy || '-'} error=${facts.errorCode || '-'}`);
      await store.change(() => {
        const c = call(db(), req.query.callId);
        c.phone = c.phone || { sid: null, events: [], script: null };
        if (!c.phone.sid && (req.body || {}).CallSid) c.phone.sid = String(req.body.CallSid);
        c.phone.events = [...(c.phone.events || []), facts].slice(-12);
        if (FINAL_STATUSES.includes(facts.status)) flow.phoneEnded(db(), c, facts);
        return c;
      });
      res.status(204).end();
    } catch (err) {
      console.error(`twilio status call=${req.query.callId} failed: ${twilio.hideNumbers(err.message)}`);
      res.status(204).end();
    }
  });
  // What Twilio itself knows about a real call (REST Calls and Notifications), numbers hidden.
  // Read only: these never change the demo state.
  const lookup = (fn) => async (req, res) => {
    try { res.json(await fn(req)); } catch (err) {
      const status = err.status || (err.userError ? 400 : 500);
      if (status === 500) console.error(`twilio lookup failed: ${twilio.hideNumbers(err.message)}`);
      res.status(status).json({ error: twilio.hideNumbers(err.message) });
    }
  };
  app.get('/api/twilio/calls/:callId/facts', lookup(async (req) => {
    const c = call(db(), req.params.callId);
    if (!c.phone || !c.phone.sid) throw bad('Twilio has not given this call an id');
    return twilio.callDetails(c.phone.sid);
  }));
  // Status by asking Twilio, for a call placed without StatusCallback. Ends the call here once
  // Twilio says it is over; a call never counts as taken this way.
  app.post('/api/twilio/calls/:callId/poll', lookup(async (req) => {
    const c0 = call(db(), req.params.callId);
    if (!c0.phone || !c0.phone.poll || !c0.phone.sid || c0.status === 'ended') return c0;
    const tw = await twilio.callDetails(c0.phone.sid);
    const facts = { status: tw.status, duration: tw.duration, sip: null, answeredBy: tw.answeredBy, errorCode: null, errorMessage: null, at: new Date().toISOString() };
    return store.change(() => {
      const c = call(db(), req.params.callId);
      const prev = (c.phone.events || []).slice(-1)[0];
      if (!prev || prev.status !== facts.status) c.phone.events = [...(c.phone.events || []), facts].slice(-12);
      if (FINAL_STATUSES.includes(facts.status)) flow.phoneEnded(db(), c, facts);
      return c;
    });
  }));
  // The last few calls on the Twilio account, for calls made before their id was kept.
  app.get('/api/twilio/recent', lookup(async (req) => ({ calls: await twilio.recentCalls(Number(req.query.limit) || 5) })));
  app.get('/api/twilio/audio', async (req, res) => {
    try {
      const c = call(db(), req.query.callId);
      const audio = await phoneVoice.lineAudio(c, lang.get(c.lang || M.patient(db(), c.patientId).lang), req.query);
      if (!audio) return res.status(404).end();
      res.type('audio/mpeg').send(audio);
    } catch (err) { res.status(404).end(); }
  });

  // ---- health devices and readings
  app.get('/api/devices/kinds', (req, res) => res.json(H.KINDS));
  app.get('/api/devices', (req, res) => res.json(db().devices.filter((d) => !req.query.patientId || d.patientId === req.query.patientId)));
  app.post('/api/devices', act((req, d) => H.addDevice(d, req.body || {})));
  app.delete('/api/devices/:id', act((req, d) => H.removeDevice(d, req.params.id)));
  app.post('/api/devices/:id/sync', act((req, d) => {
    const dev = d.devices.find((x) => x.id === req.params.id);
    if (!dev) throw bad('Device not found');
    return H.syncSample(d, dev);
  }));
  app.get('/api/readings', (req, res) => {
    let list = db().readings;
    if (req.query.patientId) list = list.filter((r) => r.patientId === req.query.patientId);
    if (req.query.type) list = list.filter((r) => r.type === req.query.type);
    res.json([...list].sort((a, b) => b.at.localeCompare(a.at)).slice(0, Number(req.query.limit) || 200));
  });
  app.post('/api/readings', act((req, d) => {
    const b = req.body || {};
    let { type, value } = b;
    if (b.text) {
      const parsed = parseReading(b.text);
      if (!parsed) throw bad('Could not read that. Try "BP 130 by 85" or "sugar 145 after food".');
      ({ type, value } = parsed);
    }
    const source = ['bluetooth', 'voice', 'typed'].includes(b.source) ? b.source : 'typed';
    return H.addReading(d, { patientId: b.patientId, deviceId: b.deviceId || null, type, value, at: b.at && b.at < d.clock ? b.at : undefined, source, words: b.text || null });
  }));
  app.post('/api/parse-reading', (req, res) => res.json(parseReading((req.body || {}).text)));
  app.get('/api/health/:patientId', (req, res) => {
    // ?lang=<code> translates the feedback lines; without it they stay English for clinician screens.
    const s = H.summary(db(), req.params.patientId, { lang: typeof req.query.lang === 'string' ? req.query.lang : 'en' });
    if (!s) return res.status(404).json({ error: 'Patient not found' });
    if (req.query.view === 'family' && !s.patient.shareWithFamily) return res.status(403).json({ error: 'not shared', shared: false });
    res.json(s);
  });
  app.put('/api/ranges/:patientId', act((req, d) => H.setRanges(d, req.params.patientId, req.body || {}, (req.body || {}).doctor)));

  // ---- lens (the phone camera standing in for smart glasses) and documents kept with a patient
  lensRoutes(app, { act, bad, db });
  documentRoutes(app, { act, bad, db });

  // Starting again deletes every kept photo and document with the state they belonged to.
  app.post('/api/reset', act((req, d) => {
    for (const scan of d.scans || []) req.dropPhotos.push(...S.keysOf(scan));
    for (const doc of d.documents || []) req.dropDocs.push(...[doc.blobKey, doc.rowsKey].filter(Boolean));
    store.reset();
    return { ok: true };
  }));

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
  // Any other unknown address gets a real page, with the banner and the legal links.
  app.use((req, res) => res.status(404).sendFile(path.join(__dirname, '..', 'public', '404.html')));
  // What went wrong before a handler ran (a body too large, or not JSON) or was passed on by one.
  // The caller gets plain words as JSON and never a stack trace; the detail goes to the log.
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = Number(err.status || err.statusCode) || 500;
    if (status >= 500) console.error(err);
    if (res.headersSent) return;
    const message = status === 413 ? 'That photo or file is too large to send. Use a smaller one.' : status >= 500 ? 'Something went wrong. Try again.' : 'The request could not be read.';
    res.status(status).json({ error: message });
  });
  return app;
}

module.exports = { createApp };
