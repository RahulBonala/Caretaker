// Feedback for actions (styles in css/motion.css): a button that must be held, a tick that draws
// itself, a small burst where a job is done, and the step forward between screens.

const reduced = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

// A tick inside a ring. The strokes draw themselves when it enters the page.
export const tick = (cls = '') => `<svg class="ct-tick ${cls}" viewBox="0 0 24 24" aria-hidden="true"><circle class="ct-tick__ring" cx="12" cy="12" r="10" pathLength="1"/><path class="ct-tick__mark" d="M7.5 12.5l3 3 6-6.5" pathLength="1"/></svg>`;

// A few dots leave `node` and fade. Once, for a job that is done. Nothing under reduced motion.
export function burst(node, count = 10) {
  if (!node || reduced()) return;
  const box = document.createElement('span');
  box.className = 'ct-burst';
  box.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < count; i += 1) {
    const dot = document.createElement('i');
    dot.style.setProperty('--a', `${Math.round((360 / count) * i + (i % 2 ? 12 : -8))}deg`);
    dot.style.setProperty('--d', `${(1.6 + (i % 3) * 0.5).toFixed(1)}rem`);
    box.appendChild(dot);
  }
  node.appendChild(box);
  setTimeout(() => box.remove(), 800);
}

// Hold to confirm, for a button that wipes data. The button fills while it is held (pointer,
// Space or Enter) and `run` is called only when the hold completes; letting go early cancels.
// A plain press is never enough by itself: it arms the button ("Press again to confirm") and a
// second press, more than half a second later and within four seconds, runs it. So a stray click
// or a double click does nothing, and someone who cannot hold a button (a screen reader, a
// switch) still has a way through.
export function holdToConfirm(btn, run, { ms = 1400 } = {}) {
  if (!btn) return () => {};
  const label = btn.innerHTML;
  btn.classList.add('ct-hold');
  btn.style.setProperty('--hold-ms', `${ms}ms`);
  if (!btn.title) btn.title = 'Press and hold';
  let timer = 0;
  let fired = false;   // the click that ends a completed hold is not a second press
  let armedAt = 0;
  let armTimer = 0;
  const stop = () => { clearTimeout(timer); timer = 0; btn.classList.remove('is-holding'); };
  const disarm = () => { clearTimeout(armTimer); armedAt = 0; btn.classList.remove('is-armed'); btn.innerHTML = label; };
  const go = () => { stop(); disarm(); run(btn); };
  const start = () => {
    fired = false;
    if (timer || btn.disabled || btn.classList.contains('ct-btn--loading')) return;
    btn.classList.add('is-holding');
    timer = setTimeout(() => { fired = true; go(); }, ms);
  };
  // A press that was let go before the hold was full.
  const press = () => {
    if (btn.disabled || btn.classList.contains('ct-btn--loading')) return;
    if (armedAt) { if (Date.now() - armedAt > 600) go(); return; }
    armedAt = Date.now();
    btn.classList.add('is-armed');
    btn.textContent = 'Press again to confirm';
    armTimer = setTimeout(disarm, 4000);
  };
  const isKey = (e) => e.key === ' ' || e.key === 'Enter';
  btn.addEventListener('pointerdown', (e) => { if (e.button === 0 || e.pointerType !== 'mouse') start(); });
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel', 'blur']) btn.addEventListener(ev, stop);
  btn.addEventListener('keydown', (e) => { if (isKey(e)) { e.preventDefault(); if (!e.repeat) start(); } });
  btn.addEventListener('keyup', (e) => { if (isKey(e)) { e.preventDefault(); if (timer) { stop(); press(); } } });
  btn.addEventListener('click', (e) => { e.preventDefault(); if (fired) { fired = false; return; } stop(); press(); });
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
  return () => { stop(); clearTimeout(armTimer); };
}

// The next screen of one piece of work (desk, then nurse, then the patient's phone): the page
// leaves to the left and the next one arrives from the right, where the browser can do that.
export function goNext(hash) {
  const root = document.documentElement;
  root.dataset.nav = 'next';
  setTimeout(() => { delete root.dataset.nav; }, 900);
  location.hash = hash;
}

// Runs `draw` so that what changes fades from the old look to the new (where the browser can).
export function morph(draw) {
  if (document.startViewTransition && !reduced()) document.startViewTransition(draw);
  else draw();
}
