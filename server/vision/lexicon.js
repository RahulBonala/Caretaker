'use strict';
// What the reader knows about medicines, kept as plain lists a pharmacist can read and extend:
// generic names, common Indian brand names and what they contain, high-risk medicines, and the
// shorthand doctors write for when and how long. A real hospital would load its pharmacy list here.
// Nothing in this file decides a dose: it only helps check what was read and what to look at twice.
const { lettersOnly, similar, plainDashes } = require('./text');

const GENERICS = `acenocoumarol aceclofenac acyclovir adapalene albendazole alendronate allopurinol alprazolam ambroxol amiodarone
amitriptyline amlodipine amoxicillin apixaban aspirin atenolol atorvastatin azathioprine azithromycin baclofen betahistine betamethasone
bisacodyl bisoprolol budesonide carbamazepine carbidopa carbimazole cefixime cefpodoxime ceftriaxone cefuroxime cetirizine
chlorpheniramine chlorzoxazone cinnarizine ciprofloxacin clarithromycin clindamycin clobetasol clomiphene clonazepam clopidogrel
clotrimazole colchicine cyclosporine dabigatran dapagliflozin deflazacort dexamethasone dextromethorphan diazepam diclofenac digoxin
domperidone donepezil doxofylline doxycycline duloxetine dutasteride dydrogesterone empagliflozin enalapril enoxaparin erythromycin
escitalopram esomeprazole etoricoxib famotidine febuxostat fenofibrate fexofenadine finasteride fluconazole flunarizine fluoxetine
flupirtine formoterol furosemide gabapentin glibenclamide gliclazide glimepiride glipizide heparin hydrochlorothiazide
hydrocortisone hydroxychloroquine hydroxyzine ibuprofen insulin isotretinoin itraconazole ivabradine ivermectin ketoconazole
ketorolac lactulose letrozole levetiracetam levocetirizine levodopa levofloxacin levosalbutamol levothyroxine linezolid lithium
loperamide loratadine lorazepam losartan luliconazole mesalamine metformin methotrexate methylcobalamin methylprednisolone
metoclopramide metoprolol metronidazole minoxidil mirtazapine misoprostol mometasone montelukast morphine mupirocin naproxen
nicorandil nitrofurantoin nitroglycerin norethisterone norfloxacin nortriptyline ofloxacin olanzapine omeprazole ondansetron
ornidazole oseltamivir pantoprazole paracetamol permethrin phenytoin pioglitazone prednisolone pregabalin progesterone
propranolol quetiapine rabeprazole racecadotril ramipril ranitidine ranolazine rifaximin risperidone rivaroxaban ropinirole
rosuvastatin salbutamol sertraline sildenafil sitagliptin spironolactone sucralfate sulfasalazine sumatriptan tacrolimus tadalafil
tamsulosin tapentadol telmisartan teneligliptin terbinafine theophylline thiocolchicoside tinidazole tiotropium tizanidine
topiramate torsemide tramadol tretinoin trihexyphenidyl valproate vildagliptin voglibose warfarin zolpidem zinc iron calcium`.split(/\s+/);
// Names of more than one word, found before single words are looked at.
const PHRASES = ['clavulanic acid', 'folic acid', 'tranexamic acid', 'mefenamic acid', 'ursodeoxycholic acid', 'fusidic acid', 'ginkgo biloba',
  'vitamin d3', 'vitamin b12', 'vitamin c', 'ferrous ascorbate', 'ferrous fumarate', 'myo inositol', 'isosorbide dinitrate', 'isosorbide mononitrate',
  'insulin glargine', 'sodium bicarbonate', 'calcium acetate', 'calcium carbonate', 'benzoyl peroxide', 'salicylic acid', 'glycolic acid', 'mandelic acid'];
