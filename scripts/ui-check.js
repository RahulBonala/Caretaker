'use strict';
// Browser UI check across viewports, slow network skeletons, read-back chip states,
// reduced motion, print stylesheet, route h1 focus, and long Indic scripts.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execSync } = require('child_process');

let playwright = null;
try {
  playwright = require('playwright');
} catch {
  try {
    const globalRoot = execSync('npm root -g', { encoding: 'utf8' }).trim();
    playwright = require(path.join(globalRoot, 'playwright'));
  } catch {
    console.error('Playwright is not installed. Run: npm i -g playwright && npx playwright install chromium');
    process.exit(1);
  }
}

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'caretaker-uicheck-'));
require('../tests/support/test-keys');
for (const k of ['SARVAM_API_KEY', 'TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_FROM', 'LLM_API_KEY', 'PUBLIC_URL']) delete process.env[k];
const { createApp } = require('../server/app');
const store = require('../server/store');

const PORT = 3999;
const BASE = `http://127.0.0.1:${PORT}`;
const ROUTES = ['home', 'tour', 'mobile', 'devices', 'desk', 'nurse', 'phone', 'family', 'doctor', 'study'];
const WIDTHS = [360, 768, 1280];

let failed = 0;
function pass(msg) { console.log(`PASS  ${msg}`); }

// The smartphone's dial pad shows only after tapping Keypad, as on a real phone.
async function pressPhoneKey(page, k) {
  const key = `#ph-device .ct-hs__key[data-key="${k}"]`;
  await page.waitForSelector(`${key}:not([disabled])`, { state: 'attached', timeout: 20000 });
  if (!(await page.isVisible(key))) await page.click('#ph-keys');
  await page.click(key);
}
function fail(msg) { failed += 1; console.error(`FAIL  ${msg}`); }

