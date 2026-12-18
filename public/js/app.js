// Router, polling and the app bar. Each screen exports mount(el) and optional refresh() / unmount().
import { api, post, toast, config, setClock, clockLabel, icon, pageSkeleton } from './lib.js';
import { initMotion, resetScroll, entryId, savedY, restoreY, scrollToSection } from './motion.js';
import { mountSignature } from './signature.js';
import * as home from './screens/home.js';
import * as tour from './screens/tour.js';
import * as mobile from './screens/mobile.js';
import { deviceLabel } from './screens/mobile.js';
import * as desk from './screens/desk.js';
import * as nurse from './screens/nurse.js';
import * as phone from './screens/phone.js';
import * as family from './screens/family.js';
import * as doctor from './screens/doctor.js';
import * as devices from './screens/devices.js';
import * as lens from './screens/lens.js';

const SCREENS = { home, tour, mobile, devices, desk, nurse, phone, family, doctor, lens };
const TITLES = {
  home: 'Voice-first hospital after-care for India',
  tour: 'Interactive application tour',
  mobile: 'App on every device',
  desk: 'Hospital desk',
  nurse: 'Nurse board',
  phone: 'Patient phone',
  family: 'Family',
  doctor: 'Doctor',
  devices: 'Health devices',
  lens: 'Lens: phone camera and hands-free check-in',
};
const POLL_MS = 2000;
const LIVE_POLL_MS = 700; // a screen with a live phone call (captions) asks for this
const CALLBACK_MS = 5000; // how often an open page asks whether a call-back is due
const ROLE_SCREENS = ['desk', 'nurse', 'phone', 'family', 'doctor', 'devices', 'lens'];
let current = null;
let timer = null;

function parseHash() {
  // In-app links use #screen; a real address (/phone) opens that screen when there is no #.
  const fromPath = location.pathname.replace(/^\/+|\/+$/g, '');
  const raw = location.hash ? location.hash.slice(1) : (SCREENS[fromPath] ? fromPath : 'home');
  const [name, queryStr] = raw.split('?');
  const key = SCREENS[name] ? name : 'home';
  const params = new URLSearchParams(queryStr || '');
  return { key, params };
}

function focusHeading(view) {
  const h1 = view && view.querySelector('h1');
  if (!h1) return;
  if (!h1.hasAttribute('tabindex')) h1.setAttribute('tabindex', '-1');
  h1.focus({ preventScroll: true });
}