// Other spellings of the same thing, as printed on packs.
const SPELLINGS = { amoxycillin: 'amoxicillin', clavulanate: 'clavulanic acid', acetaminophen: 'paracetamol', cholecalciferol: 'vitamin d3',
  cyanocobalamin: 'vitamin b12', frusemide: 'furosemide', lignocaine: 'lidocaine', glyceryl: 'nitroglycerin', thyroxine: 'levothyroxine',
  esomeprazol: 'esomeprazole', rabeprazol: 'rabeprazole', pantoprazol: 'pantoprazole', omeprazol: 'omeprazole', inositol: 'myo inositol' };
// Short names for a fixed pair of generics.
const PAIRS = { amoxiclav: ['amoxicillin', 'clavulanic acid'], coamoxiclav: ['amoxicillin', 'clavulanic acid'], cotrimoxazole: ['sulfamethoxazole', 'trimethoprim'] };

// Words on a pack or a sheet that are not part of the medicine's name.
const NOT_A_NAME = /\b(hydrochloride|hcl|sodium|potassium|magnesium|maleate|besylate|besilate|succinate|tartrate|fumarate|phosphate|sulphate|sulfate|citrate|trihydrate|dihydrate|monohydrate|mesylate|ip|bp|usp|sr|er|xr|xl|cr|dsr|mr|ec|forte|plus|duo|dt|ds|tablets?|capsules?|caps?|tabs?|sustained|release|prolonged|extended|enteric|coated|gastro|resistant|film|and|with|mg|mcg|ml|iu|each|contains?)\b/g;
const words = (text) => String(text || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
// A name as a key: letters only, without strengths and the words above.
const nameKey = (text) => lettersOnly(words(text).replace(NOT_A_NAME, ' ').replace(/\d+(?:\.\d+)?/g, ' '));

// Brand name: what it contains. Kept to brands the sample data and the first test photos use,
// plus the most common ones. Anything not listed is not guessed at: it goes to the nurse.
const BRANDS = Object.fromEntries(`
telvas: telmisartan | telvas h: telmisartan, hydrochlorothiazide | telma: telmisartan | telma h: telmisartan, hydrochlorothiazide
omlek rd: rabeprazole, domperidone | omlek rd sr: rabeprazole, domperidone | razo: rabeprazole | razo d: rabeprazole, domperidone
flupistor p: flupirtine, paracetamol | inderal: propranolol | ginkoren d: ginkgo biloba, vitamin d3 | metital: myo inositol, metformin
redotil: racecadotril | easywin dsr: esomeprazole, domperidone | nexpro: esomeprazole | omez: omeprazole | omee d: omeprazole, domperidone
montek lc: montelukast, levocetirizine | montair: montelukast | montair lc: montelukast, levocetirizine | levocet: levocetirizine
dolo: paracetamol | crocin: paracetamol | calpol: paracetamol | combiflam: ibuprofen, paracetamol | brufen: ibuprofen
augmentin: amoxicillin, clavulanic acid | clavam: amoxicillin, clavulanic acid | moxikind cv: amoxicillin, clavulanic acid
pan: pantoprazole | pantocid: pantoprazole | pantop: pantoprazole | pan d: pantoprazole, domperidone | rantac: ranitidine
ecosprin: aspirin | ecosprin av: aspirin, atorvastatin | clopitab: clopidogrel | clopitab a: clopidogrel, aspirin | deplatt: clopidogrel
atorva: atorvastatin | storvas: atorvastatin | lipitor: atorvastatin | tonact: atorvastatin | rosuvas: rosuvastatin | crestor: rosuvastatin
metolar: metoprolol | betaloc: metoprolol | amlong: amlodipine | amlokind: amlodipine | stamlo: amlodipine | losar: losartan
cardace: ramipril | envas: enalapril | aten: atenolol | concor: bisoprolol | glycomet: metformin | glyciphage: metformin
amaryl: glimepiride | glimisave: glimepiride | januvia: sitagliptin | janumet: sitagliptin, metformin | galvus: vildagliptin
thyronorm: levothyroxine | eltroxin: levothyroxine | azithral: azithromycin | azee: azithromycin | taxim o: cefixime | zifi: cefixime
ceftum: cefuroxime | zinnat: cefuroxime | cifran: ciprofloxacin | ciplox: ciprofloxacin | metrogyl: metronidazole | flagyl: metronidazole
allegra: fexofenadine | okacet: cetirizine | cetzine: cetirizine | alerid: cetirizine | asthalin: salbutamol | zentel: albendazole
voveran: diclofenac | zerodol: aceclofenac | zerodol p: aceclofenac, paracetamol | ultracet: tramadol, paracetamol
shelcal: calcium, vitamin d3 | limcee: vitamin c | emeset: ondansetron | ondem: ondansetron | domstal: domperidone | perinorm: metoclopramide
sorbitrate: isosorbide dinitrate | lasix: furosemide | dytor: torsemide | aldactone: spironolactone | acitrom: acenocoumarol | warf: warfarin
xarelto: rivaroxaban | eliquis: apixaban | pradaxa: dabigatran | clexane: enoxaparin | lantus: insulin glargine | mixtard: insulin
actrapid: insulin | novorapid: insulin | humalog: insulin | tresiba: insulin | wysolone: prednisolone | medrol: methylprednisolone
eptoin: phenytoin | tegretol: carbamazepine | lanoxin: digoxin | cordarone: amiodarone | isotroin: isotretinoin | tretiva: isotretinoin
sotret: isotretinoin | acnelude: glycolic acid, salicylic acid, mandelic acid`.split(/[|\n]/).map((x) => x.trim()).filter(Boolean)
  .map((row) => { const [brand, made] = row.split(':'); return [nameKey(brand), made.split(',').map((x) => x.trim())]; }));

const GENERIC_SET = new Set([...GENERICS, ...PHRASES]);
// The closest name in a list to a word of six letters or more that is a letter or two off.
function nearest(word, list) {
  if (word.length < 6) return null;
  const bar = word.length >= 8 ? 0.82 : 0.86;
  let best = null;
  for (const g of list) {
    if (g.length < 6 || Math.abs(g.length - word.length) > 2) continue;
    const s = similar(g, word);
    if (s >= bar && (!best || s > best.s)) best = { g, s };
  }
  return best ? best.g : null;
}
// The generic names in a text, from the phrases and single words above. Spelling may be a little off.
function genericsIn(text) {
  let t = ` ${words(text)} `;
  const out = new Set();
  for (const p of PHRASES) if (t.includes(` ${p} `)) { out.add(p); t = t.replace(` ${p} `, ' '); }
  for (const w of t.replace(NOT_A_NAME, ' ').split(' ').filter((x) => x.length > 3 && /^[a-z]+$/.test(x))) {
    const fixed = SPELLINGS[w] || w;
    if (GENERIC_SET.has(fixed)) { out.add(fixed); continue; }
    const near = nearest(w, GENERICS);
    if (near) out.add(near);
  }
  return [...out];
}
// The brand in the lists that a name is, exactly or within a letter or two.
function brandOf(text) {
  const key = nameKey(text);
  if (!key) return null;
  if (BRANDS[key]) return key;
  return nearest(key, Object.keys(BRANDS));
}
// What a medicine name stands for, as generic names: from the name itself, a fixed pair or a brand.
function ingredientsOf(text) {
  const found = genericsIn(text);
  if (found.length) return found.sort();
  const key = nameKey(text);
  if (PAIRS[key]) return [...PAIRS[key]].sort();
  const brand = brandOf(text);
  return brand ? [...BRANDS[brand]].sort() : [];
}
// Is this a medicine name the lists know? kind: generic, brand, or null.
function known(text) {
  if (genericsIn(text).length || PAIRS[nameKey(text)]) return { kind: 'generic', ingredients: ingredientsOf(text) };
  const brand = brandOf(text);
  return brand ? { kind: 'brand', ingredients: [...BRANDS[brand]].sort() } : { kind: null, ingredients: [] };
}
const sameIngredients = (a, b) => { const x = ingredientsOf(a); const y = ingredientsOf(b); return x.length > 0 && x.length === y.length && x.every((v, i) => v === y[i]); };

// ---- high-risk medicines: a nurse always looks at these twice ---------------------------------
const HIGH_RISK_CATALOG = [
  { match: /\b(warfarin|acitrom|acenocoumarol|heparin|enoxaparin|clexane|rivaroxaban|xarelto|apixaban|eliquis|dabigatran|pradaxa)\b/i,
    reason: 'Anticoagulant: high bleeding risk, verify exact strength and INR schedule' },
  { match: /\b(insulin|mixtard|lantus|humalog|novorapid|actrapid|tresiba|glargine|glimepiride|amaryl|glibenclamide|gliclazide|glipizide)\b/i,
    reason: 'Hypoglycemia risk: verify meal timing and exact units or mg strength' },
  { match: /\b(methotrexate|digoxin|lanoxin|lithium|phenytoin|eptoin|carbamazepine|tegretol|tacrolimus|cyclosporine|isotretinoin)\b/i,
    reason: 'Narrow therapeutic index or high-alert drug: verify schedule and dose' },
  { match: /\b(morphine|fentanyl|tramadol|codeine|alprazolam|clonazepam|lorazepam|zolpidem|diazepam)\b/i,
    reason: 'Controlled sedative or opioid: fall, drowsiness, and overdose risk' },
  { match: /\b(prednisolone|wysolone|dexamethasone|methylprednisolone|medrol|amiodarone|cordarone|nitroglycerin|sorbitrate)\b/i,
    reason: 'Potent systemic or cardiac medication: verify taper and exact dose' },
];
function checkHighRisk(drugName, rawText = '', strength = '', unit = '') {
  const combined = `${drugName || ''} ${rawText || ''}`.trim();
  for (const entry of HIGH_RISK_CATALOG) {
    if (entry.match.test(combined)) return { high_risk_flag: true, high_risk_reason: entry.reason };
  }
  // Dangerous shorthand: trailing zero ("5.0 mg" can be misread as "50 mg") or leading decimal (".5 mg").
  if (/\b\d+\.0\s*(?:mg|mcg|g|ml|iu|u)\b/i.test(rawText) || /(?:^|\s)\.\d+\s*(?:mg|mcg|g|ml|iu|u)\b/i.test(rawText)) {
    return { high_risk_flag: true, high_risk_reason: 'Ambiguous decimal notation in dosage: verify exact strength' };
  }
  if (/^\d+$/.test(String(strength)) && Number(strength) > 2000 && String(unit).toLowerCase() === 'mg') {
    return { high_risk_flag: true, high_risk_reason: 'Unusually high mg strength: verify dosage before activating' };
  }
  return { high_risk_flag: false, high_risk_reason: null };
}
// Two medicines that are each fine alone but need a second look together: a blood thinner or
// antiplatelet next to a pain reliever of the NSAID family.
const THINNER_RE = /\b(warfarin|acitrom|acenocoumarol|heparin|enoxaparin|rivaroxaban|apixaban|dabigatran|aspirin|ecosprin|clopidogrel)\b/i;
const NSAID_RE = /\b(ibuprofen|brufen|diclofenac|voveran|naproxen|aceclofenac|ketorolac|piroxicam|indomethacin)\b/i;
const COMBO_REASON = 'Blood thinner and pain reliever on one sheet: confirm both with the doctor before calls start';

// ---- form: what kind of thing a line is, and whether it is swallowed --------------------------
// The words a sheet or a reader uses for each kind. The first that matches wins, so the kinds that
// are put on come before the ones that are swallowed: "foaming face wash" is a wash, not a liquid.
const FORMS = [
  // A mouthwash or gargle is used and spat out: it is named before "wash", which is for the skin.
  [/\b(mouth\s*wash|mouthwash|gargle|mouth\s*rinse|oral\s*rinse)\b/i, 'mouthwash'],
  [/\b(shampoo|conditioner|hair\s*(?:wash|mask|pack))\b/i, 'shampoo'], [/\b(serum)\b/i, 'serum'], [/\b(sun\s*screen|sun\s*block|spf)\b/i, 'sunscreen'],
  [/\b(face\s*wash|facewash|foaming\s*(?:wash|cleanser|fw)|body\s*wash|bodywash|cleanser|soap|scrub|\bf\/w)\b/i, 'wash'],
  [/\b(moisturi[sz]er|moisturi[sz]ing|lotion|emollient|toner|face\s*(?:mask|pack)|(?:hair|scalp|body|massage)\s*oil)\b/i, 'lotion'],
  [/\b(?:skin|body|acne|scalp|hair|face|foot|topical)\b.{0,24}\bspray\b/i, 'skin spray'],
  [/\b(dusting\s*powder|talc(?:um)?(?:\s*powder)?|prickly\s*heat\s*powder)\b/i, 'dusting powder'],
  [/\b(oint(?:ment)?|cream|gel|balm|paste|nail\s*lacquer)\b/i, 'ointment'],
  // On the skin or put in, but a medicine with its own times: never optional like a moisturiser.
  [/\b(patch(?:es)?)\b/i, 'patch'], [/\b(suppositor(?:y|ies)|pessar(?:y|ies)|enema)\b/i, 'suppository'],
  [/\b(spray)\b/i, 'spray'], [/\b(cap(?:sule)?s?)\b/i, 'capsule'], [/\b(syp|syr(?:up)?|susp(?:ension)?|liquid|elixir|linctus)\b/i, 'syrup'],
  [/\b(inj(?:ection)?)\b/i, 'injection'], [/\b(drops?|eye\s*drops?)\b/i, 'drops'],
  [/\b(inhalers?|puffs?|rotacaps?|respules?|nebuli[sz]\w*)\b/i, 'inhaler'], [/\b(sachets?)\b/i, 'sachet'], [/\b(powder)\b/i, 'powder'], [/\b(tab(?:let)?s?)\b/i, 'tablet'],
];
const SWALLOWED = new Set(['tablet', 'capsule', 'syrup', 'powder', 'sachet']);
const findForm = (text) => { for (const [re, form] of FORMS) if (re.test(String(text || ''))) return form; return null; };
function detectForm(text) { return findForm(text) || 'tablet'; }
const isSwallowed = (form) => SWALLOWED.has(String(form || 'tablet').toLowerCase());
// Put on the skin or hair. (A spray or drops may be for the nose, eyes or ears, so they are not here.)
const APPLIED = new Set(['ointment', 'lotion', 'shampoo', 'wash', 'sunscreen', 'serum', 'skin spray', 'dusting powder']);
const isApplied = (form) => APPLIED.has(String(form || '').toLowerCase());
// What kind of thing one line is, from the name on the sheet, what the reader called it, and the
// rest of the line. A reader may call a face wash "liquid" and a moisturiser "cream" or "other":
// a word that says it is put on the skin or hair wins wherever it is found, and the reader's own
// word is used only when it is one of the kinds this app knows.
function formOf(said, name = '', text = '') {
  const [byName, bySaid, byText] = [name, said, text].map(findForm);
  // An antacid or a mouth gel is called a gel and is not put on the skin.
  if (ORAL_GEL_RE.test(`${name} ${text}`)) return 'syrup';
  const putOn = [byName, bySaid, byText].find((f) => f && APPLIED.has(f));
  // A name that itself says the thing is not swallowed ("Mouth Wash", "Respules", "Eye Drops")
  // is believed over a reader that called the line a tablet.
  const named = byName && !SWALLOWED.has(byName) ? byName : null;
  return putOn || named || bySaid || byName || byText || 'tablet';
}
const ORAL_GEL_RE = /\b(mucaine|digene|gelusil|sucral\w*|sucrafil|antacid|oral gel)\b/i;
// How a line is used, which decides the words of its reminder: "applied" for the skin and hair
// (reminders only if the patient wants them), "used" for drops, sprays, inhalers, mouthwashes,
// patches and suppositories (medicines with set times, but never "a tablet" that is "taken"),
// "taken" for everything swallowed or injected.
const USED = new Set(['drops', 'spray', 'inhaler', 'mouthwash', 'patch', 'suppository']);
const useOf = (form) => (isApplied(form) ? 'applied' : USED.has(String(form || '').toLowerCase()) ? 'used' : 'taken');

// ---- shorthand for when and how long ----------------------------------------------------------
const SOS_RE = /\b(sos|p\.?r\.?n\.?|as needed|when required|if needed|for pain|for fever|when in pain)\b/i;
// The times of day a line gives, as morning-noon-night. found is false when the line gives none:
// the reader never makes up a time, the caller decides what to do with a line that has none.
// marks is true when the line had dose marks (1-0-1), which count for more than a word like "daily".
function frequencyOf(text) {
  const t = plainDashes(text);
  const three = /(?<![\d./-])([0-9])\s*-\s*([0-9])\s*-\s*([0-9])(?:\s*-\s*([0-9]))?(?![\d./-])/.exec(t);
  if (three) return { code: three[0].replace(/\s+/g, ''), found: true, marks: true };
  // Two marks stand for morning and night: "1 - 0" is morning only, "0 - 1" night only.
  const two = /(?<![\d./-])([0-3])\s*-+\s*([0-3])(?![\d./-]|\s*(?:days?|d\b|weeks?|wks?|months?|mg|mcg|ml|hrs?|hours?|%))/.exec(t);
  if (two && (two[1] !== '0' || two[2] !== '0')) return { code: `${two[1]}-0-${two[2]}`, found: true, marks: true };
  if (/\b(qid|qds|four\s*times|4\s*times)\b/i.test(t)) return { code: '1-1-1-1', found: true };
  if (/\b(tds|tid|thrice|3\s*times)\b/i.test(t)) return { code: '1-1-1', found: true };
  if (/\b(bd|bid|twice|2\s*times)\b/i.test(t) || /\bM\s*[/&,+]?\s*[NE]\b/.test(t)) return { code: '1-0-1', found: true };
  if (/\b(hs|bedtime|at\s*night|nightly)\b/i.test(t) && !/\b(morning|breakfast|lunch)\b/i.test(t)) return { code: '0-0-1', found: true };
  if (/\b(morning|breakfast)\b/i.test(t) && /\b(dinner|night|evening)\b/i.test(t)) return { code: '1-0-1', found: true };
  if (/\b(od|once|daily|morning|breakfast)\b/i.test(t) || /\(M\)/.test(t)) return { code: '1-0-0', found: true };
  if (/\b(lunch|afternoon)\b/i.test(t) || /\(A\)/.test(t)) return { code: '0-1-0', found: true };
  if (/\b(dinner|evening|night)\b/i.test(t) || /\((?:N|E)\)/.test(t)) return { code: '0-0-1', found: true };
  return { code: '', found: false };
}
// How many days a line says: "x 5 days", "for 2 weeks", "x 1 month", or the fractions 5/7, 2/52, 1/12.
function durationOf(text) {
  const t = String(text || '').toLowerCase();
  let m = /(\d{1,3})\s*(days?|d\b|weeks?|wks?|months?|mths?)/.exec(t);
  if (m) return Math.min(365, Number(m[1]) * (m[2].startsWith('d') ? 1 : m[2].startsWith('w') ? 7 : 30)) || null;
  m = /(?<![\d/])(\d{1,2})\s*\/\s*(7|52|12)(?![\d/])/.exec(t);
  return m ? Math.min(365, Number(m[1]) * { 7: 1, 52: 7, 12: 30 }[m[2]]) || null : null;
}

module.exports = { GENERICS, genericsIn, brandOf, ingredientsOf, known, sameIngredients, HIGH_RISK_CATALOG, checkHighRisk,
  THINNER_RE, NSAID_RE, COMBO_REASON, detectForm, formOf, useOf, isSwallowed, isApplied, SOS_RE, frequencyOf, durationOf };
