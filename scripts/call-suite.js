'use strict';
// Real-browser call suite for the #phone screen: a full dose call in English and in Telugu, the
// decline (ring stops in under a second, missed call on the lock screen), the live captions
// (one bubble per turn, auto-scroll to the newest), and no clipped text at 375 px and 1280 px.
//   npm run call-suite
const fs = require('fs');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'caretaker-callsuite-'));
for (const k of ['SARVAM_API_KEY', 'Sarvamapi', 'TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_FROM', 'LLM_API_KEY', 'PUBLIC_URL', 'VOICE_MODE']) delete process.env[k];
const { createApp } = require('../server/app');
const store = require('../server/store');

const PORT = 3998;
const BASE = `http://127.0.0.1:${PORT}`;
let failed = 0;
const pass = (m) => console.log(`PASS  ${m}`);
const fail = (m) => { failed += 1; console.error(`FAIL  ${m}`); };
const check = (ok, m) => (ok ? pass(m) : fail(m));

const screen = (pg) => pg.$eval('.ct-hs', (n) => n.dataset.screen);
const waitScreen = (pg, s, timeout = 20000) => pg.waitForFunction((x) => document.querySelector('.ct-hs').dataset.screen === x, s, { timeout });
const waitTyping = (pg) => pg.waitForSelector('#ph-text:not([disabled])', { timeout: 20000 });
async function say(pg, text) { await waitTyping(pg); await pg.fill('#ph-text', text); await pg.click('#ph-send'); }

// Text cut off inside the phone: a leaf whose content is wider or taller than its box (ellipsis is allowed).
const clippedInPhone = (pg) => pg.evaluate(() => [...document.querySelectorAll('.ct-hs__screen *')]
  .filter((n) => n.offsetParent && !n.children.length && n.textContent.trim()
    && getComputedStyle(n).textOverflow !== 'ellipsis' && getComputedStyle(n).webkitLineClamp === 'none'
    && (n.scrollWidth > n.clientWidth + 1 || n.scrollHeight > n.clientHeight + 2))
  .map((n) => `${n.className || n.tagName}: ${n.textContent.trim().slice(0, 30)}`));
// Something drawn outside the phone's glass (under the status bar or past the edge).
const outsideGlass = (pg) => pg.evaluate(() => {
  const g = document.querySelector('.ct-hs__glass').getBoundingClientRect();
  return [...document.querySelectorAll('.ct-hs__screen *')].filter((n) => n.offsetParent && n.textContent.trim() && !n.children.length).filter((n) => {
    const r = n.getBoundingClientRect();
    return r.width && (r.top < g.top - 1 || r.bottom > g.bottom + 1 || r.left < g.left - 1 || r.right > g.right + 1);
  }).map((n) => n.textContent.trim().slice(0, 30));
});

const kindNow = (pg) => pg.$eval('.ct-hs', (n) => n.dataset.kind);
// Picks the patient and shows the call on a smartphone (the patient's own type changes with it),
// or leaves the phone type as the patient has it when kind is null.
async function pickPatient(pg, name, langCode, kind = 'touch') {
  await pg.goto(`${BASE}/#phone`, { waitUntil: 'networkidle' });
  await pg.waitForSelector('#ph-patient option', { state: 'attached' });
  const v = await pg.$eval('#ph-patient', (sel, n) => [...sel.options].find((o) => o.text.startsWith(n)).value, name);
  await pg.selectOption('#ph-patient', v);
  if (langCode) { await pg.selectOption('#ph-lang', langCode); await pg.waitForTimeout(300); }
  await pg.waitForSelector('#ph-next:not([disabled])');
  if (kind) {
    await pg.click(`#ph-kind [data-kind="${kind}"]`);
    await pg.waitForFunction((k) => document.querySelector('.ct-hs').dataset.kind === k, kind);
  }
}

