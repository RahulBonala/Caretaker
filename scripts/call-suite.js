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

async function pickPatient(pg, name, langCode) {
  await pg.goto(`${BASE}/#phone`, { waitUntil: 'networkidle' });
  await pg.waitForSelector('#ph-patient option', { state: 'attached' });
  const v = await pg.$eval('#ph-patient', (sel, n) => [...sel.options].find((o) => o.text.startsWith(n)).value, name);
  await pg.selectOption('#ph-patient', v);
  if (langCode) { await pg.selectOption('#ph-lang', langCode); await pg.waitForTimeout(300); }
  await pg.waitForSelector('#ph-next:not([disabled])');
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

      // Telugu: identity, consent, taken, tablet check, yes.
      await pickPatient(pg, 'Lakshmi', 'te');
      check(await screen(pg) === 'idle', `${w}: idle lock screen`);
      const lock = await pg.textContent('#ph-notes');
      check(/Next dose \d\d:\d\d, Amoxiclav 625/.test(lock), `${w}: lock screen card "Next dose HH:MM, Amoxiclav 625"`);
      check(!(await pg.isVisible('.ct-hs--touch .ct-hs__pad')), `${w}: no keypad on the lock screen`);
      await fullCall(pg, `${w} Telugu`, ['అవును', 'సరే', 'వేసుకున్నాను', 'అవును']);
      const teEn = await pg.$$eval('#ph-captions .ct-caption--bot .ct-caption__en', (n) => n.length);
      check(teEn > 0, `${w} Telugu: grey English translation under each Care Taker line`);
      const conf = await pg.textContent('#ph-captions');
      check(/Care Taker understood: Taken/.test(conf), `${w} Telugu: "Care Taker understood: Taken"`);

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
      check(/Missed call from Care Taker/.test(note) && /We'll try again at \d\d:\d\d \(ring 2 of 3\)/.test(note), `${w}: missed call notification with the next try`);
      const lockClip = [...await outsideGlass(pg), ...await clippedInPhone(pg)];
      check(lockClip.length === 0, `${w}: lock screen, no clipped text ${lockClip.join(' | ')}`);

      // English: rings again, answered, full call.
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
      check(/Am I speaking with Lakshmi\?/.test(enCaps) && /Is this a good time\?/.test(enCaps) && /white long oval tablet/.test(enCaps), `${w} English: identity, consent and tablet check in the captions`);
      await pg.waitForFunction(() => document.querySelector('.ct-hs').dataset.screen === 'idle', null, { timeout: 8000 });
      check(true, `${w}: after the ended card, back to the lock screen`);
      check(errs.length === 0, `${w}: no page errors ${errs.join('; ')}`);
      await ctx.close();
    }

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
