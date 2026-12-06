'use strict';
const fs = require('fs');
const path = require('path');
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
const { pseudoId } = require('./crypto');
const { createHash, timingSafeEqual } = require('node:crypto');

const VALID_SLOTS = T.SLOT_ORDER;

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '200kb' }));
  app.use(express.urlencoded({ extended: false }));
  app.use(express.static(path.join(__dirname, '..', 'public'), { extensions: ['html'] }));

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
  // Which lines a recorded clip may voice (see public/js/clip-policy.mjs): plain lines with no
  // placeholders, the meal-slot clips, and the intro for the hospital it was recorded for.
  const clipPolicy = { plain: lang.plainLineIds(), introHospital: 'Sample City Hospital' };
  // ALLOW_RESET=0 hides "Reset sample data" and refuses /api/reset (the shared research site).
  const resetAllowed = process.env.ALLOW_RESET !== '0';
  app.get('/api/config', (req, res) => res.json({ keys: keys.status(), resetAllowed, langs: lang.publicInfo(), audio: audioClips(), clipPolicy, slots: VALID_SLOTS, slotTimes: T.SLOT_TIMES,
    maxRings: flow.MAX_RINGS, retryMinutes: flow.RETRY_MINUTES }));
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
      latestQuote };
  }
  app.get('/api/patients', (req, res) => res.json(db().patients.map((p) => patientView(db(), p))));
  app.get('/api/patients/:id', (req, res) => {
    const p = M.patient(db(), req.params.id);
    return p ? res.json(patientView(db(), p)) : res.status(404).json({ error: 'Patient not found' });
  });
  app.post('/api/patients', act((req, d) => {
    const b = req.body || {};
    const name = String(b.name || '').trim();
    if (!name) throw bad('Name is required');
    if (!lang.codes().includes(b.lang)) throw bad('Choose a language');
    const consent = b.consent || {};
    if (!consent.calls || !consent.stopInfo) throw bad('Both consent boxes must be ticked');
    const recordedBy = String(consent.recordedBy || '').trim();
    if (!recordedBy) throw bad('Enter the name of the nurse recording consent');
    const p = {
      id: M.nextId(d, 'pat'), name, age: Number(b.age) || null, lang: b.lang,
      phoneType: b.phoneType === 'smart' ? 'smart' : 'keypad', phone: String(b.phone || '').trim(),
      notes: String(b.notes || '').trim(), shareWithFamily: false,
      family: { name: String((b.family && b.family.name) || '').trim(), relation: String((b.family && b.family.relation) || '').trim(),
        phone: String((b.family && b.family.phone) || '').trim(), note: '' },
      consent: { calls: true, stopInfo: true, language: b.lang, recordedBy, at: d.clock },
      verified: false, callsStopped: false, createdAt: d.clock,
      sharing: [], study: { ...M.DEFAULT_STUDY }, callTimes: null,
    };
    // The desk records the patient's own choice to share with the family contact. The patient can revoke it later.
    if (b.shareWithFamily && p.family.name) addRecipient(d, p, { name: p.family.name, relation: p.family.relation, contact: p.family.phone });
    M.syncSharing(p);
    d.patients.push(p);
    return p;
  }));
  // ---- report sharing: the patient picks who sees the report, and can revoke at any time.
  function addRecipient(d, p, r) {
    const name = String(r.name || '').trim();
    if (!name) throw bad('Enter the name of the person to share with');
    p.sharing = p.sharing || [];
    if (M.activeRecipients(p).some((x) => x.name.toLowerCase() === name.toLowerCase())) throw bad(`Already shared with ${name}`);
    const rec = { id: M.nextId(d, 'share'), name, relation: String(r.relation || '').trim(), contact: String(r.contact || '').trim(),
      addedAt: d.clock, addedBy: 'patient', revokedAt: null };
    p.sharing.push(rec);
    M.syncSharing(p);
    return rec;
  }
  app.post('/api/patients/:id/sharing', act((req, d) => {
    const p = M.patient(d, req.params.id);
    if (!p) throw bad('Patient not found');
    addRecipient(d, p, req.body || {});
    return p;
  }));
  app.post('/api/patients/:id/sharing/:rid/revoke', act((req, d) => {
    const p = M.patient(d, req.params.id);
    if (!p) throw bad('Patient not found');
    const rec = (p.sharing || []).find((x) => x.id === req.params.rid);
    if (!rec) throw bad('Not found');
    if (!rec.revokedAt) rec.revokedAt = d.clock;
    M.syncSharing(p);
    return p;
  }));

  // ---- call times: chosen by the patient, unless the study puts this participant on care-team times.
  const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;
  function reschedule(d, p) {
    const today = T.dateOf(d.clock);
    for (const sl of d.slots) {
      if (sl.patientId === p.id && sl.status === 'pending' && sl.date >= today) sl.due = T.at(sl.date, M.slotTime(d, p.id, sl.slot));
    }
  }
  app.put('/api/patients/:id/call-times', act((req, d) => {
    const p = M.patient(d, req.params.id);
    if (!p) throw bad('Patient not found');
    if (M.studyOf(p).initiative === 'agent') throw bad('Call times are set by the care team for this study');
    const times = (req.body || {}).times || {};
    const own = { ...(p.callTimes || {}) };
    const changed = [];
    for (const [slotName, t] of Object.entries(times)) {
      if (!VALID_SLOTS.includes(slotName)) throw bad(`Unknown meal slot ${slotName}`);
      if (!HHMM.test(String(t))) throw bad('Use a time like 08:30');
      if (t < '05:00') throw bad('Choose a time after 05:00');
      if ((own[slotName] || T.SLOT_TIMES[slotName]) !== t) changed.push(`${slotName} ${t}`);
      own[slotName] = t;
    }
    p.callTimes = own;
    reschedule(d, p);
    if (changed.length) M.addFlag(d, { patientId: p.id, slotId: null, type: 'reschedule', reason: `Patient changed call times: ${changed.join(', ')}` });
    return patientView(d, p);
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
      const baseTime = T.timeOf((c.pendingTaken && c.pendingTaken.at) || c.endedAt || c.startedAt || d.clock);
      const rebuildLine = (item) => {
        if (!item || !item.lineId) return;
        const timeMatch = item.en && /(\d\d:\d\d)/.exec(item.en);
        const minMatch = item.en && /(\d+)\s+minutes/.exec(item.en);
        const vars = {
          name: first,
          hospital: (d.hospital && d.hospital.name) || 'your hospital',
          medicine: rx ? rx.medicine : '',
          colour: rx ? rx.colour : undefined,
          shape: rx ? rx.shape : undefined,
          slot: s ? s.slot : 'breakfast',
          n: s ? s.day : 1,
          total: rx ? rx.days : 5,
          time: timeMatch ? timeMatch[1] : baseTime,
          minutes: minMatch ? Number(minMatch[1]) : 30,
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
    // Older clients send shareWithFamily: true adds the family contact, false revokes every recipient.
    if (typeof req.body.shareWithFamily === 'boolean') {
      if (!req.body.shareWithFamily) for (const r of M.activeRecipients(p)) r.revokedAt = d.clock;
      else if (!M.activeRecipients(p).length) addRecipient(d, p, { name: (p.family && p.family.name) || 'Family', relation: p.family && p.family.relation, contact: p.family && p.family.phone });
      M.syncSharing(p);
    }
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
    // Colour and shape come from the dispensed pack. The read-back names them, so both are required
    // and must be known words (they are spoken in the call language).
    const look = lang.get('en').appearance;
    if (!look.colours[b.colour]) throw bad('Choose the tablet colour');
    if (!look.shapes[b.shape]) throw bad('Choose the tablet shape');
    const colour = b.colour;
    const shape = b.shape;
    // Tablets per dose: 1 or 2. On a 2-tablet prescription "I took two" is the dose, not a double dose.
    const tablets = b.tablets === undefined || b.tablets === null || b.tablets === '' ? 1 : Number(b.tablets);
    if (tablets !== 1 && tablets !== 2) throw bad('Tablets per dose must be 1 or 2');
    const rx = { id: M.nextId(d, 'rx'), patientId: p.id, medicine, dose: String(b.dose || '').trim(), colour, shape, tablets, slots, days,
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
    if (!rxs.length) throw bad('Add a prescription before verifying');
    p.verified = true;
    p.verifiedAt = d.clock;
    p.verifiedBy = String((req.body && req.body.nurse) || 'Nurse on duty');
    for (const rx of rxs) {
      if (!rx.verified) {
        rx.verified = true;
        // A course verified after today's last slot time starts tomorrow.
        const lastToday = T.at(rx.startDate, M.slotTime(d, p.id, rx.slots[rx.slots.length - 1]));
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
  app.post('/api/calls/call-in', act((req, d) => flow.callIn(d, (req.body || {}).patientId)));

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
  app.post('/api/calls/:id/answer', act((req, d) => flow.answer(d, call(d, req.params.id))));
  app.post('/api/calls/:id/decline', act((req, d) => flow.decline(d, call(d, req.params.id), (req.body || {}).reason || 'Declined')));
  app.post('/api/calls/:id/reply', act((req, d) => {
    const b = req.body || {};
    return flow.reply(d, call(d, req.params.id), { text: String(b.text || ''), confidence: typeof b.confidence === 'number' ? b.confidence : undefined,
      silence: !!b.silence, via: b.via === 'typed' ? 'typed' : 'voice' });
  }));
  app.post('/api/calls/:id/key', act((req, d) => flow.key(d, call(d, req.params.id), (req.body || {}).key ?? null)));
  app.post('/api/calls/:id/hangup', act((req, d) => flow.hangUp(d, call(d, req.params.id))));

  // ---- flags, misheard, reports
  app.get('/api/flags', (req, res) => {
    let list = db().flags;
    if (req.query.status) list = list.filter((f) => f.status === req.query.status);
    if (req.query.patientId) list = list.filter((f) => f.patientId === req.query.patientId);
    res.json(M.sortFlags(list).map((f) => {
      const g = M.groupOf(f.type);
      return { ...f, label: M.FLAG_LABELS[f.type], group: g.id, groupLabel: g.label, simulated: true, patientName: (M.patient(db(), f.patientId) || {}).name };
    }));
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
  // The family view is per person: ?recipient=<share id> must be someone the patient shares with
  // right now. It is checked on every request, so stopping sharing closes that view at once.
  function familyViewer(d, req) {
    const p = M.patient(d, req.params.patientId);
    const rid = String(req.query.recipient || '');
    return (p && rid && M.activeRecipients(p).find((x) => x.id === rid)) || null;
  }
  app.get('/api/report/:patientId', (req, res) => {
    const r = report(db(), req.params.patientId);
    if (!r) return res.status(404).json({ error: 'Patient not found' });
    if (req.query.view === 'family') {
      const viewer = familyViewer(db(), req);
      if (!viewer) return res.status(403).json({ error: 'not shared', shared: false, patient: { id: r.patient.id, name: r.patient.name } });
      // A family member sees that the report is shared with them, not who else it is shared with.
      return res.json({ ...r, viewer: { id: viewer.id, name: viewer.name, relation: viewer.relation }, sharedWith: [{ name: viewer.name, relation: viewer.relation, addedAt: viewer.addedAt }] });
    }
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
    const p = M.patient(d, req.params.patientId);
    if (!p) throw bad('Patient not found');
    const c = flow.startNext(d, p.id);
    c.via = 'twilio';
    await twilio.placeCall(p.phone, c.id);
    return c;
  }));
  const twimlReply = (res, c) => res.type('text/xml').send(twilio.twiml(c, lang.get(M.patient(db(), c.patientId).lang)));
  const hangupXml = (res) => res.status(400).type('text/xml').send('<Response><Hangup/></Response>');
  app.post('/api/twilio/voice', async (req, res) => {
    try {
      const c = await store.change(() => {
        const x = call(db(), req.query.callId);
        return x.status === 'ringing' ? flow.answer(db(), x) : x;
      });
      twimlReply(res, c);
    } catch (err) { hangupXml(res); }
  });
  app.post('/api/twilio/gather', async (req, res) => {
    try {
      const out = await store.change(() => {
        const c = call(db(), req.query.callId);
        const b = req.body || {};
        if (b.Digits) return flow.key(db(), c, b.Digits);
        if (req.query.silence || !b.SpeechResult) return c.stage === 'keypad' ? flow.key(db(), c, null) : flow.reply(db(), c, { silence: true });
        return flow.reply(db(), c, { text: b.SpeechResult, confidence: b.Confidence ? Number(b.Confidence) : undefined });
      });
      twimlReply(res, out);
    } catch (err) { hangupXml(res); }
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
    if (req.query.view === 'family' && !familyViewer(db(), req)) return res.status(403).json({ error: 'not shared', shared: false });
    res.json(s);
  });
  app.put('/api/ranges/:patientId', act((req, d) => H.setRanges(d, req.params.patientId, req.body || {}, (req.body || {}).doctor)));

  // ---- hidden Study settings: per-participant tone and initiative, and the condition logged on each call.
  // Locked behind STUDY_PASSWORD (sent as the x-study-password header). Unset keeps the page locked.
  // Study rows carry pseudonymous IDs (pseudoId), never names or phone numbers.
  const digest = (s) => createHash('sha256').update(String(s)).digest();
  function studyGate(req, res, next) {
    const want = process.env.STUDY_PASSWORD || '';
    if (!want) return res.status(503).json({ error: 'STUDY_PASSWORD not set', locked: true });
    if (!timingSafeEqual(digest(req.get('x-study-password') || ''), digest(want))) return res.status(401).json({ error: 'Wrong study password', locked: true });
    return next();
  }
  const studyRow = (p) => ({ pseudoId: pseudoId(p.id), lang: p.lang, ...M.studyOf(p) });
  app.get('/api/study', studyGate, (req, res) => {
    const d = db();
    res.json({
      tones: M.TONES, initiatives: M.INITIATIVES,
      participants: d.patients.map(studyRow),
      calls: [...d.calls].reverse().slice(0, 100).map((c) => ({ id: c.id, pseudoId: pseudoId(c.patientId),
        startedAt: c.startedAt, initiatedBy: c.initiatedBy || 'agent', outcome: c.outcome, status: c.status, condition: c.condition || null })),
    });
  });
  app.put('/api/study/:pseudoId', studyGate, act((req, d) => {
    const p = d.patients.find((x) => pseudoId(x.id) === req.params.pseudoId);
    if (!p) throw bad('Participant not found');
    const b = req.body || {};
    const st = M.studyOf(p);
    if (b.tone !== undefined) { if (!M.TONES.includes(b.tone)) throw bad('Tone must be warm or neutral'); st.tone = b.tone; }
    if (b.initiative !== undefined) { if (!M.INITIATIVES.includes(b.initiative)) throw bad('Initiative must be agent or patient'); st.initiative = b.initiative; }
    if (b.participantId !== undefined) st.participantId = String(b.participantId).trim() || null;
    p.study = st;
    reschedule(d, p);
    return studyRow(p);
  }));

  app.post('/api/reset', (req, res, next) => (resetAllowed ? next() : res.status(403).json({ error: 'Reset is turned off on this site' })),
    act(() => { store.reset(); return { ok: true }; }));

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
  return app;
}

module.exports = { createApp };