async function fullCall(pg, label, replies) {
  await pg.click('#ph-next');
  await pg.waitForSelector('#ph-answer:not([disabled])');
  check(await screen(pg) === 'incoming', `${label}: incoming screen with Answer and Decline`);
  await pg.click('#ph-answer');
  await waitScreen(pg, 'call');
  check(!(await pg.isVisible('.ct-hs--touch .ct-hs__pad')), `${label}: keypad hidden until tapped`);
  const ctl = await pg.$$eval('.ct-phone__ctl span:last-child', (n) => n.map((x) => x.textContent));
  check(ctl.join(',') === 'Mute,Keypad,Speaker,End', `${label}: in-call controls Mute, Keypad, Speaker, End`);
  for (const r of replies) await say(pg, r);
  await waitScreen(pg, 'ended');
  const sum = await pg.textContent('#ph-summary');
  check(/Taken \(self reported\)/.test(sum), `${label}: ended card says Taken (self reported)`);
  const caps = await pg.$$eval('#ph-captions .ct-caption--bot, #ph-captions .ct-caption--patient', (n) => n.map((x) => x.querySelector('.ct-caption__who').textContent));
  check(caps[0] === 'Care Taker' && caps.includes('Patient'), `${label}: captions labelled Care Taker and Patient, one bubble per turn`);
  return caps;
}