(async () => {
  store.load();
  const server = createApp().listen(PORT);
  await new Promise((r) => server.once('listening', r));
  const browser = await playwright.chromium.launch();

  try {
    // 1. Routes at 360, 768, 1280: no console/page errors, no horizontal overflow, notice present
    let group1Bad = 0;
    for (const w of WIDTHS) {
      const ctx = await browser.newContext({ viewport: { width: w, height: 800 } });
      const page = await ctx.newPage();
      const errs = [];
      page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
      page.on('pageerror', (e) => errs.push(e.message));
      for (const r of ROUTES) {
        await page.goto(`${BASE}/#${r}`, { waitUntil: 'networkidle' });
        await page.waitForTimeout(150);
        const check = await page.evaluate(() => ({
          overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
          notice: document.body.innerText.includes('Sample data. Not medical advice.'),
        }));
        if (check.overflow) { group1Bad++; fail(`#${r} at ${w}px overflows (${check.scrollWidth} > ${check.innerWidth})`); }
        if (!check.notice) { group1Bad++; fail(`#${r} at ${w}px missing notice`); }
        if (errs.length) { group1Bad++; fail(`#${r} at ${w}px console/page error: ${errs.join('; ')}`); errs.length = 0; }
      }
      await ctx.close();
    }
    if (!group1Bad) pass(`1. All ${ROUTES.length} routes at 360, 768, 1280 have no errors, no overflow, and show the notice`);

    // 2. Slow network (400ms latency): within 150ms of navigating to #nurse, #family, #doctor, #desk, every async region is filled or has [aria-busy="true"] with skeleton
    let group2Bad = 0;
    const slowCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const slowPage = await slowCtx.newPage();
    await slowPage.goto(`${BASE}/#home`, { waitUntil: 'networkidle' });
    const cdp = await slowCtx.newCDPSession(slowPage);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 400,
      downloadThroughput: 500 * 1024,
      uploadThroughput: 500 * 1024,
    });
    for (const r of ['nurse', 'family', 'doctor', 'desk']) {
      await slowPage.evaluate((hash) => { location.hash = `#${hash}`; }, r);
      await slowPage.waitForTimeout(120);
      const state = await slowPage.evaluate(() => {
        const busyRegions = document.querySelectorAll('[aria-busy="true"]');
        const skeletons = document.querySelectorAll('.ct-skeleton');
        const cards = [...document.querySelectorAll('#view .ct-card')];
        const emptyCards = cards.filter((c) => c.innerText.trim().length === 0 && !c.querySelector('.ct-skeleton'));
        return { busyCount: busyRegions.length, skelCount: skeletons.length, emptyCount: emptyCards.length };
      });
      if (state.emptyCount > 0 || (state.busyCount === 0 && state.skelCount === 0)) {
        group2Bad++;
        fail(`2. #${r} under 400ms latency had empty cards (${state.emptyCount}) or no busy skeleton (${state.busyCount}/${state.skelCount})`);
      }
      await slowPage.waitForTimeout(900);
    }
    await slowCtx.close();
    if (!group2Bad) pass('2. Slow network (400ms): nurse, family, doctor, desk render skeletons with [aria-busy="true"] and no empty cards');

    // 3. Scripted call: #phone -> Lakshmi Devi -> Next slot -> Answer -> వేసుకున్నాను -> pending chip -> key 1 -> taken chip -> #family todaySummary -> #nurse 0 without yes -> #doctor
    const callCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const callPage = await callCtx.newPage();
    const callErrs = [];
    callPage.on('console', (m) => { if (m.type() === 'error') callErrs.push(m.text()); });
    callPage.on('pageerror', (e) => callErrs.push(e.message));
    await callPage.goto(`${BASE}/#phone`, { waitUntil: 'networkidle' });
    await callPage.waitForSelector('#ph-patient option', { state: 'attached' });
    const lakshmiVal = await callPage.$eval('#ph-patient', (sel) => {
      const opt = [...sel.options].find((o) => o.text.startsWith('Lakshmi'));
      return opt ? opt.value : '';
    });
    await callPage.selectOption('#ph-patient', lakshmiVal);
    await callPage.click('#ph-next');
    await callPage.waitForSelector('#ph-answer:not([disabled])');
    await callPage.click('#ph-answer');
    await callPage.waitForSelector('#ph-text:not([disabled])', { timeout: 20000 });
    await callPage.fill('#ph-text', 'వేసుకున్నాను');
    await callPage.click('#ph-send');

    await callPage.waitForFunction(() => {
      const chip = document.querySelector('#ph-chip .ct-dose-chip');
      return chip && chip.dataset.state === 'pending' && chip.innerText.includes('Waiting for your yes');
    }, { timeout: 20000 });
    const notTakenYet = await callPage.$eval('#ph-chip .ct-dose-chip', (c) => c.dataset.state !== 'taken' && !c.classList.contains('ct-status--taken'));
    if (!notTakenYet) fail('3. Dose chip showed taken before confirmation');

    await pressPhoneKey(callPage, '1');
    await callPage.waitForFunction(() => {
      const chip = document.querySelector('#ph-chip .ct-dose-chip');
      return chip && chip.dataset.state === 'taken';
    }, { timeout: 20000 });

    await callPage.goto(`${BASE}/#family`, { waitUntil: 'networkidle' });
    await callPage.waitForSelector('#fa-today-summary');
    const famText = await callPage.$eval('#fa-today-summary', (n) => n.innerText);
    const nurseOk = await (async () => {
      await callPage.goto(`${BASE}/#nurse`, { waitUntil: 'networkidle' });
      await callPage.waitForSelector('#nb-metrics .ct-metric');
      return callPage.evaluate(() => {
        const m = [...document.querySelectorAll('#nb-metrics .ct-metric')].find((x) => x.innerText.includes('Doses logged without a yes'));
        return m && m.querySelector('.ct-metric__value').innerText.trim() === '0';
      });
    })();
    await callPage.goto(`${BASE}/#doctor`, { waitUntil: 'networkidle' });
    await callPage.waitForSelector('#dr-rows tr');

    if (notTakenYet && famText.includes('1 of 1 reported taken') && nurseOk && callErrs.length === 0) {
      pass('3. Scripted call confirms pending -> taken, updates family todaySummary, keeps nurse 0 without yes, and loads doctor with 0 errors');
    } else {
      fail(`3. Scripted call failed: famText="${famText}", nurseOk=${nurseOk}, errs=${callErrs.join('; ')}`);
    }

    // 4. Unclear then keypad path: new call for Lakshmi, type వేసుకున్నాను, then hmm twice -> Waiting for key 1, press 1 -> readback, press 1 -> taken
    await callPage.goto(`${BASE}/#phone`, { waitUntil: 'networkidle' });
    await callPage.waitForSelector('#ph-next:not([disabled])');
    await callPage.click('#ph-next');
    await callPage.waitForSelector('#ph-answer:not([disabled])');
    await callPage.click('#ph-answer');
    await callPage.waitForSelector('#ph-text:not([disabled])', { timeout: 20000 });
    await callPage.fill('#ph-text', 'వేసుకున్నాను');
    await callPage.click('#ph-send');
    await callPage.waitForSelector('#ph-text:not([disabled])', { timeout: 20000 });
    await callPage.fill('#ph-text', 'hmm');
    await callPage.click('#ph-send');
    await callPage.waitForSelector('#ph-text:not([disabled])', { timeout: 20000 });
    await callPage.fill('#ph-text', 'hmm');
    await callPage.click('#ph-send');

    await callPage.waitForFunction(() => {
      const chip = document.querySelector('#ph-chip .ct-dose-chip');
      return chip && chip.dataset.state === 'pending' && chip.innerText.includes('Waiting for key 1');
    }, { timeout: 20000 });
    await pressPhoneKey(callPage, '1');
    await callPage.waitForFunction(() => {
      const chip = document.querySelector('#ph-chip .ct-dose-chip');
      const btn = document.querySelector('[data-key="1"]');
      return chip && chip.dataset.state === 'pending' && btn && !btn.disabled;
    }, { timeout: 20000 });
    await pressPhoneKey(callPage, '1');
    await callPage.waitForFunction(() => {
      const chip = document.querySelector('#ph-chip .ct-dose-chip');
      return chip && chip.dataset.state === 'taken';
    }, { timeout: 20000 });
    pass('4. Unclear twice moves chip to "Waiting for key 1", never taken until key 1 read-back and second key 1');
    await callCtx.close();

    // 5. Reduced motion: after scripted confirm, chip shows taken state with 0 running animations
    const rmCtx = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
    const rmPage = await rmCtx.newPage();
    await rmPage.goto(`${BASE}/#phone`, { waitUntil: 'networkidle' });
    await rmPage.waitForSelector('#ph-next:not([disabled])');
    await rmPage.click('#ph-next');
    await rmPage.waitForSelector('#ph-answer:not([disabled])');
    await rmPage.click('#ph-answer');
    await rmPage.waitForSelector('#ph-text:not([disabled])', { timeout: 20000 });
    await rmPage.fill('#ph-text', 'వేసుకున్నాను');
    await rmPage.click('#ph-send');
    await pressPhoneKey(rmPage, '1');
    await rmPage.waitForFunction(() => {
      const chip = document.querySelector('#ph-chip .ct-dose-chip');
      return chip && chip.dataset.state === 'taken';
    }, { timeout: 20000 });
    const animCount = await rmPage.evaluate(() => {
      const chip = document.querySelector('#ph-chip .ct-dose-chip');
      return chip ? chip.getAnimations({ subtree: true }).length : -1;
    });
    if (animCount === 0) pass('5. Reduced motion: taken chip has 0 running animations');
    else fail(`5. Reduced motion: expected 0 animations on chip, got ${animCount}`);
    await rmCtx.close();

    // 6. Print emulation on #family and #doctor: nav hidden, report visible, notice text visible
    const prCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const prPage = await prCtx.newPage();
    await prPage.emulateMedia({ media: 'print' });
    let printOk = true;
    for (const r of ['family', 'doctor']) {
      await prPage.goto(`${BASE}/#${r}`, { waitUntil: 'networkidle' });
      await prPage.waitForTimeout(200);
      const res = await prPage.evaluate(() => {
        const nav = document.querySelector('.ct-pill-header');
        const navHidden = !nav || getComputedStyle(nav).display === 'none';
        const mainVis = getComputedStyle(document.getElementById('view')).display !== 'none';
        const notice = document.body.innerText.includes('Sample data. Not medical advice.');
        return { navHidden, mainVis, notice };
      });
      if (!res.navHidden || !res.mainVis || !res.notice) {
        printOk = false;
        fail(`6. Print check failed on #${r}: ${JSON.stringify(res)}`);
      }
    }
    if (printOk) pass('6. Print media on #family and #doctor hides nav and keeps report and medical disclaimer visible');
    await prCtx.close();

    // 7. Route change moves focus to the page h1 with computed box-shadow "none"
    const focCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const focPage = await focCtx.newPage();
    await focPage.goto(`${BASE}/#home`, { waitUntil: 'networkidle' });
    let focusOk = true;
    for (const r of ['nurse', 'family', 'doctor', 'desk', 'phone']) {
      await focPage.evaluate((hash) => { location.hash = `#${hash}`; }, r);
      await focPage.waitForTimeout(150);
      const foc = await focPage.evaluate(() => {
        const el = document.activeElement;
        return {
          tag: el && el.tagName,
          boxShadow: el ? getComputedStyle(el).boxShadow : null,
        };
      });
      if (foc.tag !== 'H1' || foc.boxShadow !== 'none') {
        focusOk = false;
        fail(`7. Route change to #${r} focused ${foc.tag} with box-shadow "${foc.boxShadow}"`);
      }
    }
    if (focusOk) pass('7. Route change moves focus to the page h1 with computed box-shadow "none"');
    await focCtx.close();

    // 8. Long scripts at 360: Tamil (Meena) and Malayalam (registered on #desk, verified on #nurse, called on #phone)
    const mlCtx = await browser.newContext({ viewport: { width: 360, height: 800 } });
    const mlPage = await mlCtx.newPage();
    // First check Tamil (Meena) on #phone
    await mlPage.goto(`${BASE}/#phone`, { waitUntil: 'networkidle' });
    await mlPage.waitForSelector('#ph-patient option', { state: 'attached' });
    const meenaVal = await mlPage.$eval('#ph-patient', (sel) => {
      const opt = [...sel.options].find((o) => o.text.startsWith('Meena'));
      return opt ? opt.value : '';
    });
    await mlPage.selectOption('#ph-patient', meenaVal);
    await mlPage.waitForSelector('#ph-next:not([disabled])');
    await mlPage.click('#ph-next');
    await mlPage.waitForSelector('#ph-answer:not([disabled])');
    await mlPage.click('#ph-answer');
    await mlPage.waitForSelector('#ph-text:not([disabled])', { timeout: 25000 });
    await mlPage.fill('#ph-text', 'எடுத்துட்டேன்');
    await mlPage.click('#ph-send');
    await mlPage.waitForFunction(() => {
      const chip = document.querySelector('#ph-chip .ct-dose-chip');
      return chip && chip.dataset.state === 'pending';
    }, { timeout: 20000 });

    // Now register a Malayalam patient on #desk, verify on #nurse, and call on #phone
    await mlPage.goto(`${BASE}/#desk`, { waitUntil: 'networkidle' });
    await mlPage.waitForSelector('#f-name');
    await mlPage.fill('#f-name', 'Ammu Nair');
    await mlPage.fill('#f-age', '68');
    await mlPage.selectOption('#f-lang', 'ml');
    await mlPage.fill('#f-phone', '+91 90000 00088');
    await mlPage.fill('#f-med', 'Paracetamol');
    await mlPage.fill('#f-dose', '650 mg');
    await mlPage.click('#f-slots input[value="breakfast"]');
    await mlPage.click('#f-slots input[value="dinner"]');
    await mlPage.fill('#f-days', '5');
    await mlPage.check('#f-c1');
    await mlPage.check('#f-c2');
    await mlPage.fill('#f-nurse', 'Nurse Priya');
    await mlPage.click('#f-save');
    await mlPage.waitForTimeout(200);

    await mlPage.goto(`${BASE}/#nurse`, { waitUntil: 'networkidle' });
    await mlPage.waitForSelector('button[data-act="verify"]');
    await mlPage.click('button[data-act="verify"]');
    await mlPage.waitForTimeout(200);

    await mlPage.goto(`${BASE}/#phone`, { waitUntil: 'networkidle' });
    await mlPage.waitForSelector('#ph-patient option', { state: 'attached' });
    const ammuVal = await mlPage.$eval('#ph-patient', (sel) => {
      const opt = [...sel.options].find((o) => o.text.startsWith('Ammu'));
      return opt ? opt.value : '';
    });
    await mlPage.selectOption('#ph-patient', ammuVal);
    await mlPage.waitForSelector('#ph-next:not([disabled])');
    await mlPage.click('#ph-next');
    await mlPage.waitForSelector('#ph-answer:not([disabled])');
    await mlPage.click('#ph-answer');
    await mlPage.waitForSelector('#ph-text:not([disabled])', { timeout: 25000 });
    await mlPage.fill('#ph-text', 'ഗുളിക കഴിച്ചു');
    await mlPage.click('#ph-send');
    await mlPage.waitForFunction(() => {
      const chip = document.querySelector('#ph-chip .ct-dose-chip');
      return chip && chip.dataset.state === 'pending';
    }, { timeout: 20000 });

    const fit = await mlPage.evaluate(() => {
      const docOk = document.documentElement.scrollWidth <= window.innerWidth + 1;
      const checkEl = (sel) => {
        const n = document.querySelector(sel);
        if (!n) return true;
        return n.scrollWidth <= n.clientWidth + 2;
      };
      return docOk && checkEl('#ph-chip') && checkEl('#ph-state') && checkEl('#ph-heard');
    });
    if (fit) pass('8. Long scripts (Tamil and Malayalam) at 360px fit chip, state line, and Heard line without overflow');
    else fail('8. Long scripts at 360px overflowed chip, state line, or Heard line');
    await mlCtx.close();

    // 9. How it works: every device frame sits inside the pinned screen at common laptop sizes,
    //    and the step 4 phone shows all three Care cards (nurse, doctor, family) without clipping.
    let group9Bad = 0;
    for (const [w, h] of [[1024, 700], [1180, 740], [1366, 768], [1534, 894], [1920, 1080]]) {
      const ctx9 = await browser.newContext({ viewport: { width: w, height: h } });
      const p9 = await ctx9.newPage();
      await p9.goto(`${BASE}/#home`, { waitUntil: 'networkidle' });
      const box = await p9.evaluate(() => { const r = document.querySelector('#how').getBoundingClientRect(); return { top: r.top + scrollY, h: r.height }; });
      for (let i = 0; i < 4; i++) {
        await p9.evaluate((y) => window.scrollTo(0, y), box.top + (box.h - h) * (i + 0.5) / 4);
        await p9.waitForTimeout(2600);
        const r9 = await p9.evaluate((vh) => {
          const panel = document.querySelector('#how .ct-story__panel.is-active');
          if (!panel) return 'no active panel';
          const f = panel.querySelector('.ct-frame').getBoundingClientRect();
          const scr = panel.querySelector('.ct-frame__screen').getBoundingClientRect();
          if (f.bottom > vh + 1) return `frame bottom ${Math.round(f.bottom)} > ${vh}`;
          const cards = [...panel.querySelectorAll('.ct-frame__screen .ct-care-card')];
          const clipped = cards.filter((c) => c.getBoundingClientRect().bottom > scr.bottom + 1);
          return clipped.length ? `${clipped.length} Care card(s) clipped` : '';
        }, h);
        if (r9) { group9Bad++; fail(`9. #how step ${i + 1} at ${w}x${h}: ${r9}`); }
      }
      await ctx9.close();
    }
    if (!group9Bad) pass('9. How it works frames fit the pinned screen at 5 laptop sizes, all Care cards visible');

    // 10. Refresh and Back return to the same section; a new screen starts at the top.
    const refCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const refPage = await refCtx.newPage();
    await refPage.goto(`${BASE}/#home`, { waitUntil: 'networkidle' });
    const target = await refPage.evaluate(() => Math.round(document.getElementById('features').getBoundingClientRect().top + window.scrollY));
    await refPage.evaluate((y) => window.scrollTo(0, y), target);
    await refPage.waitForTimeout(400);
    await refPage.reload({ waitUntil: 'networkidle' });
    await refPage.waitForTimeout(1200);
    const afterReload = await refPage.evaluate(() => Math.round(window.scrollY));
    await refPage.evaluate(() => { location.hash = '#nurse'; });
    await refPage.waitForTimeout(800);
    const onNew = await refPage.evaluate(() => Math.round(window.scrollY));
    await refPage.goBack();
    await refPage.waitForTimeout(1500);
    const afterBack = await refPage.evaluate(() => Math.round(window.scrollY));
    const near = (y) => Math.abs(y - target) <= 40;
    if (near(afterReload) && onNew === 0 && near(afterBack)) pass(`10. Refresh and Back return to the same section (${target}px); a new screen starts at the top`);
    else fail(`10. Scroll memory: section at ${target}, after reload ${afterReload}, new screen ${onNew}, after back ${afterBack}`);
    await refCtx.close();

    // 11. Switching the app language never flashes the old one, and an idle app screen never repaints.
    const langCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const langPage = await langCtx.newPage();
    await langPage.goto(`${BASE}/#mobile?persona=patient&stage=app&device=phone`, { waitUntil: 'networkidle' });
    await langPage.evaluate(() => {
      window.__seen = []; window.__paints = 0;
      const body = document.getElementById('mb-body');
      new MutationObserver(() => { window.__paints += 1; const h = body.querySelector('h2'); if (h) window.__seen.push(h.getAttribute('lang')); }).observe(body, { childList: true });
    });
    const flashes = [];
    for (const code of ['en', 'te']) {
      await langPage.click('[data-tab="more"]');
      await langPage.evaluate(() => { window.__seen = []; });
      await langPage.click(`[data-act="set-lang"][data-lang="${code}"]`);
      await langPage.click('[data-tab="today"]');
      await langPage.waitForTimeout(4500);
      const seen = [...new Set(await langPage.evaluate(() => window.__seen))];
      if (seen.some((x) => x !== code)) flashes.push(`${code}: ${seen.join(',')}`);
    }
    await langPage.evaluate(() => { window.__paints = 0; });
    await langPage.waitForTimeout(4500);
    const idlePaints = await langPage.evaluate(() => window.__paints);
    if (!flashes.length && idlePaints === 0) pass('11. App language switch shows only the new language, and an idle app screen repaints 0 times');
    else fail(`11. Language flashes [${flashes.join('; ')}], idle repaints ${idlePaints}`);
    await langCtx.close();

    // 12. Each device renders its frame; the keypad phone takes a call. (The app is no longer in the top bar.)
    const devCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const devPage = await devCtx.newPage();
    const devBad = [];
    for (const d of ['phone', 'tablet', 'laptop', 'keypad']) {
      await devPage.goto(`${BASE}/#mobile?persona=patient&stage=app&device=${d}`, { waitUntil: 'networkidle' });
      // A hash-only change does not reload the page, so wait for the screen to mount again.
      const frame = (dev) => (dev === 'keypad'
        ? !document.getElementById('mb-keypad').hidden && document.querySelectorAll('#mb-keypad .ct-hs__key').length === 12
        : !document.getElementById('mb-device').hidden && document.getElementById('mb-device').classList.contains(`ct-device--${dev}`));
      await devPage.waitForFunction(frame, d, { timeout: 5000 }).catch(() => {});
      const shown = await devPage.evaluate(frame, d);
      if (!shown) devBad.push(`${d}: frame not shown`);
    }
    await devPage.click('#mb-keypad [data-act="ring-next"]');
    await devPage.waitForSelector('#mbk-answer:not([disabled])', { timeout: 20000 });
    await devPage.click('#mbk-answer');
    await devPage.waitForSelector('#mb-reply-in', { timeout: 20000 });
    if (devBad.length) fail(`12. Devices: ${devBad.join('; ')}`);
    else pass('12. Phone, tablet, laptop and keypad phone render; the keypad phone rings and answers');
    await devCtx.close();

    // 13. The smartphone call screens: ringing shows only the caller and Answer/Decline; a call
    // shows the transcript and Mute, Keypad, Speaker, End; the pad opens on Keypad and closes on
    // Hide; simulator notes (study condition) sit in the Simulation panel, not on the phone.
    const ucBad = [];
    for (const w of [360, 1280]) {
      const ucCtx = await browser.newContext({ viewport: { width: w, height: 900 } });
      const uc = await ucCtx.newPage();
      await fetch(`${BASE}/api/reset`, { method: 'POST' });
      await uc.goto(`${BASE}/#phone`, { waitUntil: 'networkidle' });
      await uc.waitForSelector('#ph-next:not([disabled])');
      await uc.click('#ph-next');
      await uc.waitForSelector('#ph-answer:not([disabled])');
      const vis = (sel) => uc.isVisible(sel);
      if (await vis('#ph-device .ct-hs__pad')) ucBad.push(`${w}: keypad visible while ringing`);
      if (await vis('#ph-transcript')) ucBad.push(`${w}: transcript visible while ringing`);
      if (!(await vis('#ph-decline'))) ucBad.push(`${w}: no Decline while ringing`);
      const sub = await uc.textContent('#ph-sub');
      if (!/Incoming call, ring 1 of 3/.test(sub)) ucBad.push(`${w}: ringing line "${sub}"`);
      await uc.click('#ph-answer');
      await uc.waitForSelector('#ph-text:not([disabled])', { timeout: 20000 });
      for (const b of ['#ph-mute', '#ph-keys', '#ph-speaker', '#ph-end']) if (!(await vis(b))) ucBad.push(`${w}: ${b} not shown in call`);
      if (await vis('#ph-device .ct-hs__pad')) ucBad.push(`${w}: pad open before Keypad`);
      if (await vis('#ph-answer')) ucBad.push(`${w}: Answer shown during the call`);
      const phoneText = await uc.textContent('#ph-device .ct-hs__screen');
      if (/Study condition/.test(phoneText)) ucBad.push(`${w}: study condition on the phone`);
      if (!/Study condition/.test(await uc.textContent('#ph-notes'))) ucBad.push(`${w}: study condition missing from the Simulation panel`);
      // No two transcript bubbles overlap, and none is clipped sideways.
      const overlap = await uc.evaluate(() => {
        const r = [...document.querySelectorAll('#ph-transcript .ct-phone__line')].map((n) => n.getBoundingClientRect());
        const box = document.querySelector('#ph-transcript').getBoundingClientRect();
        return r.some((a, i) => i && a.top < r[i - 1].bottom - 0.5) || r.some((a) => a.right > box.right + 0.5);
      });
      if (overlap) ucBad.push(`${w}: transcript lines overlap or overflow`);
      await uc.click('#ph-keys');
      if (!(await vis('#ph-device .ct-hs__pad'))) ucBad.push(`${w}: Keypad did not open the pad`);
      if (!(await vis('#ph-hide'))) ucBad.push(`${w}: no Hide with the pad open`);
      await uc.click('#ph-hide');
      if (await vis('#ph-device .ct-hs__pad')) ucBad.push(`${w}: Hide did not close the pad`);
      await uc.click('#ph-end');
      await uc.waitForFunction(() => /ended by the patient/i.test(document.querySelector('#ph-sub').textContent), null, { timeout: 10000 }).catch(() => ucBad.push(`${w}: End did not end the call`));
      await ucCtx.close();
    }
    if (ucBad.length) fail(`13. Call screens: ${ucBad.join('; ')}`);
    else pass('13. Smartphone call screens: ringing shows caller, ring count, Answer and Decline only; a call shows Mute, Keypad, Speaker, End; Keypad and Hide work; study notes sit in the Simulation panel');
  } catch (err) {
    fail(`ui-check crashed: ${err.message}`);
  } finally {
    await browser.close();
    server.close();
  }

  console.log(failed ? `\n${failed} UI check(s) failed` : '\nui-check: all 13 groups passed');
  process.exit(failed ? 1 : 0);
})();
