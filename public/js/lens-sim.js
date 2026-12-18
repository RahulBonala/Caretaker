// The Lens simulation: one made-up patient taken through the whole loop, on the real screens and
// rules, running by itself. A nurse photographs a sheet; it is read while you watch (by the live
// readers when they are set up, else from the sample's own reading); the nurse checks it; the
// medicines reach the patient's phone; Care Taker asks about a dose out loud and you answer for
// the patient, by voice or by a tap; then something goes wrong and the nurse is told.
// Nothing here is faked on the page: each step calls the same API the screens use.
import { post, postStream, esc, icon, status, imageFromUrl, SAMPLE_SHEETS, SAMPLE_PACKS, rxRow, reportLine, headerLine, sheetScore, readSteps, readProgress, readBy, SLOT_LABEL } from './lib.js';

// Each step: its short name for the row of steps, and what is happening, in one line.
export const SIM_STEPS = [
  ['Photo', 'At the hospital desk a nurse photographs the paper sheet. Nothing is typed.'],
  ['Read', 'The photo is read into lines: first the text on the page, then two readers that are compared line by line.'],
  ['Nurse checks', 'Every line waits as a draft until a nurse has checked it against the photo. No call is made before that.'],
  ['On the phone', 'The checked medicines reach the patient\'s phone, and the photo of the sheet is deleted.'],
  ['Dose call', 'Care Taker asks about the dose out loud. Answer for the patient: say yes or no, or tap an answer.'],
  ['Needs a nurse', 'At the next dose the patient says something is wrong. Nothing is logged, and the nurse is told at once.'],
];
const NURSE = 'Nurse Asha (simulation)';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
class Stopped extends Error {}

const head = (title, sub) => `<div class="ct-card__head"><h2>${esc(title)}</h2><p>${esc(sub)}</p></div>`;
const tick = (on) => (on ? status('taken', 'Checked by the nurse') : status('later', 'Waiting for the nurse'));
function draftsPanel(drafts, asNeeded, okd) {
  return `${head('On the Nurse board', okd.length === drafts.length ? 'All confirmed' : 'No calls yet')}
    <ul class="ct-list ct-list--top">${drafts.map((d) => `<li><span><strong>${esc(d.medicine)} ${esc(d.dose)}</strong><br><span class="small muted">${esc(d.meaning || '')}</span>
      ${d.readNote ? `<br><span class="small ct-rxrow__note">${esc(d.readNote)}</span>` : ''}</span>${tick(okd.includes(d.id))}</li>`).join('')}
    ${asNeeded.map((i) => `<li><span><strong>${esc(i.drug_name)} ${esc(i.strength)} ${esc(i.unit)}</strong><br><span class="small muted">Only when needed. Kept for the nurse to see.</span></span>${status('pending', 'No calls')}</li>`).join('')}</ul>`;
}
function medsPanel(pack) {
  return `${head('On Ramesh\'s phone', 'From the sheet the nurse checked')}
    <ul class="ct-list ct-list--top">${pack.regimen.map((r) => `<li><span><strong>${esc(r.medicine)} ${esc(r.dose)}</strong><br><span lang="${esc(pack.patient.lang)}">${esc(r.slotNames.map((x) => x.text).join(', '))}</span>
      <br><span class="small muted">${esc(r.slots.map((x) => (SLOT_LABEL[x] || x).replace(/^After /, r.relation === 'before' ? 'Before ' : 'After ')).join(', '))}</span></span>${status('taken', 'Checked')}</li>`).join('')}</ul>`;
}
// The conversation so far: Care Taker's lines in the patient's language with English under them,
// what Ramesh said, and what was noted.
function talkPanel(title, said, end = '') {
  return `${head(title, 'The same questions as a dose call')}
    <ol class="ct-talk">${said.map((x) => (x.who === 'bot'
    ? `<li class="ct-talk__bot"><p lang="${esc(x.lines[0].lang || 'te')}">${esc(x.lines.map((l) => l.text).join(' '))}</p><p class="small muted">${esc(x.lines.map((l) => l.en).join(' '))}</p></li>`
    : x.who === 'you' ? `<li class="ct-talk__you"><p lang="te">${esc(x.text)}</p><p class="small muted">${esc(x.en)}</p></li>`
      : `<li class="ct-talk__note">${icon('camera')}<p class="small">${esc(x.text)}</p></li>`)).join('')}</ol>${end}`;
}
const result = (kind, ic, html) => `<div class="ct-notice ct-notice--${kind}">${icon(ic)}<div>${html}</div></div>`;