(async () => {
  store.load();
  const server = createApp().listen(PORT);
  await new Promise((r) => server.once('listening', r));
  const browser = await chromium.launch();
  try {
    for (const [w, h] of [[1280, 800], [375, 812]]) {
      const ctx = await browser.newContext({ viewport: { width: w, height: h } });
      const pg = await ctx.newPage();
      const errs = [];
      pg.on('pageerror', (e) => errs.push(e.message));

      // The phone matches the patient's phone type from the hospital desk (live test, 12 Dec: a
      // smartphone patient showed a keypad phone). Lakshmi has a keypad phone; the toggle changes it
      // for her, and the choice stays after a reload.
      if (w === 1280) {
        await pickPatient(pg, 'Lakshmi', 'te', null);
        check(await kindNow(pg) === 'keypad', `${w}: Lakshmi's keypad phone shows as a keypad phone`);
        await pg.click('#ph-kind [data-kind="touch"]');
        await pg.waitForFunction(() => document.querySelector('.ct-hs').dataset.kind === 'touch');
        await pg.waitForTimeout(500);
        await pickPatient(pg, 'Lakshmi', 'te', null);
        check(await kindNow(pg) === 'touch', `${w}: choosing Smartphone is saved for the patient`);
      }
      // Telugu: identity, consent, taken, tablet check, yes.
      await pickPatient(pg, 'Lakshmi', 'te');
      check(await screen(pg) === 'idle', `${w}: idle lock screen`);
      const lock = await pg.textContent('#ph-notes');
      check(/Care Taker/.test(lock) && /Next dose: Amoxiclav 625 mg/.test(lock) && /(This (morning|afternoon|evening)|Tonight|Tomorrow (morning|afternoon|evening|night)), \d{1,2}:\d\d [ap]m/.test(lock), `${w}: lock screen notification "Next dose: Amoxiclav 625 mg", "Tonight, 8:30 pm"`);
      const oneLine = await pg.$eval('.ct-lock__note:not(.ct-lock__note--missed) .ct-lock__note-body', (n) => n.scrollWidth <= n.clientWidth + 1 && n.getClientRects().length === 1);
      check(oneLine, `${w}: next dose body fits on one line`);
      const sb = await pg.$$eval('.ct-hs .ct-sb svg', (n) => n.length);
      check(sb === 3, `${w}: status bar with signal, wifi and battery`);
      check(!/Sample data/.test(await pg.textContent('.ct-hs__screen')) && /Sample data/.test(await pg.textContent('.ct-phone-page__badge')), `${w}: "Sample data" is a badge above the phone, not on its screen`);
      const bleed = await pg.evaluate(() => { const g = document.querySelector('.ct-hs__glass'); const bg = getComputedStyle(g).backgroundImage; return /gradient/.test(bg) && getComputedStyle(document.querySelector('.ct-hs__screen')).backgroundColor === 'rgba(0, 0, 0, 0)'; });
      check(bleed, `${w}: wallpaper drawn on the whole glass (no white bands)`);
      check(!(await pg.isVisible('.ct-hs--touch .ct-hs__pad')), `${w}: no keypad on the lock screen`);
      await fullCall(pg, `${w} Telugu`, ['అవును', 'సరే', 'వేసుకున్నాను', 'అవును']);
      const teEn = await pg.$$eval('#ph-captions .ct-caption--bot .ct-caption__en', (n) => n.length);
      check(teEn > 0, `${w} Telugu: grey English translation under each Care Taker line`);
      const conf = await pg.textContent('#ph-captions');
      check(/Understood: Taken/.test(conf), `${w} Telugu: "Understood: Taken"`);
      check(/ఆటోమేటెడ్/.test(conf) && /This is a test call\./.test(conf), `${w} Telugu: greeting says automated assistant and test call`);

      // Caption auto-scroll: the newest bubble is in view.
      const gap = await pg.$eval('#ph-captions', (l) => l.scrollHeight - l.scrollTop - l.clientHeight);
      check(gap < 4, `${w}: captions scrolled to the newest line (${Math.round(gap)} px from the end)`);

      // Decline: the ring stops in under a second, the lock screen shows the missed call.
      await pg.waitForFunction(() => document.querySelector('.ct-hs').dataset.screen === 'idle', null, { timeout: 8000 });
      await pg.selectOption('#ph-lang', 'en');
      await pg.waitForSelector('#ph-next:not([disabled])');
      await pg.click('#ph-next');
      await pg.waitForSelector('#ph-answer:not([disabled])');
      const t0 = Date.now();
      await pg.click('#ph-decline');
      await waitScreen(pg, 'idle', 1000);
      const ms = Date.now() - t0;
      check(ms < 1000, `${w}: decline stops the ring in under 1 s (${ms} ms)`);
      await pg.waitForFunction(() => /Missed call/.test(document.querySelector('#ph-notes').textContent), null, { timeout: 3000 }).catch(() => {});
      const note = await pg.textContent('#ph-notes');
      check(/Missed call: Care Taker/.test(note) && /Missed: care team told/.test(note), `${w}: one ring, a decline is a missed call and the care team is told`);
      const lockClip = [...await outsideGlass(pg), ...await clippedInPhone(pg)];
      check(lockClip.length === 0, `${w}: lock screen, no clipped text ${lockClip.join(' | ')}`);

      // English: the next dose rings, answered, full call.
      await pg.waitForSelector('#ph-next:not([disabled])', { timeout: 8000 });
      await pg.click('#ph-next');
      await pg.waitForSelector('#ph-answer:not([disabled])', { timeout: 8000 });
      await pg.click('#ph-answer');
      await waitScreen(pg, 'call');
      await say(pg, 'yes');
      const callClip = [...await outsideGlass(pg), ...await clippedInPhone(pg)];
      check(callClip.length === 0, `${w}: in-call screen, no clipped text ${callClip.join(' | ')}`);
      await pg.click('#ph-padbtn');
      check(await pg.isVisible('.ct-hs__pad'), `${w}: Keypad shows the keys`);
      const padClip = await outsideGlass(pg);
      check(padClip.length === 0, `${w}: keypad open, nothing outside the phone ${padClip.join(' | ')}`);
      for (const r of ['yes', 'I took it', 'yes']) await say(pg, r);
      await waitScreen(pg, 'ended');
      check(/Taken \(self reported\)/.test(await pg.textContent('#ph-summary')), `${w} English: ended card says Taken (self reported)`);
      const enCaps = await pg.textContent('#ph-captions');
      check(/an automated assistant/.test(enCaps) && /This is a test call\./.test(enCaps) && /Am I speaking with Lakshmi\?/.test(enCaps), `${w} English: greeting with automated assistant, test call, identity`);
      check(/Is this a good time to talk for a minute\?/.test(enCaps) && /white oblong tablet from the silver strip/.test(enCaps), `${w} English: consent and the tablet check in the captions`);
      check(/your after-\w+ Amoxiclav tablet\./.test(enCaps), `${w} English: singular "tablet" for a one-tablet dose`);
      // The ended card closes when tapped.
      if (await screen(pg) === 'ended') { await pg.click('#ph-endcard'); check(await screen(pg) === 'idle', `${w}: tapping the ended card closes it`); }
      await pg.waitForFunction(() => document.querySelector('.ct-hs').dataset.screen === 'idle', null, { timeout: 8000 });
      check(true, `${w}: after the ended card, back to the lock screen`);
      check(errs.length === 0, `${w}: no page errors ${errs.join('; ')}`);
      await ctx.close();
    }

    // The microphone, with a fake speech recogniser that the suite speaks into.
    const mc = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await mc.addInitScript(() => {
      const log = (window.__sr = { starts: [], phases: [], live: null });
      class FakeRecognition {
        start() { log.starts.push(Date.now()); log.phases.push((document.querySelector('#ph-state') || { dataset: {} }).dataset.phase || ''); log.live = this; }
        abort() { if (log.live === this) log.live = null; setTimeout(() => this.onend && this.onend(), 0); }
        stop() { this.abort(); }
      }
      window.SpeechRecognition = FakeRecognition;
      window.webkitSpeechRecognition = FakeRecognition;
      // Speak into the open microphone. False when the microphone is off.
      window.__say = (text, confidence = 0.92) => {
        const r = log.live;
        if (!r) return false;
        const res = [{ transcript: text, confidence }];
        res.isFinal = true;
        r.onresult({ resultIndex: 0, results: [res] });
        return true;
      };
    });
    const mp = await mc.newPage();
    const micErrs = [];
    mp.on('pageerror', (e) => micErrs.push(e.message));
    const micOn = () => mp.waitForFunction(() => !!window.__sr.live && document.querySelector('#ph-state').dataset.phase.startsWith('listening'), null, { timeout: 20000 });
    const patientLines = () => mp.$$eval('#ph-captions .ct-caption--patient p:first-of-type', (n) => n.map((x) => x.textContent));
    await pickPatient(mp, 'Meena', 'en');
    await mp.click('#ph-next');
    await mp.waitForSelector('#ph-answer:not([disabled])');
    await mp.click('#ph-answer');
    await micOn();
    // Care Taker's own words, heard back, are ignored; so is a reply heard with low confidence.
    await mp.evaluate(() => window.__say('My speaking with', 0.95));
    await mp.evaluate(() => window.__say('yeah talk', 0.4));
    await mp.waitForTimeout(300);
    const ignored = await mp.evaluate(() => window.ctHeardLog.map((x) => x.why));
    check(ignored.includes('echo'), `mic: "My speaking with" ignored as Care Taker's own voice (${ignored.join(',')})`);
    check(ignored.includes('low'), 'mic: a low-confidence reply is not acted on');
    check(!(await patientLines()).some((t) => /speaking with|yeah talk/.test(t)), 'mic: nothing ignored reaches the call');
    await mp.evaluate(() => window.__say('yes', 0.95));
    await micOn();
    await mp.evaluate(() => window.__say('yes', 0.95));
    await micOn();
    const phases = await mp.evaluate(() => window.__sr.phases);
    check(phases.length > 0 && phases.every((p) => p.startsWith('listening')), `mic: never listening while Care Taker speaks (${[...new Set(phases)].join(',')})`);
    // Typing pauses the microphone and its silence clock: the typed reply is the one sent.
    await mp.focus('#ph-text');
    const offWhileTyping = await mp.evaluate(() => window.__sr.live === null && window.__say('yes') === false);
    check(offWhileTyping, 'mic: off while the reply box has focus');
    await mp.waitForTimeout(9000);
    check((await mp.$eval('#ph-state', (n) => n.dataset.phase)).startsWith('typing'), 'mic: no silence timeout while typing (9 s)');
    await mp.fill('#ph-text', 'no');
    await mp.click('#ph-send');
    await mp.waitForFunction(() => [...document.querySelectorAll('#ph-captions .ct-caption--patient p:first-of-type')].some((p) => p.textContent === 'no'), null, { timeout: 10000 });
    check((await patientLines()).at(-1) === 'no', 'mic: the typed "no" is sent, never overwritten');
    // Mute stops recognition fully; unmute listens again.
    await micOn();
    await mp.click('#ph-mute');
    const mutedOff = await mp.evaluate(() => window.__sr.live === null && window.__say('yes') === false);
    check(mutedOff && /Muted/.test(await mp.textContent('#ph-state')), 'mic: Mute fully stops recognition');
    await mp.click('#ph-mute');
    await micOn();
    check(true, 'mic: Unmute listens again');
    await mp.click('#ph-end');
    await mp.waitForFunction(() => document.querySelector('.ct-hs').dataset.screen !== 'call', null, { timeout: 8000 });

    // The patient's record decides the call language: a choice made here is saved to the record
    // and stays across slots and reloads, and a change made elsewhere (the hospital desk) is followed.
    await mp.waitForSelector('#ph-next:not([disabled])', { timeout: 15000 });
    await mp.selectOption('#ph-lang', 'te');
    await mp.waitForTimeout(800);
    const meenaLang = () => mp.evaluate(async () => (await (await fetch('/api/patients')).json()).find((p) => p.name.startsWith('Meena')).lang);
    check(await meenaLang() === 'te', 'language: the choice here is saved to the patient');
    await mp.click('#ph-next');
    await mp.waitForSelector('#ph-answer:not([disabled])');
    check(await mp.$eval('#ph-lang', (s) => s.value) === 'te', 'language: still Telugu after Next slot');
    await mp.click('#ph-answer');
    await mp.waitForFunction(() => /నమస్కారం/.test(document.querySelector('#ph-captions').textContent), null, { timeout: 15000 }).then(() => check(true, 'language: the call after Next slot is in Telugu'), () => check(false, 'language: the call after Next slot is in Telugu'));
    await mp.click('#ph-end').catch(() => {});
    await mp.reload();
    await mp.waitForSelector('#ph-lang option', { state: 'attached' });
    await mp.waitForTimeout(800);
    check(await mp.$eval('#ph-lang', (s) => s.value) === 'te', 'language: still Telugu after a reload');
    await mp.evaluate(async () => {
      const list = await (await fetch('/api/patients')).json();
      const meena = list.find((p) => p.name.startsWith('Meena'));
      await fetch(`/api/patients/${meena.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ lang: 'hi' }) });
    });
    await mp.waitForFunction(() => document.querySelector('#ph-lang').value === 'hi', null, { timeout: 8000 })
      .then(() => check(true, 'language: a change at the hospital desk is followed here'), () => check(false, 'language: a change at the hospital desk is followed here'));
    check(micErrs.length === 0, `mic: no page errors ${micErrs.join('; ')}`);
    await mc.close();

    // Reduced motion: captions jump instead of gliding.
    const rm = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
    const rp = await rm.newPage();
    await pickPatient(rp, 'Meena');
    const behavior = await rp.$eval('#ph-captions', (l) => getComputedStyle(l).scrollBehavior);
    check(behavior === 'auto', `reduced motion: captions scroll without animation (${behavior})`);
    await rm.close();
  } finally {
    await browser.close();
    server.close();
  }
  console.log(failed ? `\n${failed} failed` : '\nCall suite passed');
  process.exit(failed ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
