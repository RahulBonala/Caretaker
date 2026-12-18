'use strict';
// A medicine pack after a reader has looked at it: a strip (whole, part used, cut or torn), a box,
// a bottle or a tube. Only printed words count. The pack is compared with the prescription a nurse
// has checked, and its expiry date with today. Nothing is worked out from colour, shape or size,
// and no result tells a patient what to do: anything that is not a plain match goes to the nurse.
const { tidy, lettersOnly, similar, numbers, monthYear, daysBetween, clamp } = require('./text');
const L = require('./lexicon');
const { scorePack } = require('./score');

const TYPES = ['strip', 'box', 'bottle', 'tube', 'sachet'];
const whole = (v) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= 0 && n <= 200 && v !== null && v !== '' && v !== undefined ? n : null; };
// Units are written small, except international units, which are always IU.
const unitOf = (v) => { const u = tidy(v, 8).toLowerCase(); return u === 'iu' ? 'IU' : u; };
// What a pack contains, as [{ name, strength, unit }], from a list or from one line of text.
function compositionOf(raw) {
  const list = Array.isArray(raw) ? raw : String(raw || '').split(/\s+(?:and|&|\+)\s+|,/i).map((name) => ({ name }));
  return list.map((c) => (typeof c === 'string' ? { name: c } : c || {}))
    .map((c) => ({ name: tidy(c.name, 60).replace(/\b(tablets?|capsules?)\s*(ip|bp|usp)?$/i, '').trim(), strength: tidy(c.strength, 12).replace(/[^\d./]/g, ''), unit: unitOf(c.unit) }))
    .filter((c) => /\p{L}{2}/u.test(c.name)).slice(0, 6);
}
function normalizePack(raw = {}) {
  const brand = tidy(raw.brand, 80);
  const composition = compositionOf(raw.composition);
  const likely = tidy(raw.likely, 80);
  const strengths = composition.map((c) => c.strength).filter(Boolean);
  const mfg = monthYear(raw.mfg);
  let expiry = monthYear(raw.expiry);
  // "Best before 24 months from the date of manufacture" is an expiry date once the months are added.
  const months = /(\d{1,2})\s*months?/i.exec(String(raw.expiry || ''));
  if (!expiry && mfg && months) { const n = mfg.month - 1 + Number(months[1]); expiry = { month: (n % 12) + 1, year: mfg.year + Math.floor(n / 12) }; }
  const conf = Number(raw.confidence);
  return {
    type: TYPES.includes(String(raw.pack_type || raw.type || '').toLowerCase()) ? String(raw.pack_type || raw.type).toLowerCase() : 'pack',
    side: ['front', 'back', 'both'].includes(raw.side) ? raw.side : 'unknown',
    brand, composition, likely,
    form: tidy(raw.form, 20).toLowerCase() || L.detectForm(`${brand} ${composition.map((c) => c.name).join(' ')}`),
    strength: tidy(raw.strength, 20).replace(/[^\d./]/g, '') || strengths.join('/'),
    unit: unitOf(raw.unit) || (composition.find((c) => c.unit) || {}).unit || '',
    batch: tidy(raw.batch, 20), mfg, expiry, mrp: tidy(raw.mrp, 16), maker: tidy(raw.maker, 80),
    unitsTotal: whole(raw.units_total ?? raw.unitsTotal), unitsLeft: whole(raw.units_left ?? raw.unitsLeft),
    handNotes: tidy(raw.hand_notes ?? raw.handNotes, 80), partial: !!raw.partial,
    readable: !!raw.readable && !!(brand || composition.length || likely),
    confidence: Number.isFinite(conf) ? clamp(conf, 0, 1) : 0.5,
    note: tidy(raw.note, 200),
  };
}

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthText = (d) => (d ? `${MONTH_NAMES[d.month - 1]} ${d.year}` : '');
// A pack is good to the last day of its expiry month. soon: 30 days or fewer are left.
function expiryOf(pack, todayIso) {
  if (!pack.expiry) return { status: 'unknown', text: '' };
  const last = new Date(Date.UTC(pack.expiry.year, pack.expiry.month, 0)).toISOString().slice(0, 10);
  const left = todayIso ? daysBetween(todayIso, last) : 1000;
  return { status: left < 0 ? 'expired' : left <= 30 ? 'soon' : 'ok', text: monthText(pack.expiry), daysLeft: left };
}
// The words on a pack in one line: "Telvas H 40/12.5 (Telmisartan 40 mg + Hydrochlorothiazide 12.5 mg)".
// Each strength stays beside its own medicine and unit; a strength read apart from the contents is
// added only when the name does not already carry it.
function printedLine(pack) {
  const withDose = pack.composition.some((c) => c.strength);
  const made = pack.composition.map((c) => `${c.name}${c.strength ? ` ${c.strength} ${c.unit}`.trimEnd() : ''}`).join(' + ');
  const plain = pack.composition.map((c) => c.name).join(' + ');
  // A torn pack is named by what is left of its brand, or by what it most likely is: a fragment of
  // a word in brackets helps nobody.
  const name = pack.partial && (pack.brand || pack.likely) ? pack.brand || pack.likely
    : pack.brand && made && similar(pack.brand, plain) < 0.8 ? `${pack.brand} (${made})` : pack.brand && !withDose ? pack.brand : made || pack.brand || pack.likely;
  const loose = !withDose && pack.strength && !numbers(name).some((n) => numbers(pack.strength).includes(n)) ? `${pack.strength} ${pack.unit}`.trim() : '';
  return [name, loose].filter(Boolean).join(' ');
}