// What a read looks like while it happens: how far it has come, each reader as it answers, and
// the text found on the page, shown as soon as there is some.
function readingPanel(steps, live) {
  const text = [...steps].reverse().find((x) => x.state === 'text' && x.text);
  const at = readProgress(steps);
  return `${head('Reading the photo', live ? 'Live, as it happens' : 'Sample reading')}
    <div class="ct-progress-steps ct-progress-steps--live" data-p="${at}" role="progressbar" aria-label="How far the read has come" aria-valuemin="0" aria-valuemax="4" aria-valuenow="${at}"><span class="ct-progress-steps__fill"></span></div>
    ${readSteps(steps.filter((x) => x.state !== 'text'))}
    ${text ? `<div><p class="small muted">Text found on the page</p><pre class="ct-simtext">${esc(text.text.split('\n').filter((l) => l.trim()).slice(0, 9).join('\n'))}</pre></div>` : ''}`;
}
const usable = (r) => !!r && (r.items || []).some((i) => i.drug_name && i.schedule === 'timed' && (i.slots || []).length);
// A draft the simulated nurse can confirm as it stands. One with no time of day or no number of
// days is left waiting: only a real nurse may choose those.
const complete = (d) => (d.slots || []).length > 0 && !d.daysNeeded;

// What the patient may answer at each question, in Telugu with English under it. The first one is
// what the simulation answers by itself when nothing is heard.
const ANSWERS = {
  identity: [['అవును', 'Yes'], ['కాదు', 'No, wrong person']],
  consent: [['అవును', 'Yes'], ['తర్వాత', 'Call later']],
  ask: [['ఆ... వేసుకున్నాను', 'Yes, I have taken it'], ['లేదు', 'No, not yet']],
  confirm: [['అవును', 'Yes'], ['లేదు', 'No']],
};
const answersFor = (stage) => ANSWERS[stage] || ANSWERS.confirm;
const OUTCOME = {
  taken: ['ok', 'check', '<strong>Logged as taken, self reported.</strong> The patient said yes, and yes again when it was read back.'],
  postponed: ['warn', 'clock', '<strong>Not logged.</strong> The patient asked to be called later, so the dose stays open and the call comes again.'],
  urgent: ['urgent', 'alert', '<strong>Not logged as taken.</strong> A nurse has been told, with the patient\'s own words.'],
};