function doRoute() {
  const { key, params } = parseHash();
  for (const a of document.querySelectorAll('.ct-nav-link[href], .ct-nav-dd__item')) {
    if (a.getAttribute('href') === `#${key}`) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  document.querySelector('.ct-nav-dd__btn').classList.toggle('is-current', ROLE_SCREENS.includes(key) && key !== 'devices' && key !== 'lens');
  // The full footer shows on the overview page only: work screens keep one line (see components.css).
  document.body.dataset.screen = key;
  closeMenus();
  if (current && current.unmount) current.unmount();
  current = SCREENS[key];
  document.title = key === 'home' ? `Care Taker: ${TITLES.home}` : `${TITLES[key]} | Care Taker`;
  const view = document.getElementById('view');
  view.className = key === 'home' ? 'ct-home' : 'ct-page';
  view.innerHTML = '';
  // Back, forward and refresh land on the same spot; a new link starts at the top, or at its section.
  const entry = entryId();
  const back = entry.fresh ? null : savedY(entry.id);
  resetScroll();
  let root = view;
  if (ROLE_SCREENS.includes(key)) {
    // Role screens run on the demo clock, so they show it: the time now, or the simulated time.
    view.innerHTML = `<p class="ct-simclock">${icon('clock')}<span data-clock-kind>${clockKind}</span> <strong data-clock>${clockLabel()}</strong></p><div></div>`;
    root = view.lastElementChild;
  }
  // Every screen starts as a skeleton; screens that wait for data replace it when they are ready.
  root.innerHTML = pageSkeleton();
  const mounted = current.mount(root, params);
  focusHeading(view);
  const land = () => {
    if (back !== null) { restoreY(back); return; }
    const section = params.get('section');
    const target = section && document.getElementById(section);
    if (target) requestAnimationFrame(() => scrollToSection(target, { instant: true }));
  };
  if (mounted && typeof mounted.then === 'function') mounted.then(() => { focusHeading(view); land(); });
  else land();
  tick();
}

function route() {
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (document.startViewTransition && !reduce && current !== null) {
    document.startViewTransition(() => doRoute());
  } else {
    doRoute();
  }
}

// On the real-time clock, a call-back the patient asked for rings by itself when it is due. Any open
// page asks the server every few seconds; the server rings it (see /api/callbacks/run).
let clockKind = 'Time now';
let lastCallbacks = 0;
async function runCallbacks() {
  if (Date.now() - lastCallbacks < CALLBACK_MS) return;
  lastCallbacks = Date.now();
  const r = await post('/api/callbacks/run');
  for (const s of (r && r.started) || []) {
    if (!s.ok) toast(s.error, 'error');
    else toast(s.via === 'twilio' ? 'Calling back as asked: the real phone is ringing.' : 'Calling back as asked: the patient\'s phone is ringing.');
  }
}

async function tick() {
  clearTimeout(timer);
  try {
    const c = await api('/api/clock');
    setClock(c);
    clockKind = c.realTime ? 'Time now' : 'Simulated time';
    for (const n of document.querySelectorAll('[data-clock-kind]')) n.textContent = clockKind;
    for (const n of document.querySelectorAll('[data-clock]')) n.textContent = clockLabel();
    if (c.realTime) await runCallbacks().catch((err) => console.warn('call-backs', err.message));
    if (current && current.refresh) await current.refresh();
  } catch (err) {
    console.warn('poll failed', err.message);
  }
  timer = setTimeout(tick, current && current.pollFast && current.pollFast() ? LIVE_POLL_MS : POLL_MS);
}

// ---- top bar menus --------------------------------------------------------------
const navbar = document.querySelector('.ct-pill-navbar');
const ddBtn = document.querySelector('.ct-nav-dd__btn');
const ddPanel = document.getElementById('ct-features-menu');
const menuBtn = document.querySelector('.ct-nav-menu');
const narrow = () => window.matchMedia('(max-width: 899px)').matches;

function setFeatures(open) {
  ddBtn.setAttribute('aria-expanded', String(open));
  ddPanel.classList.toggle('is-open', open);
}
function setMenu(open) {
  menuBtn.setAttribute('aria-expanded', String(open));
  navbar.classList.toggle('is-open', open);
  if (open && narrow()) setFeatures(true);
}
function closeMenus() { setFeatures(false); setMenu(false); }

let hoverOpenedAt = 0;
ddBtn.addEventListener('click', () => {
  // A click right after the pointer opened the menu keeps it open instead of closing it.
  if (Date.now() - hoverOpenedAt < 500) return;
  setFeatures(ddBtn.getAttribute('aria-expanded') !== 'true');
});
menuBtn.addEventListener('click', () => setMenu(menuBtn.getAttribute('aria-expanded') !== 'true'));
document.addEventListener('click', (e) => { if (!navbar.contains(e.target)) closeMenus(); });
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  const wasOpen = ddBtn.getAttribute('aria-expanded') === 'true' || navbar.classList.contains('is-open');
  closeMenus();
  if (wasOpen) (narrow() ? menuBtn : ddBtn).focus();
});
// Desktop: the Features menu also opens on hover, and closes when the pointer leaves.
const dd = document.querySelector('.ct-nav-dd');
let hoverTimer = null;
dd.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse' && !narrow()) { clearTimeout(hoverTimer); if (!ddPanel.classList.contains('is-open')) hoverOpenedAt = Date.now(); setFeatures(true); } });
dd.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && !narrow()) hoverTimer = setTimeout(() => setFeatures(false), 180); });

// The navbar names the app after the device chosen on the app screen: Phone app, Tablet app,
// Laptop app or Keypad phone.
function labelApp() {
  let d = 'phone';
  try { d = localStorage.getItem('ct.app.device') || 'phone'; } catch { /* ignore */ }
  document.getElementById('nav-app').textContent = deviceLabel(d);
}
window.addEventListener('ct:device', labelApp);
labelApp();

initMotion();
mountSignature();
window.addEventListener('hashchange', route);
window.addEventListener('ct:refresh', tick);
route();
// Warm the shared config once the first screen is up, so the Call screen opens without waiting for it.
(window.requestIdleCallback || ((f) => setTimeout(f, 300)))(() => config().catch(() => {}));