// ---- reading a pack from OCR text alone -------------------------------------------------------
// Used when no model answered, and as a second opinion on the batch block, which is plain print.
const AFTER = (label) => new RegExp(`${label}[\\s.:,-]*((?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\\s.\\-/,]*\\d{2,4}|\\d{1,2}\\s*[/\\-.]\\s*\\d{2,4})`, 'i');
function packFromText(text) {
  const t = String(text || '');
  const lines = t.split(/\r?\n/).map((l) => tidy(l, 80)).filter(Boolean);
  const made = L.genericsIn(t);
  const brandLine = lines.find((l) => l.length <= 40 && L.brandOf(l)) || '';
  const dose = /(\d+(?:\.\d+)?(?:\s*\/\s*\d+(?:\.\d+)?)?)\s*(mg|mcg|g|ml|iu)(?![a-z])/i.exec(t) || [];
  return normalizePack({
    brand: brandLine, composition: made.map((name) => ({ name })), strength: dose[1], unit: dose[2],
    batch: (/\bB(?:atch)?\.?\s*No\.?\s*[:.]?\s*([A-Z0-9][A-Z0-9-]{3,13})/i.exec(t) || [])[1],
    mfg: (AFTER('M(?:FG|FD)\\.?(?:\\s*(?:DATE|DT))?').exec(t) || [])[1],
    expiry: (AFTER('EXP(?:IRY)?\\.?(?:\\s*(?:DATE|DT))?').exec(t) || [])[1],
    mrp: (/M\.?\s*R\.?\s*P\.?\s*(?:Rs\.?|INR|\u20b9)?\s*[:.]?\s*(\d+(?:\.\d{1,2})?)/i.exec(t) || [])[1],
    readable: !!(brandLine || made.length), confidence: brandLine || made.length ? 0.6 : 0.2,
  });
}

