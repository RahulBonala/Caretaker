'use strict';
// Search and sharing basics: robots, sitemap, one description and canonical per page, a social
// card on the home page, and a real 404 page.
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const fs = require('fs');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'caretaker-seo-'));
const { createApp } = require('../server/app');
const store = require('../server/store');

const PUBLIC = path.join(__dirname, '..', 'public');
const PAGES = ['index', 'privacy', 'terms', 'disclaimer', 'voice-data'];
let server; let base;
test.before(async () => {
  store.load();
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());

test('every page has a short unique description and a canonical address', () => {
  const seen = new Set();
  for (const name of PAGES) {
    const html = fs.readFileSync(path.join(PUBLIC, `${name}.html`), 'utf8');
    const desc = (html.match(/<meta name="description" content="([^"]*)">/) || [])[1];
    assert.ok(desc, `${name} has a description`);
    assert.ok(desc.length <= 160, `${name} description is at most 160 characters`);
    assert.ok(!seen.has(desc), `${name} description is unique`);
    seen.add(desc);
    assert.match(html, /<link rel="canonical" href="https:\/\/caretaker-seven\.vercel\.app\//, `${name} has a canonical`);
  }
});

test('the home page has a social card, valid structured data and a crawlable heading', () => {
  const html = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8');
  for (const tag of ['og:title', 'og:description', 'og:image', 'og:url']) assert.match(html, new RegExp(`property="${tag}"`));
  assert.match(html, /name="twitter:card" content="summary_large_image"/);
  assert.ok(fs.existsSync(path.join(PUBLIC, 'img', 'og-image.png')), 'the social image exists');
  const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  assert.deepEqual(ld['@graph'].map((x) => x['@type']), ['WebSite', 'WebApplication']);
  assert.match(html, /<noscript>[\s\S]*<h1>/);
});

test('robots.txt and the sitemap are served and list only real pages', async () => {
  const robots = await fetch(`${base}/robots.txt`);
  assert.equal(robots.status, 200);
  assert.match(await robots.text(), /Sitemap: https:\/\/caretaker-seven\.vercel\.app\/sitemap\.xml/);
  const map = await (await fetch(`${base}/sitemap.xml`)).text();
  const locs = [...map.matchAll(/<loc>https:\/\/caretaker-seven\.vercel\.app([^<]*)<\/loc>/g)].map((m) => m[1]);
  assert.deepEqual(locs, ['/', '/tour', '/phone', '/nurse', '/desk', '/family', '/doctor', '/devices', '/lens', '/mobile', '/privacy.html', '/terms.html', '/disclaimer.html', '/voice-data.html']);
  for (const loc of locs) assert.equal((await fetch(base + loc)).status, 200, `${loc} is served`);
});

test('an unknown address gets a real 404 page, not indexed, with the banner', async () => {
  const res = await fetch(`${base}/no-such-page`);
  assert.equal(res.status, 404);
  const html = await res.text();
  assert.match(html, /<h1>Page not found<\/h1>/);
  assert.match(html, /name="robots" content="noindex"/);
  assert.match(html, /Sample data\. Not medical advice\./);
  assert.equal((await fetch(`${base}/api/nothing`)).headers.get('content-type').startsWith('application/json'), true);
});

test('each app screen has a real address with its own title, description and canonical', async () => {
  const { SCREENS } = require('../server/screens');
  const seen = new Set();
  for (const name of Object.keys(SCREENS)) {
    const res = await fetch(`${base}/${name}`);
    assert.equal(res.status, 200, `/${name} is served`);
    const html = await res.text();
    assert.match(html, new RegExp(`<title>${SCREENS[name].title} \\| Care Taker</title>`));
    const desc = html.match(/<meta name="description" content="([^"]*)">/)[1];
    assert.ok(desc.length <= 160 && !seen.has(desc), `/${name} description is short and unique`);
    seen.add(desc);
    assert.match(html, new RegExp(`<link rel="canonical" href="https://caretaker-seven\\.vercel\\.app/${name}">`));
    assert.match(html, new RegExp(`<meta property="og:url" content="https://caretaker-seven\\.vercel\\.app/${name}">`));
    assert.match(html, /<noscript>[\s\S]*<h1>/);
    assert.match(html, /Sample data\. Not medical advice\./);
  }
  assert.equal((await fetch(`${base}/not-a-screen`)).status, 404);
});

test('the Search Console tag appears only when its token is set, and only a plain token', async () => {
  const tag = /name="google-site-verification"/;
  delete process.env.GOOGLE_SITE_VERIFICATION;
  assert.doesNotMatch(await (await fetch(`${base}/`)).text(), tag);
  process.env.GOOGLE_SITE_VERIFICATION = 'abc_DEF-1234567890';
  try {
    for (const p of ['/', '/index.html', '/phone']) {
      const html = await (await fetch(base + p)).text();
      assert.match(html, /<meta name="google-site-verification" content="abc_DEF-1234567890">/, `${p} has the tag`);
      assert.match(html, /Sample data\. Not medical advice\./);
    }
    process.env.GOOGLE_SITE_VERIFICATION = '"><script>x</script>';
    assert.doesNotMatch(await (await fetch(`${base}/`)).text(), tag);
  } finally {
    delete process.env.GOOGLE_SITE_VERIFICATION;
  }
});
