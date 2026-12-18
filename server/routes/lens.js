'use strict';
// Lens: the phone camera and microphone standing in for smart glasses, with or without a network.
// Everything the patient shows or says here is self reported and is written down as such. The app
// never tells the patient what to do with a medicine: anything unclear, different or worrying
// goes to the nurse, with the patient's own words and the photo.
const T = require('../time');
const M = require('../model');
const flow = require('../flow');
const intents = require('../intents');
const lang = require('../lang');
const keys = require('../adapters/keys');
const vision = require('../adapters/vision');
const S = require('../scans');
const { liveRx, selfReport, lensStart, lensCheckin } = require('../lensflow');

const NEEDS_NURSE = ['unwell', 'doubleDose', 'wrongMedicine', 'wantPerson'];
// How long after a photo that could not be read a second one counts as trying again.
const RETRY_MINUTES = 10;
const SEVERITY = ['critical', 'high', 'medium', 'low'];

// What a patient is shown for a flag whose own words are instructions to the nurse.
const TOLD = { sheet: 'Your nurse has the prescription photo you sent, and will check it.', report: 'Your nurse knows about the report you added. The doctor will read the results.' };

module.exports = function lensRoutes(app, { act, bad, db }) {
  const reportView = (d) => (r) => ({ ...r, patientName: (M.patient(d, r.patientId) || {}).name || '' });
  app.get('/api/selfreports', (req, res) => res.json([...(db().selfReports || [])].filter((r) => !req.query.patientId || r.patientId === req.query.patientId)
    .reverse().slice(0, Number(req.query.limit) || 30).map(reportView(db()))));

  // The pack is what the phone keeps for when there is no network: the verified regimen, today's
  // doses, the questions in the patient's language and the words that mean "get a nurse". It also
  // carries what has reached the care team from this patient, so the phone can show it.
  app.get('/api/lens/pack/:patientId', (req, res) => {
    const d = db();
    const p = M.patient(d, req.params.patientId);
    if (!p) return res.status(404).json({ error: 'Patient not found' });
    const code = p.lang;
    const L = lang.get(code);
    const en = lang.get('en');
    const today = T.dateOf(d.clock);
    const next = p.verified && !p.callsStopped ? flow.nextSlotFor(d, p.id) : null;
    const nextRx = next ? M.rxOf(d, next.prescriptionId) : null;
    const two = (x) => ({ text: x.text, en: x.en, lang: x.lang });
    const join = (...xs) => ({ text: xs.map((x) => x.text).join(' '), en: xs.map((x) => x.en).join(' '), lang: xs[0].lang });
    const ln = (id, vars = {}) => lang.line(code, id, vars);
    const doseVars = { slot: next ? next.slot : 'breakfast', medicine: nextRx ? nextRx.medicine : '' };
    const words = (k) => [...((L.keywords || {})[k] || []), ...((en.keywords || {})[k] || [])];
    const slotNames = (r) => r.slots.map((x) => ({ text: (L.slots || {})[x] || en.slots[x], en: en.slots[x] }));
    return res.json({
      at: d.clock,
      patient: { id: p.id, name: p.name, first: p.name.split(' ')[0], age: p.age || null, carer: M.carerAnswers(p), lang: code, langName: L.name, speechCode: L.speechCode, verified: !!p.verified, callsStopped: !!p.callsStopped },
      hospital: M.hospitalText(p, nextRx),
      greeting: two(ln('hello', { hospital: M.hospitalFor(p, nextRx) })),
      nursePhone: keys.deskPhone() || null,
      regimen: d.prescriptions.filter(liveRx(p)).map((r) => ({ id: r.id, medicine: r.medicine, dose: r.dose || '', slots: r.slots, relation: r.relation || 'after',
        slotNames: slotNames(r), day: M.currentDay(d, r), days: r.days, source: r.source || 'manual', verifiedBy: r.verifiedBy || null, verifiedAt: r.verifiedAt || null,
        hospital: M.hospitalText(p, r), doctor: r.doctor || null, form: r.form || (r.visionItem && r.visionItem.form) || null, instructions: r.instructions || null,
        // Something put on: how often, and whether the patient has reminders on for it.
        use: r.use || 'taken', often: r.often || null, optional: !!r.optional, reminders: r.status === 'active' })),
      noCalls: S.noCallLines(d, p),
      waiting: d.prescriptions.filter((r) => r.patientId === p.id && r.status === 'draft_unverified').map((r) => ({ id: r.id, medicine: r.medicine, dose: r.dose || '', unclear: (r.unclear || []).length, highRisk: !!r.highRiskFlag })),
      today: d.slots.filter((x) => x.patientId === p.id && x.date === today).map((x) => ({ id: x.id, slot: x.slot, time: T.SLOT_TIMES[x.slot], status: x.status,
        takenAt: x.takenAt || null, medicine: (M.rxOf(d, x.prescriptionId) || {}).medicine || '' })),
      next: next ? { slotId: next.id, rxId: nextRx ? nextRx.id : null, slot: next.slot, due: next.due, medicine: nextRx ? nextRx.medicine : '', dose: nextRx ? nextRx.dose || '' : '' } : null,
      questions: [two(ln('askIdentity', { name: p.name.split(' ')[0] })), two(ln('askConsent')), join(ln('aboutDose', doseVars), ln('askTaken', doseVars)), join(ln('justToBeSure'), ln('askTaken', doseVars))],
      lines: { unwell: join(ln('sorryUnwell'), ln('nurseComing'), ln('call108')), nurse: join(ln('nurseNow'), ln('nurseComing')), team: two(ln('tellingTeam')), bye: two(ln('goodbye')) },
      alertWords: [...new Set([...words('unwell'), ...words('doubleDose'), ...words('wantPerson')].map((w) => String(w).toLowerCase()))],
      // What the care team has from this patient right now. A flag about a sheet or a report is
      // written for the nurse (what to do at the desk), so the patient gets it in their own terms.
      flags: M.sortFlags(d.flags.filter((f) => f.patientId === p.id && f.status === 'open')).slice(0, 6)
        .map((f) => ({ id: f.id, type: f.type, label: M.FLAG_LABELS[f.type], severity: f.severity, severityLabel: M.SEVERITY_LABELS[f.severity] || null, reason: TOLD[f.type] || f.reason, words: f.words || null, at: f.createdAt })),
      reports: [...(d.selfReports || [])].filter((r) => r.patientId === p.id).reverse().slice(0, 8),
      documents: (d.documents || []).filter((x) => x.patientId === p.id).length,
    });
  });

  app.post('/api/lens/checkin', act((req, d) => {
    const p = M.patient(d, (req.body || {}).patientId);
    if (!p) throw bad('Patient not found');
    return lensStart(d, p);
  }));

  // A question from the lens, with or without a photo. Nothing is identified or answered by the
  // app: the words and the photo go to the nurse, and symptom words make the flag urgent.
  const lensQuestion = async (d, p, req, ev, n) => {
    const text = String(ev.text || '').trim().slice(0, 300);
    const image = ev.image ? String(ev.image) : null;
    if (S.photoProblem(image)) return { result: 'refused', message: S.photoProblem(image) };
    const r = text ? intents.parse(text, { lang: p.lang }) : { intent: 'question' };
    const urgentNow = NEEDS_NURSE.includes(r.intent);
    const scan = image ? await S.keepPhotos(d, req, p, [image], { source: 'lens_question' }, n) : null;
    const f = M.addFlag(d, { patientId: p.id, type: urgentNow ? 'urgent' : 'question', intent: urgentNow ? r.intent : 'question', words: text || null, scanId: scan ? scan.id : null,
      reason: image ? 'Asked from the phone lens, with a photo for the nurse to look at' : 'Asked from the phone lens' });
    selfReport(d, { patientId: p.id, kind: 'question', via: 'lens', offline: !!ev.offline, words: text || null, hasPhoto: !!image, flagId: f.id, severity: f.severity });
    return { result: urgentNow ? 'urgent' : 'question', flagId: f.id, severity: f.severity };
  };
  // What was kept on the phone with no network arrives here, oldest first. Each event carries an
  // id, so one sent twice is counted once.
  app.post('/api/lens/sync', act(async (req, d) => {
    const b = req.body || {};
    const p = M.patient(d, b.patientId);
    if (!p) throw bad('Patient not found');
    const seen = (d.lensSeen = d.lensSeen || []);
    const results = [];
    const events = (Array.isArray(b.events) ? b.events : []).slice(0, 20);
    for (const [n, ev] of events.entries()) {
      const id = String((ev && ev.id) || '');
      if (!id) continue;
      if (seen.includes(id)) { results.push({ id, result: 'duplicate' }); continue; }
      seen.push(id);
      if (seen.length > 500) seen.shift();
      if (ev.kind === 'checkin') results.push({ id, kind: 'checkin', ...lensCheckin(d, p, ev) });
      else if (ev.kind === 'question') results.push({ id, kind: 'question', ...(await lensQuestion(d, p, req, ev, n)) });
    }
    return { results };
  }));

  // ---- a strip, bottle or box held up to the camera --------------------------------------------
  // The printed words are compared with the verified prescription, and the expiry date with today.
  // A match is written down as self reported: the photo shows what was in the patient's hand, not
  // that it was swallowed. Anything else goes to the nurse with the photo.
  const onList = (rx) => (rx ? `${rx.medicine}${rx.dose ? ` ${rx.dose}` : ''}` : '');
  // What a nurse needs to hear about one pack, or null when it is a plain match. First match wins:
  // the order is the order of seriousness.
  function issueOf(c) {
    const urgent = (text) => ({ type: 'urgent', severity: 'high', intent: 'wrongMedicine', text });
    const look = (severity, text) => ({ type: 'checkTablet', severity, text });
    if (c.match === 'unread') return null;
    if (c.match === 'different') return urgent(`A pack reads ${c.printed}. That is not on the verified prescription`);
    if (c.match === 'strength_differs') return urgent(`A pack reads ${c.printed}. The verified prescription says ${onList(c.rx)}`);
    if (c.match === 'name_differs' && !c.sameContents) return urgent(`A pack reads ${c.printed}. The verified prescription says ${onList(c.rx)}: the names are close, but they are not the same medicine name`);
    // A name the readers could not agree on, or mostly torn off, is never passed as a match.
    if (c.band === 'hard') return look('medium', `A pack seems to read ${c.printed}, but it could not be read for sure${c.reasons[0] ? `: ${c.reasons[0].charAt(0).toLowerCase()}${c.reasons[0].slice(1)}` : ''}`);
    if (c.expiryStatus.status === 'expired' && !c.expiryDoubt) return urgent(`A pack reads ${c.printed}, expiry ${c.expiryStatus.text}. That date has passed`);
    if (c.match === 'name_differs') return look('medium', `A pack reads ${c.printed}. The verified prescription says ${onList(c.rx)}: the same contents, but not the same name. Check it is the one meant`);
    if (c.match === 'same_ingredient') return look('medium', `A pack reads ${c.printed}. It is another brand with the same contents as ${onList(c.rx)} on the prescription`);
    if (c.match === 'partial') return look('medium', `A pack with part of its name missing reads ${c.printed}. It looks like ${onList(c.rx)}`);
    if (c.expiryDoubt) return look('medium', `The expiry date on ${c.printed} could not be read for sure`);
    if (c.match === 'name_only') return look('low', `Showed ${onList(c.rx)}. The strength on the pack could not be read`);
    if (c.expiryStatus.status === 'soon') return look('low', `${c.printed} is on the prescription and expires in ${c.expiryStatus.text}`);
    if (c.empty) return look('low', `The ${c.printed} pack shown is empty`);
    return null;
  }
  // What one pack comes to: unsure when something was read, but not well enough to say it is or
  // is not on the list.
  const answerOf = (c) => (c.readable && c.band === 'hard' && !['different', 'strength_differs', 'name_differs'].includes(c.match) ? 'unsure' : c.match);
  const packView = (c, p) => {
    const L = lang.get(p.lang);
    const en = lang.get('en');
    return { printed: c.printed || null, match: answerOf(c), sameContents: !!c.sameContents, type: c.type, side: c.side, brand: c.brand, composition: c.composition, strength: c.strength, unit: c.unit, batch: c.batch || null,
      made: K_TEXT(c.mfg), expiry: c.expiryStatus.text || null, expiryStatus: c.expiryDoubt ? 'unsure' : c.expiryStatus.status, unitsLeft: c.unitsLeft, unitsTotal: c.unitsTotal, empty: !!c.empty,
      handNotes: c.handNotes || null, partial: !!c.partial, readable: !!c.readable, note: c.note || null, score: c.score, band: c.band, bandLabel: c.bandLabel, reasons: c.reasons,
      medicine: c.rx ? { id: c.rx.id, medicine: c.rx.medicine, dose: c.rx.dose || '', relation: c.rx.relation || 'after', slots: c.rx.slots,
        slotNames: c.rx.slots.map((x) => ({ text: (L.slots || {})[x] || en.slots[x], en: en.slots[x] })) } : null };
  };
  const K_TEXT = (monthYear) => (monthYear ? `${String(monthYear.month).padStart(2, '0')}/${monthYear.year}` : null);

  app.post('/api/lens/strip', async (req, res, next) => {
    const b = req.body || {};
    const image = b.image ? String(b.image) : null;
    if (S.photoProblem(image)) { res.status(400).json({ error: S.photoProblem(image) }); return; }
    try { req.packRead = await vision.readPack({ image, fixture: b.fixture, live: b.live }); next(); } catch (err) { next(err); }
  }, act(async (req, d) => {
    const b = req.body || {};
    const p = M.patient(d, b.patientId);
    if (!p) throw bad('Patient not found');
    const image = b.image ? String(b.image) : null;
    const regimen = d.prescriptions.filter(liveRx(p));
    let read = req.packRead;
    // The simulation holds up the pack for one named medicine on the list: a sample reading of it.
    if (b.fixture === 'match' && read.mode !== 'live') {
      const rx = regimen.find((r) => r.id === b.medicineId) || regimen[0];
      const strength = (/(\d+(?:\.\d+)?)/.exec((rx && rx.dose) || '') || [])[1] || '';
      if (rx) read = { mode: 'fixture', provider: 'deterministic-fixture', kind: 'medicine_pack', problems: [], steps: [],
        packs: [{ ...vision.normalizePack({ pack_type: 'strip', side: 'back', brand: `${rx.medicine} Tablets IP`, composition: [{ name: rx.medicine, strength, unit: 'mg' }], readable: true, confidence: 0.95 }), facts: {} }] };
    }
    const { mode, provider } = read;
    // The reader may say the photo is something else: it is sent to the right place, not guessed at.
    if (read.kind !== 'medicine_pack' && !read.packs.some((x) => x.readable)) return { match: 'wrong_kind', kind: read.kind, mode, provider, packs: [], readable: false, flag: null };
    const packs = read.packs.map((x) => vision.checkPack(x, regimen, T.dateOf(d.clock), x.facts));
    const words = String(b.text || '').trim().slice(0, 300);
    const said = words ? intents.parse(words, { lang: p.lang }) : null;
    const worried = !!said && NEEDS_NURSE.includes(said.intent);
    const found = packs.map((pack) => ({ pack, issue: issueOf(pack) })).filter((x) => x.issue).sort((x, y) => SEVERITY.indexOf(x.issue.severity) - SEVERITY.indexOf(y.issue.severity));
    const issues = found.map((x) => x.issue);
    const unread = !packs.some((x) => x.readable);
    // The pack the answer is about: the one a nurse most needs to see, else the first that was read.
    const lead = (found[0] || {}).pack || packs.find((x) => x.readable) || packs[0] || vision.checkPack(vision.normalizePack({}), regimen, T.dateOf(d.clock));
    const printed = packs.filter((x) => x.printed).map((x) => x.printed).join('; ');
    const photo = async () => (image ? (await S.keepPhotos(d, req, p, [image], { source: 'lens_strip' })).id : null);
    // The same thing shown or said again within a few minutes joins the flag that is already open:
    // a patient who taps twice, or holds the same pack up again, does not fill the nurse's board.
    // A call may have asked for this photo (flow.askPhoto: "not sure it is the right medicine").
    // What the photo shows then joins that same flag, so the nurse has one item with the
    // patient's words, the photo and what was read from it, at the more serious of the two levels.
    const asked = d.flags.find((x) => x.status === 'open' && x.patientId === p.id && x.intent === 'checkMedicine' && !x.photoAt);
    const answerAsked = (scanId, text, more = {}) => Object.assign(asked, { ...more, scanId, photoAt: d.clock, reason: `${asked.reason}. Photo sent: ${text.charAt(0).toLowerCase()}${text.slice(1)}` });
    const raise = async (f) => {
      const same = d.flags.find((x) => x.status === 'open' && x.patientId === p.id && x.type === f.type && x.reason === f.reason && (x.words || null) === (f.words || null)
        && x.createdAt >= T.addMinutes(d.clock, -RETRY_MINUTES));
      if (same) return same;
      const made = M.addFlag(d, { patientId: p.id, ...f, scanId: await photo() });
      if (!asked) return made;
      d.flags.splice(d.flags.indexOf(made), 1);
      const worse = M.SEVERITY_ORDER[made.severity] < M.SEVERITY_ORDER[asked.severity] ? made.severity : asked.severity;
      return answerAsked(made.scanId, made.reason, { type: made.type, severity: worse, words: [...new Set([asked.words, made.words].filter(Boolean))].join(' / ') || null });
    };
    let flag = null;
    if (worried) {
      flag = await raise({ type: 'urgent', intent: said.intent, words, reason: `Said this while showing a medicine to the phone lens${printed ? `. The pack reads ${printed}` : ''}` });
    } else if (issues.length) {
      flag = await raise({ type: issues[0].type, intent: issues[0].intent, severity: issues[0].severity, words: words || null, reason: `Shown to the phone lens. ${issues.map((x) => x.text).join('. ')}` });
    } else if (unread) {
      // A photo that could not be read is first the patient's to take again. It goes to the nurse
      // when they ask, on the second try in a row, or at once when no reader is set up here (taking
      // it again would not help).
      const before = [...(d.selfReports || [])].reverse().find((r) => r.patientId === p.id && r.kind === 'strip');
      const again = !!before && before.match === 'unread' && !before.flagId && before.at >= T.addMinutes(d.clock, -RETRY_MINUTES);
      const noReader = !!image && !b.fixture && !vision.canRead();
      if (b.sendAnyway === true || again || noReader) {
        flag = await raise({ type: 'checkTablet', severity: 'medium', words: words || null, reason: 'Showed a medicine to the phone lens. The photo could not be read: please look at it' });
      }
    }
    // The photo asked for on the call matches the list: the nurse still sees it, with the photo.
    if (asked && !flag && !unread) flag = answerAsked(await photo(), `the pack reads ${printed || onList(lead.rx)}, which is on the checked prescription`);
    const waiting = [...d.calls].reverse().find((c) => c.patientId === p.id && c.wantPhoto && !c.photoSent);
    if (waiting && (flag || !unread)) waiting.photoSent = d.clock;
    const match = worried ? 'worried' : answerOf(lead);
    const report = selfReport(d, { patientId: p.id, kind: 'strip', via: 'lens', match, sameContents: lead.sameContents || undefined, printed: printed || null, medicine: onList(lead.rx) || null, packs: packs.length,
      expiry: lead.expiryStatus.status === 'expired' ? 'expired' : null, words: words || null, mode, provider, flagId: flag ? flag.id : null, severity: flag ? flag.severity : null });
    const view = packView(lead, p);
    return { ...view, match, mode, provider, confidence: lead.confidence, packs: packs.map((x) => packView(x, p)), problems: read.problems || [], retry: unread && !worried && !flag,
      flag: flag ? { id: flag.id, severity: flag.severity, severityLabel: M.SEVERITY_LABELS[flag.severity] } : null, reportId: report.id, asked: !!asked };
  }));

  // ---- simulation: one made-up patient taken through the whole loop on the Lens screen. What a
  // run creates is marked, so starting again clears only what the last run made.
  const clearSim = (d, req) => {
    const ids = new Set(d.patients.filter((p) => p.simulation).map((p) => p.id));
    if (!ids.size) return 0;
    const gone = (x) => ids.has(x.patientId);
    for (const scan of (d.scans || []).filter(gone)) S.dropPhotos(d, req, scan);
    for (const doc of (d.documents || []).filter(gone)) req.dropDocs.push(...[doc.blobKey, doc.rowsKey].filter(Boolean));
    d.patients = d.patients.filter((p) => !ids.has(p.id));
    for (const k of ['prescriptions', 'slots', 'calls', 'flags', 'misheard', 'scans', 'selfReports', 'devices', 'readings', 'documents']) {
      if (Array.isArray(d[k])) d[k] = d[k].filter((x) => !gone(x));
    }
    return ids.size;
  };
  app.post('/api/lens/sim/start', act((req, d) => {
    const cleared = clearSim(d, req);
    const p = {
      id: M.nextId(d, 'pat'), name: 'Ramesh Kumar', age: 58, lang: 'te', phoneType: 'smart', phone: keys.deskPhone() || '+91 90000 00058',
      notes: 'Made by the Lens simulation', shareWithFamily: true, family: { name: 'Kavya', relation: 'Daughter', phone: '', note: '' },
      consent: { calls: true, stopInfo: true, language: 'te', recordedBy: 'Nurse Asha (simulation)', at: d.clock },
      verified: false, callsStopped: false, createdAt: d.clock, simulation: true,
    };
    d.patients.push(p);
    // liveReader: whether a sheet photographed now would be read by the live readers, so the
    // simulation can read its sheet for real while the viewer watches.
    return { patient: p, cleared, liveReader: vision.canRead() };
  }));
  app.post('/api/lens/sim/clear', act((req, d) => ({ cleared: clearSim(d, req) })));
};