// ---- comparing a pack with the checked prescription -------------------------------------------
// matched: the name (or what it contains) and the strength are a medicine on the list.
// name_differs: the name on the pack is close to one on the list but is not it (Telma H for Telma,
// a brand one letter away): a different medicine until a nurse says otherwise. sameContents says
// the medicine lists give both the same contents (Omlek RD SR for Omlek RD): then it is a nurse's
// look, not an alarm.
// name_only: the name is, the strength could not be read. strength_differs: the name is, the
// strength is not. same_ingredient: another brand with the same contents. partial: part of the
// name is missing but what remains fits one medicine on the list. different: not on the list.
const pieces = (pack) => [pack.brand, ...pack.composition.map((c) => c.name)].map((x) => lettersOnly(x)).filter((x) => x.length >= 4);
function fitsPartly(pack, rx) {
  const targets = [lettersOnly(rx.medicine), ...L.ingredientsOf(rx.medicine).map(lettersOnly)].filter((x) => x.length >= 5);
  return pieces(pack).some((frag) => targets.some((t) => (t.startsWith(frag) || t.endsWith(frag)) && frag.length >= 0.4 * t.length));
}
// The words of a name that say which medicine it is: no numbers, units or words for its form.
const FORM_WORDS = new Set(['tablet', 'tablets', 'tab', 'tabs', 'capsule', 'capsules', 'cap', 'caps', 'ip', 'bp', 'usp', 'mg', 'mcg', 'ml', 'gm', 'iu', 'gastro', 'resistant', 'enteric', 'film', 'coated',
  'dispersible', 'chewable', 'oral', 'suspension', 'syrup', 'solution', 'drops', 'injection', 'ointment', 'cream', 'gel', 'lotion', 'strip', 'of', 'and', 'the', 'for']);
