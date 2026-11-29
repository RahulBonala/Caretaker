'use strict';
// Renders docs/deck/pitch-deck.html to docs/Care_Taker_Pitch_Deck.pdf (16:9, one slide per page).
// Needs Playwright with Chromium on the machine; it is not an app dependency.
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'docs', 'deck', 'pitch-deck.html');
const OUT = path.join(ROOT, 'docs', 'Care_Taker_Pitch_Deck.pdf');

async function main() {
  let chromium;
  try {
    ({ chromium } = require('playwright'));
  } catch {
    console.error('Playwright is not installed. Run: npx playwright install chromium');
    process.exit(1);
  }
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto('file://' + SRC, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  await page.pdf({ path: OUT, width: '1280px', height: '720px', printBackground: true, preferCSSPageSize: true });
  await browser.close();
  console.log(`Wrote ${path.relative(ROOT, OUT)}`);
}

main().catch((err) => { console.error(err); process.exit(1); });
