// The Lens simulation: one made-up patient taken through the whole loop, on the real screens and
// rules. A nurse photographs a sheet, it is read, the nurse checks it, the medicines reach the
// patient's phone, a dose is confirmed hands-free, and then something goes wrong and the nurse is
// told. Nothing here is faked on the page: each step calls the same API the screens use.
import { post, esc, icon, status, imageFromUrl, SAMPLE_SHEETS, SAMPLE_PACKS, rxRow, reportLine, headerLine, sheetScore, SLOT_LABEL } from './lib.js';

export const SIM_STEPS = [
  ['The nurse photographs the prescription', 'At the hospital desk, Nurse Asha holds a phone over the paper sheet. Nothing is typed.'],
  ['The sheet is read and scored', 'Sarvam OCR reads the text, then Gemini and ChatGPT read the photo and their readings are compared line by line. This simulation uses a sample reading, so it runs the same every time.'],
  ['Drafts wait on the Nurse board', 'Four medicines with set times become drafts. One is only for when needed, so it gets no calls.'],
  ['The nurse checks each line against the photo', 'The dose corrected by hand is marked. Calls can start only after the nurse ticks it as checked.'],
  ['The medicines reach the patient\'s phone', 'Ramesh sees the four medicines the nurse confirmed. The photo of the sheet is deleted.'],
  ['Dose time, hands-free', 'Care Taker says it is calling from the clinic on the sheet, and asks in Telugu. Ramesh shows the pack and says yes twice. It is logged as taken, self reported.'],
  ['Something is wrong', 'At the next dose Ramesh says he has chest pain. Nothing is logged as taken, and the nurse gets an emergency flag with his words.'],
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

// h: the few handles the Lens screen gives the simulation (see startSim in screens/lens.js).
export function runSimulation(h) {
  const s = { step: 0, paused: false, stopped: false, skip: false, done: false, halted: false, error: '', panel: '' };
  let open = null; // a check-in left open if the run is stopped half way
  const hold = async (ms) => {
    const end = Date.now() + ms;
    while (s.paused || Date.now() < end) {
      if (s.stopped || !h.alive()) throw new Stopped();
      if (s.skip) { s.skip = false; break; }
      await wait(100);
    }
    if (s.stopped || !h.alive()) throw new Stopped();
  };
  const go = (n, panel) => { s.step = n; if (panel !== undefined) s.panel = panel; h.draw(); };
  const caption = (text) => h.setView({ lines: [{ text, en: '' }], you: '' });

  (async () => {
    await wait(0);
    try {
      // 1. The nurse photographs the sheet.
      go(0, `${head('At the hospital desk', 'Hospital desk, on a phone')}<p>The nurse does not copy the sheet by hand. One photo starts everything that follows.</p>`);
      const { patient } = await post('/api/lens/sim/start');
      await h.setPatient(patient.id);
      h.draw();
      const image = await imageFromUrl(SAMPLE_SHEETS[0].src);
      h.setView({ kind: 'still', src: image, fit: true, tag: 'Nurse desk phone', lines: [{ text: 'Nurse Asha photographs the prescription of Ramesh Kumar.', en: '' }], you: '' });
      await hold(4500);

      // 2. The sheet is read.
      go(1);
      const read = await post('/api/prescriptions/scan/preview', { patientId: patient.id, image, fixture: 'cardiology', live: false, lang: 'te' });
      go(1, `${head('What was read', 'Sample reading')}<p><span class="small muted">From the top of the sheet</span><br><strong>${esc(headerLine(read.header))}</strong></p>${sheetScore(read.sheet)}<ul class="ct-rxrows">${read.items.map(rxRow).join('')}</ul>`);
      caption(`Five lines are read, each with a score. The sheet is from ${read.header.hospital}, so the calls will say so. One dose was corrected by hand: it is marked for a second look.`);
      await hold(7500);

      // 3. Drafts on the Nurse board.
      const scan = await post('/api/prescriptions/scan', { patientId: patient.id, all: true, source: 'nurse_scan', by: NURSE, image, fixture: 'cardiology', items: read.items, header: read.header, mode: read.mode, provider: read.provider, problems: read.problems, sheetNotes: read.sheetNotes });
      await h.reload();
      go(2, draftsPanel(scan.drafts, scan.asNeeded, []));
      caption('Nothing is called yet. Four drafts wait on the Nurse board.');
      await hold(5500);

      // 4. The nurse checks every line.
      go(3);
      caption('Nurse Asha compares each line with the photo and ticks the corrected dose as checked.');
      const okd = [];
      for (const d of scan.drafts) {
        await hold(1100);
        await post(`/api/verify/${d.id}`, { nurse: NURSE, ack: true });
        okd.push(d.id);
        s.panel = draftsPanel(scan.drafts, scan.asNeeded, okd);
        await h.reload();
        h.draw();
      }
      await hold(3500);

      // 5. The medicines reach the patient's phone.
      await h.reload();
      go(4, medsPanel(h.getPack()));
      h.setView({ kind: 'idle', idle: 'Ramesh\'s phone', tag: '', lines: [{ text: 'The photo is deleted. Ramesh\'s phone shows the four medicines the nurse confirmed.', en: '' }], you: '' });
      await hold(5500);

      // 6. A dose check-in, hands-free, with the pack shown to the camera.
      const said = [];
      const title = 'Ramesh answers, hands-free';
      const turn = async (c, ms) => {
        said.push({ who: 'bot', lines: c.turn.say });
        s.panel = talkPanel(title, said);
        h.setView({ lines: c.turn.say, you: '' });
        h.draw();
        await hold(ms);
      };
      const reply = async (c, text, en) => {
        said.push({ who: 'you', text, en });
        s.panel = talkPanel(title, said);
        h.setView({ you: `Ramesh: ${text}` });
        h.draw();
        await hold(1600);
        return post(`/api/calls/${c.id}/reply`, { text, via: 'voice' });
      };
      go(5, talkPanel(title, said));
      h.setView({ kind: 'idle', idle: 'Ramesh\'s phone, at dose time', tag: '', lines: [], you: '' });
      const next = h.getPack().next;
      let c = await post('/api/lens/checkin', { patientId: patient.id });
      open = c;
      await turn(c, 4500);
      c = await reply(c, 'అవును', 'Yes');
      await turn(c, 3200);
      c = await reply(c, 'అవును', 'Yes');
      await turn(c, 4200);
      c = await reply(c, 'ఆ... వేసుకున్నాను', 'Yes, I have taken it');
      await turn(c, 4200);
      const sample = next && SAMPLE_PACKS.find((x) => !x.real && x.key === String(next.medicine).toLowerCase());
      if (sample && c.status !== 'ended') {
        const photo = await imageFromUrl(sample.src);
        h.setView({ kind: 'still', src: photo, fit: false, tag: 'Phone camera', lines: [{ text: 'Ramesh holds the pack up to the camera.', en: '' }], you: '' });
        await hold(2600);
        const r = await post('/api/lens/strip', { patientId: patient.id, image: photo, fixture: 'match', medicineId: next.rxId, live: false });
        said.push({ who: 'note', text: reportLine({ kind: 'strip', match: r.match, printed: r.printed }).text });
        s.panel = talkPanel(title, said);
        caption(`The pack reads ${r.printed}. It is on the checked prescription.`);
        await h.reload();
        h.draw();
        await hold(4500);
      }
      if (c.status !== 'ended') c = await reply(c, 'అవును', 'Yes');
      said.push({ who: 'bot', lines: c.turn.say });
      open = null;
      s.panel = talkPanel(title, said, result('ok', 'check', '<p><strong>Logged as taken, self reported.</strong> Ramesh said yes, and yes again when it was read back. The pack matched.</p>'));
      h.setView({ kind: 'idle', idle: 'Ramesh\'s phone', tag: '', lines: c.turn.say, you: '' });
      await h.reload();
      h.draw();
      await hold(6500);

      // 7. Something is wrong: the nurse is told at once.
      const said2 = [];
      const title2 = 'The next dose';
      const turn2 = async (cc, ms) => { said2.push({ who: 'bot', lines: cc.turn.say }); s.panel = talkPanel(title2, said2); h.setView({ lines: cc.turn.say, you: '' }); h.draw(); await hold(ms); };
      const reply2 = async (cc, text, en) => { said2.push({ who: 'you', text, en }); s.panel = talkPanel(title2, said2); h.setView({ you: `Ramesh: ${text}` }); h.draw(); await hold(1600); return post(`/api/calls/${cc.id}/reply`, { text, via: 'voice' }); };
      go(6, talkPanel(title2, said2));
      h.setView({ kind: 'idle', idle: 'Ramesh\'s phone, at the next dose', tag: '', lines: [], you: '' });
      c = await post('/api/lens/checkin', { patientId: patient.id });
      open = c;
      await turn2(c, 2600);
      c = await reply2(c, 'అవును', 'Yes');
      await turn2(c, 2200);
      c = await reply2(c, 'అవును', 'Yes');
      await turn2(c, 3200);
      c = await reply2(c, 'వేసుకున్నాను, కానీ ఛాతీ నొప్పిగా ఉంది', 'I took it, but I have chest pain');
      said2.push({ who: 'bot', lines: c.turn.say });
      open = null;
      await h.reload();
      const flag = (h.getPack().flags || [])[0];
      s.panel = talkPanel(title2, said2, result('urgent', 'alert', `<p><strong>Not logged as taken.</strong> The nurse sees ${flag && flag.severityLabel ? `an ${esc(flag.severityLabel)} flag` : 'a flag'} at the top of the board, with his exact words.</p>`));
      h.setView({ lines: c.turn.say, you: '' });
      h.draw();
      await hold(7000);
      s.done = true;
    } catch (err) {
      if (!(err instanceof Stopped)) s.error = (err && err.message) || 'Something went wrong.';
      else s.halted = true;
      s.done = true;
      if (open && open.status !== 'ended') post(`/api/calls/${open.id}/hangup`).catch(() => {});
    }
    if (h.alive()) { await h.reload(); h.draw(); }
  })();
  return s;
}