const GENERIC_WORDS = new Set(L.GENERICS.flatMap((g) => g.split(' ')));
// Words that say how a medicine is let out in the body. They change how often it is taken.
const RELEASE_WORDS = new Set(['sr', 'er', 'xr', 'xl', 'cr', 'la', 'mr', 'pr', 'od', 'dsr', 'sustained', 'extended', 'prolonged', 'modified', 'controlled', 'delayed', 'release']);
// A brand as its own words: "Dolo 650 Paracetamol Tablets IP" is "dolo". The generic names printed
// beside a brand are its contents, not part of its name.
const nameWords = (v) => String(v || '').toLowerCase().replace(/[^a-z]+/g, ' ').split(' ').filter((w) => w && !FORM_WORDS.has(w));
const brandWords = (v) => { const all = nameWords(v); const own = all.filter((w) => !GENERIC_WORDS.has(w)); return own.length ? own : all; };
// Is the pack the very product the sheet names, or a close relative of it? Two things must hold.
// Where the medicine lists know both, their contents are the same. And neither name has a word the
// other lacks: one extra word (H, LA, SR, Plus, Forte) is a different medicine.
function sameProduct(pack, made, rx) {
  const onSheet = L.ingredientsOf(rx.medicine);
  if (onSheet.length && made.length && !(onSheet.length === made.length && onSheet.every((v, i) => v === made[i]))) return false;
  const [brand, want] = [brandWords(pack.brand), brandWords(rx.medicine)];
  if (!brand.length || !want.length) return true;
  // Where either side gives only what the medicine contains, any brand of it fits: but not a
  // slow-release form the sheet did not ask for.
  const generic = (ws) => ws.every((w) => GENERIC_WORDS.has(w));
  if (generic(brand) || generic(want)) return !nameWords(pack.brand).some((w) => RELEASE_WORDS.has(w) && !nameWords(rx.medicine).includes(w));
  const within = (xs, ys) => xs.every((w) => ys.includes(w));
  return within(want, brand) === within(brand, want);
}
// The strengths printed on the pack agree with the dose on the sheet: the same numbers, the first
// number, or (for a combination written as one number, as Amoxiclav 625 is for 500 + 125) their sum.
function sameStrength(onSheet, onPack, composition) {
  if (onSheet.every((n) => onPack.includes(n)) || onPack[0] === onSheet[0]) return true;
  const parts = composition.filter((c) => c.strength);
  const oneUnit = parts.length > 1 && parts.every((c) => c.unit && c.unit === parts[0].unit);
  return onSheet.length === 1 && oneUnit && Math.abs(parts.reduce((sum, c) => sum + (numbers(c.strength)[0] || 0), 0) - onSheet[0]) < 0.01;
}
function matchPack(pack, regimen = []) {
  if (!pack || !pack.readable) return { match: 'unread', rx: null };
  const composition = Array.isArray(pack.composition) ? pack.composition : compositionOf(pack.composition);
  const printed = [pack.brand, ...composition.map((c) => c.name)].filter(Boolean).join(' ');
  const hay = lettersOnly(printed);
  const made = L.ingredientsOf(printed);
  const same = (xs) => xs.length > 0 && xs.length === made.length && xs.every((v, i) => v === made[i]);
  // Another brand: the sheet names a brand, and the pack carries a different brand name (not just
  // the generic names) with the same contents.
  const otherBrand = (rx) => {
    const [mine, theirs] = [L.brandOf(pack.brand), L.brandOf(rx.medicine)];
    return !!pack.brand && !!theirs && !L.genericsIn(pack.brand).length && (mine ? mine !== theirs : similar(pack.brand, rx.medicine) < 0.82);
  };
  // How a medicine on the list fits the pack, best first: its name is on the pack and it is the
  // same product; its contents are the pack's contents; another brand of the same contents; or a
  // name that is only close (holds the name but is another product, or is spelt a little differently).
  const ORDER = ['name', 'contents', 'other_brand', 'close'];
  let hit = null;
  for (const rx of regimen) {
    const key = lettersOnly(rx.medicine);
    const held = key.length >= 4 && hay.includes(key);
    const spelt = !!pack.brand && similar(brandWords(pack.brand).join(''), brandWords(rx.medicine).join('')) >= 0.82;
    const how = held ? (sameProduct(pack, made, rx) ? 'name' : 'close') : same(L.ingredientsOf(rx.medicine)) ? (otherBrand(rx) ? 'other_brand' : 'contents') : spelt ? 'close' : null;
    if (how && (!hit || ORDER.indexOf(how) < ORDER.indexOf(hit.how))) hit = { rx, how };
  }
  if (!hit) {
    // Part of the name is missing: it counts only when it fits exactly one medicine on the list.
    const likely = pack.likely ? regimen.filter((rx) => similar(pack.likely, rx.medicine) >= 0.82 || L.sameIngredients(pack.likely, rx.medicine)) : [];
    const fits = likely.length ? likely : pack.partial ? regimen.filter((rx) => fitsPartly({ ...pack, composition }, rx)) : [];
    return fits.length === 1 ? { match: 'partial', rx: fits[0] } : { match: 'different', rx: null };
  }
  if (hit.how === 'other_brand') return { match: 'same_ingredient', rx: hit.rx };
  if (hit.how === 'close') return { match: 'name_differs', rx: hit.rx, sameContents: same(L.ingredientsOf(hit.rx.medicine)) };
  const onPack = numbers(pack.strength).length ? numbers(pack.strength) : composition.flatMap((c) => numbers(c.strength));
  const onSheet = numbers(hit.rx.dose);
  if (!onSheet.length) return { match: 'matched', rx: hit.rx };
  // A number in the brand name ("Inderal 10") can confirm the strength, never contradict it.
  if (!onPack.length) return { match: onSheet.every((n) => numbers(pack.brand).includes(n)) ? 'matched' : 'name_only', rx: hit.rx };
  return sameStrength(onSheet, onPack, composition) ? { match: 'matched', rx: hit.rx } : { match: 'strength_differs', rx: hit.rx };
}

// Everything the checks can say about one pack, in one object: what it reads, how sure, whether it
// is on the list, and its expiry date against today.
function checkPack(pack, regimen, todayIso, facts = {}) {
  const m = matchPack(pack, regimen);
  const printed = printedLine(pack);
  const scored = scorePack(pack, { ...facts, knownName: !!L.known(printed).kind });
  return { ...pack, printed, match: m.match, rx: m.rx, sameContents: !!m.sameContents, expiryStatus: expiryOf(pack, todayIso), empty: pack.unitsTotal > 0 && pack.unitsLeft === 0,
    score: scored.score, band: scored.band, bandLabel: scored.label, reasons: scored.reasons };
}

module.exports = { normalizePack, packFromText, matchPack, checkPack, expiryOf, printedLine, monthText };