// h: the few handles the Lens screen gives the simulation (see startSim in screens/lens.js).
export function runSimulation(h) {
  // asking: it is the patient's turn, and options holds the answers that can be tapped (the Lens
  // screen draws them in the bar at the top, where they are in view whatever the page shows).
  const s = { step: 0, paused: false, stopped: false, done: false, halted: false, error: '', panel: '', now: '', asking: false, options: [], answer: null };
  let open = null; // a check-in left open if the run is stopped half way
  const check = () => { if (s.stopped || !h.alive()) throw new Stopped(); };
  const hold = async (ms) => {
    let end = Date.now() + ms;
    while (Date.now() < end) {
      check();
      if (s.paused) end += 100;
      await wait(100);
    }
    check();
  };
  const go = (n, panel) => { s.step = n; s.now = ''; if (panel !== undefined) s.panel = panel; h.draw(); };
  const now = (text) => { s.now = text; h.draw(); };
  const caption = (text) => h.setView({ lines: [{ text, en: '' }], you: '' });
  // Care Taker's lines are shown and said out loud. The hold keeps them on screen long enough to
  // read where the browser has no voice.
  const say = async (lines) => {
    h.setView({ lines, you: '' });
    const words = lines.map((l) => l.en || l.text).join(' ').split(/\s+/).length;
    await Promise.all([h.speak(lines), hold(Math.min(6000, 900 + words * 170))]);
    check();
  };
  // The patient's turn: a spoken answer, a tapped one, or after a wait the first answer on the list.
  const ask = async (stage, prompt) => {
    s.answer = null;
    s.options = answersFor(stage);
    s.asking = true;
    h.draw();
    h.listen(prompt, 5500).then((text) => { if (text && s.asking && !s.answer) s.answer = { text, how: 'heard' }; });
    let end = Date.now() + 7500;
    while (!s.answer && Date.now() < end) { check(); if (s.paused) end += 100; await wait(100); }
    s.asking = false;
    h.stopListening();
    h.draw();
    const [text, en] = s.options[0];
    return s.answer || { text, en, how: 'auto' };
  };

  (async () => {
    await wait(0);
    try {
      // 1. The nurse photographs the sheet.
      go(0, `${head('At the hospital desk', 'On the nurse\'s phone')}<p>The nurse does not copy the sheet by hand. One photo starts everything that follows.</p>`);
      const { patient, liveReader } = await post('/api/lens/sim/start');
      await h.setPatient(patient.id);
      h.draw();
      const image = await imageFromUrl(SAMPLE_SHEETS[0].src);
      h.setView({ kind: 'still', src: image, fit: true, tag: 'Nurse desk phone', lines: [{ text: 'Nurse Asha photographs the prescription of Ramesh Kumar.', en: '' }], you: '' });
      now('Photo taken. Sending it to be read.');
      await hold(2600);

      // 2. The sheet is read, live when the readers are set up. A live read that brings back
      // nothing a call could be made from gives way to the sample's own reading, and says so.
      go(1, readingPanel([], liveReader));
      h.scanning(true);
      const steps = [];
      const began = Date.now();
      let read = null;
      let fellBack = '';
      if (liveReader) {
        now('Sarvam OCR, Gemini and ChatGPT are reading the photo now.');
        try {
          read = await postStream('/api/prescriptions/scan/preview', { patientId: patient.id, image, lang: 'te' }, (step) => { steps.push(step); s.panel = readingPanel(steps, true); h.draw(); });
        } catch (err) { read = null; fellBack = `The live readers did not answer (${(err && err.message) || 'no reply'}).`; }
        check();
        if (read && !usable(read)) { read = null; fellBack = 'The live readers did not bring back lines a call could be made from.'; }
      }
      if (!read) {
        now(liveReader ? `${fellBack} Using the sample's own reading instead.` : 'No reader key is set on this server, so this run uses the sample\'s own reading.');
        read = await post('/api/prescriptions/scan/preview', { patientId: patient.id, image, fixture: 'cardiology', live: false, lang: 'te' });
        await hold(liveReader ? 2500 : 1200);
      }
      h.scanning(false);
      const took = ((Date.now() - began) / 1000).toFixed(0);
      const named = read.items.filter((i) => i.drug_name);
      s.panel = `${head('What was read', read.mode === 'fixture' ? 'Sample reading' : `Read live in ${took} s`)}
        <p><span class="small muted">From the top of the sheet</span><br><strong>${esc(headerLine(read.header))}</strong></p>${sheetScore(read.sheet)}
        <ul class="ct-rxrows ct-arrive">${read.items.map(rxRow).join('')}</ul>`;
      now(`${named.length} ${named.length === 1 ? 'line' : 'lines'} read, each with a score. ${readBy(read.mode, read.provider)}.`);
      caption(`${named.length} lines are read from the photo, each with a score${read.header && read.header.hospital ? `. The sheet is from ${read.header.hospital}, so the calls will say so` : ''}.`);
      await hold(7000);

      // 3. Drafts on the Nurse board, then the nurse checks each line.
      const fixture = read.mode === 'fixture' ? 'cardiology' : undefined;
      const scan = await post('/api/prescriptions/scan', { patientId: patient.id, all: true, source: 'nurse_scan', by: NURSE, image, fixture, items: read.items, header: read.header, mode: read.mode, provider: read.provider, problems: read.problems, sheetNotes: read.sheetNotes, confirmed: true });
      await h.reload();
      go(2, draftsPanel(scan.drafts, scan.asNeeded, []));
      now(`${scan.drafts.length} drafts wait on the Nurse board. Nothing is called yet.`);
      caption('Nurse Asha compares each line with the photo before any call can start.');
      await hold(3200);
      const okd = [];
      for (const d of scan.drafts) {
        await hold(1000);
        if (!complete(d)) continue;
        try { await post(`/api/verify/${d.id}`, { nurse: NURSE, ack: true, ackSheet: true }); } catch { continue; }
        okd.push(d.id);
        s.panel = draftsPanel(scan.drafts, scan.asNeeded, okd);
        now(`Checked ${okd.length} of ${scan.drafts.length}.`);
        await h.reload();
        h.draw();
      }
      if (!okd.length) throw new Error('No line on this reading could be confirmed without a nurse choosing its times. Run it again.');
      const left = scan.drafts.length - okd.length;
      now(`${okd.length} confirmed by the nurse.${left ? ` ${left} left for a real nurse: the sheet gave no time of day or number of days.` : ''} Calls can start now.`);
      await hold(3000);

      // 4. The medicines reach the patient's phone.
      await h.reload();
      go(3, medsPanel(h.getPack()));
      now('The photo of the sheet is deleted. The phone shows only what the nurse confirmed.');
      h.setView({ kind: 'idle', idle: 'Ramesh\'s phone', tag: '', lines: [{ text: `Ramesh's phone shows the ${okd.length} ${okd.length === 1 ? 'medicine' : 'medicines'} the nurse confirmed.`, en: '' }], you: '' });
      await hold(4500);

      // 5. A dose check-in, out loud. Whoever is watching answers for the patient; the call goes
      // wherever the answers take it, by the same rules as a real dose call.
      const said = [];
      const title = 'Dose call: you answer for Ramesh';
      const talk = (end = '') => talkPanel(title, said, end);
      go(4, talk());
      h.setView({ kind: 'idle', idle: 'Ramesh\'s phone, at dose time', tag: '', lines: [], you: '' });
      const next = h.getPack().next;
      let c = await post('/api/lens/checkin', { patientId: patient.id });
      open = c;
      let shownPack = false;
      for (let turns = 0; c.status !== 'ended' && turns < 10; turns += 1) {
        said.push({ who: 'bot', lines: c.turn.say });
        s.panel = talk();
        now('Care Taker is speaking.');
        await say(c.turn.say);
        // At the read-back the patient holds the pack up: what is printed on it is checked too.
        const sample = !shownPack && c.stage === 'confirm' && next && SAMPLE_PACKS.find((x) => !x.real && x.key === String(next.medicine).toLowerCase());
        if (sample) {
          shownPack = true;
          const photo = await imageFromUrl(sample.src);
          h.setView({ kind: 'still', src: photo, fit: false, tag: 'Phone camera', lines: [{ text: 'Ramesh holds the pack up to the camera.', en: '' }], you: '' });
          h.scanning(true);
          now('Reading what is printed on the pack.');
          const r = await post('/api/lens/strip', { patientId: patient.id, image: photo, fixture: 'match', medicineId: next.rxId, live: false });
          await hold(1800);
          h.scanning(false);
          said.push({ who: 'note', text: reportLine({ kind: 'strip', match: r.match, printed: r.printed }).text });
          caption(`The pack reads ${r.printed}. It is on the checked prescription.`);
          await h.reload();
          await hold(2400);
          h.setView({ kind: 'idle', idle: 'Ramesh\'s phone, at dose time', tag: '', lines: c.turn.say, you: '' });
        }
        now('Listening. With no answer in a few seconds, the first one is given for you.');
        const a = await ask(c.stage, c.turn.say.map((l) => l.text).join(' '));
        said.push({ who: 'you', text: a.text, en: a.how === 'heard' ? 'Heard from the microphone' : a.how === 'auto' ? `${a.en} (nothing was heard, so the simulation answered)` : a.en || 'Tapped' });
        h.setView({ you: `Ramesh: ${a.text}` });
        s.panel = talk();
        h.draw();
        await hold(700);
        c = await post(`/api/calls/${c.id}/reply`, { text: a.text, via: a.how === 'heard' ? 'voice' : 'text' });
      }
      said.push({ who: 'bot', lines: c.turn.say });
      open = null;
      const [kind, ic, html] = OUTCOME[c.outcome] || ['warn', 'question', '<strong>Not logged as taken.</strong> The call ended without a clear yes, so nothing was written down.'];
      s.panel = talk(result(kind, ic, `<p>${html}</p>`));
      now(c.outcome === 'taken' ? 'Dose logged, self reported.' : 'The call ended. Nothing was logged without a clear yes.');
      await say(c.turn.say);
      h.setView({ kind: 'idle', idle: 'Ramesh\'s phone', tag: '', lines: c.turn.say, you: '' });
      await h.reload();
      h.draw();
      await hold(4500);

      // 6. Something is wrong: this one is played out, so the emergency path is always shown.
      const said2 = [];
      const title2 = 'The next dose: Ramesh is unwell';
      const turn2 = async (cc) => { said2.push({ who: 'bot', lines: cc.turn.say }); s.panel = talkPanel(title2, said2); h.draw(); await say(cc.turn.say); };
      const reply2 = async (cc, text, en) => { said2.push({ who: 'you', text, en }); s.panel = talkPanel(title2, said2); h.setView({ you: `Ramesh: ${text}` }); h.draw(); await hold(1500); return post(`/api/calls/${cc.id}/reply`, { text, via: 'voice' }); };
      go(5, talkPanel(title2, said2));
      now('This call is played out: Ramesh\'s answers are part of the simulation.');
      h.setView({ kind: 'idle', idle: 'Ramesh\'s phone, at the next dose', tag: '', lines: [], you: '' });
      c = await post('/api/lens/checkin', { patientId: patient.id });
      open = c;
      await turn2(c);
      c = await reply2(c, 'అవును', 'Yes');
      await turn2(c);
      c = await reply2(c, 'అవును', 'Yes');
      await turn2(c);
      c = await reply2(c, 'వేసుకున్నాను, కానీ ఛాతీ నొప్పిగా ఉంది', 'I took it, but I have chest pain');
      said2.push({ who: 'bot', lines: c.turn.say });
      open = null;
      await h.reload();
      const flag = (h.getPack().flags || [])[0];
      s.panel = talkPanel(title2, said2, result('urgent', 'alert', `<p><strong>Not logged as taken.</strong> The nurse sees ${flag && flag.severityLabel ? `an ${esc(flag.severityLabel)} flag` : 'a flag'} at the top of the board, with his exact words.</p>`));
      now('The nurse has been told. Nothing was logged as taken.');
      await say(c.turn.say);
      h.draw();
      await hold(3000);
      s.done = true;
    } catch (err) {
      if (!(err instanceof Stopped)) s.error = (err && err.message) || 'Something went wrong.';
      else s.halted = true;
      s.done = true;
      s.asking = false;
      h.scanning(false);
      h.stopListening();
      if (open && open.status !== 'ended') post(`/api/calls/${open.id}/hangup`).catch(() => {});
    }
    if (h.alive()) { await h.reload(); h.draw(); }
  })();
  return s;
}
