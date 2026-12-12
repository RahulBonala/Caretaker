'use strict';
const fs = require('fs');
const path = require('path');
const screens = require('./screens');
const express = require('express');
const store = require('./store');
const T = require('./time');
const M = require('./model');
const flow = require('./flow');
const lang = require('./lang');
const { parseRx } = require('./rxparse');
const { report, measures, courseStats } = require('./report');
const H = require('./health');
const { parseReading } = require('./readingparse');
const { detect: detectLang } = require('./langdetect');
const keys = require('./adapters/keys');
const sarvam = require('./adapters/sarvam');
const llm = require('./adapters/llm');
const twilio = require('./adapters/twilio');
const phoneVoice = require('./adapters/phone-voice');
const intake = require('./intake');
const routines = require('./routines');
const weather = require('./adapters/weather');

const VALID_SLOTS = T.SLOT_ORDER;

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '200kb' }));
  // The raw form body is kept for Twilio's signature check (see phone-voice.js).
  app.use(express.urlencoded({ extended: false, verify: (req, res, buf) => { if (req.url.startsWith('/api/twilio/')) req.rawBody = buf.toString('utf8'); } }));
  app.get(['/', '/index.html'], (req, res, next) => {
    const html = screens.homePage();
    return html ? res.type('html').send(html) : next();
  });
  app.use(express.static(path.join(__dirname, '..', 'public'), { extensions: ['html'] }));
  // A real address for each app screen, with that screen's title and description.
  app.get('/:screen', (req, res, next) => {
    const html = screens.screenPage(req.params.screen);
    return html ? res.type('html').send(html) : next();
  });

  const db = () => store.get();
  // Shared mode: each /api request works on its own copy of the state, loaded fresh (see store.js).
  app.use('/api', store.middleware());

  // Wraps a mutating handler: run, save, reply. Errors become 400 (or 503 for "key not set").
  // In shared mode, if another request saved first, the change runs again on the fresh state.
  const act = (fn) => async (req, res) => {
    try {
      const out = await store.change(() => fn(req, db()));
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
  app.get('/api/config', (req, res) => res.json({ keys: keys.status(), langs: lang.publicInfo(), audio: audioClips(), slots: VALID_SLOTS, slotTimes: T.SLOT_TIMES,
    maxRings: flow.MAX_RINGS, retryMinutes: flow.RETRY_MINUTES, voice: { mode: keys.voiceMode() } }));
  app.get('/api/clock', (req, res) => res.json({ clock: db().clock, date: T.dateOf(db().clock), time: T.timeOf(db().clock) }));

  // ---- patients and prescriptions
  function patientView(d, p) {
    const rxs = d.prescriptions.filter((r) => r.patientId === p.id);
    const next = flow.nextSlotFor(d, p.id);
    const rep = report(d, p.id);
    const latestQuote = rep && rep.quotes && rep.quotes[0] ? rep.quotes[0] : null;
    return { ...p, prescriptions: rxs.map((rx) => courseStats(d, rx)), nextDue: next ? next.due : null,
      openFlags: d.flags.filter((f) => f.patientId === p.id && f.status === 'open').length,
      activeCall: flow.activeCall(d, p.id) ? flow.activeCall(d, p.id).id : null,
      latestQuote, routines: routines.ensure(d).filter((r) => r.patientId === p.id) };
  }
  app.get('/api/patients', (req, res) => res.json(db().patients.map((p) => patientView(db(), p))));
  app.get('/api/patients/:id', (req, res) => {
    const p = M.patient(db(), req.params.id);
    return p ? res.json(patientView(db(), p)) : res.status(404).json({ error: 'Patient not found' });
  });
  app.post('/api/patients', act((req, d) => intake.createPatient(d, req.body || {})));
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
        const minMatch = item.en && /(\d+)\s+minutes/.exec(item.en);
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
          hospital: p.hospital || lang.script.hospital,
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
    if (req.body.lang !== undefined) {
      if (!lang.codes().includes(req.body.lang)) throw bad('Unknown language');
      syncPatientLanguage(d, p, req.body.lang);
    }
    return p;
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
    const rx = { id: M.nextId(d, 'rx'), patientId: p.id, medicine, dose: String(b.dose || '').trim(), slots, days,
      relation: b.relation === 'before' ? 'before' : 'after', startDate: T.dateOf(d.clock), verified: false, createdAt: d.clock };
    d.prescriptions.push(rx);
    return rx;
  }));
  // Which language is this text in? Used by "detect from voice" on the desk and in the patient app.
  app.post('/api/detect-language', (req, res) => {
    const r = detectLang((req.body || {}).text || '');
    res.json(r ? { ...r, name: lang.get(r.lang).name, nativeName: lang.get(r.lang).nativeName } : { lang: null });
  });
  app.post('/api/parse-rx', (req, res) => res.json(parseRx((req.body || {}).text)));

  // Only verified patients get slots.
  app.post('/api/verify/:id', act((req, d) => {
    const p = M.patient(d, req.params.id);
    if (!p) throw bad('Patient not found');
    if (!p.consent || !p.consent.calls || !p.consent.stopInfo) throw bad('Consent is not recorded for this patient');
    const rxs = d.prescriptions.filter((r) => r.patientId === p.id);
    const hasRoutines = routines.ensure(d).some((r) => r.patientId === p.id);
    if (!rxs.length && !hasRoutines) throw bad('Add a prescription before verifying');
    p.verified = true;
    p.verifiedAt = d.clock;
    p.verifiedBy = String((req.body && req.body.nurse) || 'Nurse on duty');
    for (const rx of rxs) {
      if (!rx.verified) {
        rx.verified = true;
        // A course verified after today's last slot time starts tomorrow.
        const lastSlot = rx.slots[rx.slots.length - 1];
        const lastToday = T.at(rx.startDate, (rx.times && rx.times[lastSlot]) || T.SLOT_TIMES[lastSlot]);
        if (lastToday < d.clock && rx.startDate === T.dateOf(d.clock)) rx.startDate = T.addDays(rx.startDate, 1);
        M.generateSlots(d, rx);
        // Slots already in the past on the first day are not called.
        for (const s of d.slots) if (s.prescriptionId === rx.id && s.due < d.clock) s.status = 'cancelled';
      }
    }
    return patientView(d, p);
  }));

  // ---- slots and calls
  app.get('/api/slots', (req, res) => {
    let list = db().slots;
    if (req.query.patientId) list = list.filter((s) => s.patientId === req.query.patientId);
    if (req.query.date) list = list.filter((s) => s.date === req.query.date);
    res.json(list);
  });
  app.post('/api/slots/next', act((req, d) => flow.startNext(d, (req.body || {}).patientId)));

  app.get('/api/calls', (req, res) => {
    let list = db().calls;
    if (req.query.patientId) list = list.filter((c) => c.patientId === req.query.patientId);
    if (req.query.active) list = list.filter((c) => c.status !== 'ended');
    res.json([...list].reverse().slice(0, Number(req.query.limit) || 50));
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
  app.post('/api/calls/:id/reply', act((req, d) => {
    const b = req.body || {};
    return flow.reply(d, call(d, req.params.id), { text: String(b.text || ''), confidence: typeof b.confidence === 'number' ? b.confidence : undefined,
      silence: !!b.silence, live: b.live === true, via: b.via === 'typed' ? 'typed' : 'voice' });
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
    return flow.hangUp(d, c);
  }));

  // ---- flags, misheard, reports
  app.get('/api/flags', (req, res) => {
    let list = db().flags;
    if (req.query.status) list = list.filter((f) => f.status === req.query.status);
    if (req.query.patientId) list = list.filter((f) => f.patientId === req.query.patientId);
    res.json(M.sortFlags(list).map((f) => ({ ...f, label: M.FLAG_LABELS[f.type], patientName: (M.patient(db(), f.patientId) || {}).name })));
  });
  app.post('/api/flags/:id/close', act((req, d) => {
    const f = d.flags.find((x) => x.id === req.params.id);
    if (!f) throw bad('Flag not found');
    f.status = 'closed';
    f.closedAt = d.clock;
    f.closedBy = String((req.body && req.body.nurse) || 'Nurse on duty');
    f.note = String((req.body && req.body.note) || 'Called back');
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
    const r = report(db(), req.params.patientId);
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
  // A real phone call is a live call: same call logic, same safeguards, same silence rule.
  // Each change goes through the shared store, so any server instance can take the next turn.
  const FINAL_STATUSES = ['completed', 'busy', 'no-answer', 'canceled', 'failed'];
  const HANGUP = '<?xml version="1.0" encoding="UTF-8"?><Response><Hangup/></Response>';
  const twimlReply = async (res, c) => {
    const L = lang.get(M.patient(db(), c.patientId).lang);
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
    res.type('text/xml').send(twilio.twiml(c, L, verbs));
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
          if (lang.get(c.lang).gather && !['keypad', 'stopConfirm'].includes(c.stage)) c.plainSpeech = !c.plainSpeech;
          return ['keypad', 'stopConfirm'].includes(c.stage) ? flow.key(db(), c, null) : flow.reply(db(), c, { silence: true, live: true });
        }
        return flow.reply(db(), c, { text: b.SpeechResult, confidence: b.Confidence ? Number(b.Confidence) : undefined, live: true });
      });
      const b = req.body || {};
      console.log(`twilio gather call=${req.query.callId} lang=${out.lang || '-'} stt=${lang.get(out.lang).gather && !out.plainSpeech ? lang.get(out.lang).gather.speechModel : 'default'} digits=${b.Digits ? 'yes' : 'no'} speech=${b.SpeechResult ? 'yes' : 'no'}${b.Confidence ? ` confidence=${Number(b.Confidence).toFixed(2)}` : ''} stage=${out.stage}`);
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
      const audio = await phoneVoice.lineAudio(c, lang.get(M.patient(db(), c.patientId).lang), req.query);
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

  // ---- prescription upload, review and personal routines
  // 1. Read a photo or PDF with Sarvam Document AI (key: SARVAM_API_KEY). Body: the file itself.
  app.post('/api/intake/read', express.raw({ type: () => true, limit: '8mb' }), async (req, res) => {
    try {
      if (!keys.has('SARVAM_API_KEY')) throw new keys.KeyNotSet('SARVAM_API_KEY');
      if (!req.body || !req.body.length) throw Object.assign(new Error('Choose a file to upload'), { userError: true });
      const out = await sarvam.readDocument(req.body, req.headers['content-type'], String(req.query.name || '').slice(0, 120));
      res.json(out);
    } catch (err) {
      const status = err.status || (err.userError ? 400 : 502);
      if (status === 502) console.error(`document read failed: ${err.message}`);
      res.status(status).json({ error: err.message, keyNotSet: status === 503 });
    }
  });
  // 2. Text to an editable draft. With no model key: "key not set" plus a rules-only draft to fill by hand.
  app.post('/api/intake/extract', async (req, res) => {
    const text = String((req.body || {}).text || '').slice(0, 20000);
    if (!text.trim()) return res.status(400).json({ error: 'Add the prescription text first' });
    const rules = intake.parsePrescriptionText(text);
    try {
      const { draft, provider } = await llm.extractPrescription(text);
      return res.json({ via: provider, draft: intake.groundDraft(draft, text) });
    } catch (err) {
      if (err instanceof keys.KeyNotSet) return res.json({ via: 'rules', keyNotSet: err.message, draft: rules });
      console.error(`prescription extract failed: ${err.message}`);
      return res.json({ via: 'rules', error: err.message, draft: rules });
    }
  });
  // 3. The reviewed draft: a patient waiting for a nurse, as on the desk. No call before Verify.
  app.post('/api/intake/save', act((req, d) => intake.saveReviewed(d, req.body || {})));
  app.get('/api/routines', (req, res) => res.json(routines.ensure(db()).filter((r) => !req.query.patientId || r.patientId === req.query.patientId)));
  app.put('/api/routines/:patientId', act((req, d) => {
    if (!M.patient(d, req.params.patientId)) throw bad('Patient not found');
    const list = (Array.isArray((req.body || {}).routines) ? req.body.routines : []).map((x, i) => intake.cleanItem({ ...x, type: 'notify' }, i));
    return routines.setRoutines(d, req.params.patientId, list);
  }));
  // The lock screen's routine notifications, with the weather on sunscreen days.
  app.get('/api/routines/:patientId/notes', async (req, res) => {
    const d = db();
    const next = routines.upcoming(d, req.params.patientId);
    const needWeather = next.some((n) => n.routine.weatherAware);
    const fc = needWeather ? await weather.forecast(T.dateOf(d.clock)) : null;
    res.json(next.map(({ routine: r, at }) => {
      const base = { id: r.id, title: r.strength ? `${r.title} ${r.strength}` : r.title, at, type: 'notify' };
      if (!r.weatherAware) return { ...base, body: r.note || 'Phone reminder, no call' };
      const msg = weather.sunscreenMessage(fc);
      return { ...base, body: msg.text, hot: msg.hot, weather: fc };
    }));
  });

  app.post('/api/reset', act(() => { store.reset(); return { ok: true }; }));

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
  // Any other unknown address gets a real page, with the banner and the legal links.
  app.use((req, res) => res.status(404).sendFile(path.join(__dirname, '..', 'public', '404.html')));
  return app;
}

module.exports = { createApp };
