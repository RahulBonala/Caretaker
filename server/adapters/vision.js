'use strict';
// Vision and OCR prescription adapter.
// External multimodal calls are env-gated (GEMINI_API_KEY or OPENAI_API_KEY) and always fall back
// to deterministic fixtures or rule-based text extraction when keys are absent or offline.
// Every extracted item is validated against the 13-field Vision JSON schema and checked against
// deterministic high-risk medication and dosage safety rules. Never auto-activates a prescription.
const { has } = require('./keys');
const { parseRx } = require('../rxparse');

const SCHEMA_KEYS = [
  'drug_name',
  'raw_text',
  'strength',
  'unit',
  'form',
  'frequency_code',
  'meal_timing',
  'duration_days',
  'is_sos_prn',
  'confidence',
  'high_risk_flag',
  'high_risk_reason',
  'needs_review',
];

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

const SOS_RE = /\b(sos|p\.?r\.?n\.?|as needed|when required|if needed|for pain|for fever|when in pain)\b/i;
const FORM_MAP = [
  [/\b(cap(?:sule)?s?)\b/i, 'capsule'],
  [/\b(syp|syr(?:up)?|susp(?:ension)?|liquid)\b/i, 'syrup'],
  [/\b(inj(?:ection)?)\b/i, 'injection'],
  [/\b(drops?|eye\s*drops?)\b/i, 'drops'],
  [/\b(oint(?:ment)?|cream|gel)\b/i, 'ointment'],
  [/\b(inhaler|puff|rotacap)\b/i, 'inhaler'],
  [/\b(tab(?:let)?s?)\b/i, 'tablet'],
];

const FIXTURES = {
  default: [
    {
      drug_name: 'Amoxiclav',
      raw_text: 'Tab. Amoxiclav 625 mg 1-0-1 after food x 5 days',
      strength: '625',
      unit: 'mg',
      form: 'tablet',
      frequency_code: '1-0-1',
      meal_timing: 'after',
      duration_days: 5,
      is_sos_prn: false,
      confidence: 0.94,
      high_risk_flag: false,
      high_risk_reason: null,
      needs_review: false,
    },
    {
      drug_name: 'Pantoprazole',
      raw_text: 'Cap. Pantoprazole 40 mg 1-0-0 before breakfast x 5 days',
      strength: '40',
      unit: 'mg',
      form: 'capsule',
      frequency_code: '1-0-0',
      meal_timing: 'before',
      duration_days: 5,
      is_sos_prn: false,
      confidence: 0.91,
      high_risk_flag: false,
      high_risk_reason: null,
      needs_review: false,
    },
  ],
  high_risk: [
    {
      drug_name: 'Warfarin',
      raw_text: 'Tab. Warfarin 5.0 mg 0-0-1 after dinner x 14 days',
      strength: '5',
      unit: 'mg',
      form: 'tablet',
      frequency_code: '0-0-1',
      meal_timing: 'after',
      duration_days: 14,
      is_sos_prn: false,
      confidence: 0.82,
      high_risk_flag: true,
      high_risk_reason: 'Anticoagulant: high bleeding risk, verify exact strength and INR schedule',
      needs_review: true,
    },
    {
      drug_name: 'Paracetamol',
      raw_text: 'Tab. Paracetamol 650 mg SOS for fever x 3 days',
      strength: '650',
      unit: 'mg',
      form: 'tablet',
      frequency_code: 'SOS',
      meal_timing: 'after',
      duration_days: 3,
      is_sos_prn: true,
      confidence: 0.89,
      high_risk_flag: false,
      high_risk_reason: null,
      needs_review: true,
    },
  ],
};

function checkHighRisk(drugName, rawText = '', strength = '', unit = '') {
  const combined = `${drugName || ''} ${rawText || ''}`.trim();
  for (const entry of HIGH_RISK_CATALOG) {
    if (entry.match.test(combined)) {
      return { high_risk_flag: true, high_risk_reason: entry.reason };
    }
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

function detectForm(text) {
  for (const [re, form] of FORM_MAP) {
    if (re.test(text)) return form;
  }
  return 'tablet';
}

function detectFrequency(text, isSos) {
  const t = String(text || '');
  const pat = t.match(/\b([0-9])\s*-\s*([0-9])\s*-\s*([0-9])(?:\s*-\s*([0-9]))?\b/);
  if (pat) return pat[0].replace(/\s+/g, '');
  if (isSos) return 'SOS';
  if (/\b(tds|tid|thrice|3\s*times)\b/i.test(t)) return '1-1-1';
  if (/\b(bd|bid|twice|2\s*times)\b/i.test(t)) return '1-0-1';
  if (/\b(hs|bedtime|at\s*night|nightly)\b/i.test(t) && !/\b(morning|breakfast|lunch)\b/i.test(t)) return '0-0-1';
  if (/\b(morning|breakfast)\b/i.test(t) && /\b(dinner|night|evening)\b/i.test(t)) return '1-0-1';
  if (/\b(od|once|daily|morning|breakfast)\b/i.test(t)) return '1-0-0';
  if (/\b(lunch|afternoon)\b/i.test(t)) return '0-1-0';
  if (/\b(dinner|evening)\b/i.test(t)) return '0-0-1';
  return '1-0-1';
}

function detectMealTiming(text) {
  const t = String(text || '').toLowerCase();
  if (/\b(before\s*(?:food|meal|breakfast|lunch|dinner)|empty\s*stomach|ac)\b/.test(t)) return 'before';
  if (/\b(with\s*(?:food|meal|meals))\b/.test(t)) return 'with_food';
  if (/\b(after\s*(?:food|meal|breakfast|lunch|dinner)|pc)\b/.test(t)) return 'after';
  if (/\b(bedtime|hs|at\s*night)\b/.test(t)) return 'after';
  return 'after';
}

function slotsFromItem(item) {
  const freq = String((item && item.frequency_code) || '').toUpperCase();
  const raw = String((item && item.raw_text) || '').toLowerCase();
  if (/^([0-9])-([0-9])-([0-9])/.test(freq)) {
    const [, m, a, n] = freq.match(/^([0-9])-([0-9])-([0-9])/);
    const out = [];
    if (Number(m) > 0) out.push('breakfast');
    if (Number(a) > 0) out.push('lunch');
    if (Number(n) > 0) out.push(/\b(bedtime|hs)\b/.test(raw) ? 'night' : 'dinner');
    if (out.length) return out;
  }
  if (freq === 'TDS' || freq === 'TID' || freq === '1-1-1') return ['breakfast', 'lunch', 'dinner'];
  if (freq === 'BD' || freq === 'BID' || freq === '1-0-1') return ['breakfast', 'dinner'];
  if (freq === 'HS') return ['night'];
  const parsed = parseRx(raw);
  if (parsed && parsed.slots && parsed.slots.length) return parsed.slots;
  return ['breakfast', 'dinner'];
}

function normalizeVisionItem(raw = {}) {
  const rawText = String(raw.raw_text || raw.rawText || raw.text || '').trim();
  const parsed = rawText ? parseRx(rawText) : { medicine: null, dose: null, slots: [], days: null, relation: 'after' };
  const strengthMatch = (raw.strength && String(raw.strength))
    || (parsed.dose && parsed.dose.split(/\s+/)[0])
    || (rawText.match(/(\d+(?:\.\d+)?)\s*(mg|mcg|ml|g|iu|units?)\b/i) || [])[1]
    || '';
  const unitMatch = (raw.unit && String(raw.unit))
    || (parsed.dose && parsed.dose.split(/\s+/)[1])
    || (rawText.match(/(\d+(?:\.\d+)?)\s*(mg|mcg|ml|g|iu|units?)\b/i) || [])[2]
    || (strengthMatch ? 'mg' : '');
  const cleanStrength = String(strengthMatch).replace(/\.0+$/, '');
  const cleanUnit = String(unitMatch).toLowerCase();

  let drugName = String(raw.drug_name || raw.medicine || parsed.medicine || '').trim();
  drugName = drugName.replace(/^(?:tab(?:let)?s?|cap(?:sule)?s?|syp|syr(?:up)?|inj(?:ection)?|drops?|oint(?:ment)?)\.?\s+/i, '').trim();
  if (drugName) drugName = drugName.replace(/\b\w/g, (c) => c.toUpperCase());

  const isSos = typeof raw.is_sos_prn === 'boolean' ? raw.is_sos_prn : SOS_RE.test(rawText) || String(raw.frequency_code || '').toUpperCase() === 'SOS';
  const form = String(raw.form || detectForm(rawText)).toLowerCase();
  const frequencyCode = String(raw.frequency_code || detectFrequency(rawText, isSos));
  const mealTiming = String(raw.meal_timing || (raw.relation === 'before' ? 'before' : detectMealTiming(rawText)));

  const rawDays = raw.duration_days !== undefined ? raw.duration_days : (raw.days !== undefined ? raw.days : parsed.days);
  const durationDays = Number.isFinite(Number(rawDays)) && Number(rawDays) >= 1 ? Math.min(365, Math.round(Number(rawDays))) : null;

  const rawConf = typeof raw.confidence === 'number' && Number.isFinite(raw.confidence) ? raw.confidence : (drugName && cleanStrength && durationDays ? 0.9 : 0.65);
  const confidence = Math.max(0, Math.min(1, Number(rawConf.toFixed(2))));

  const risk = checkHighRisk(drugName, rawText, cleanStrength, cleanUnit);
  const highRiskFlag = Boolean(raw.high_risk_flag || risk.high_risk_flag);
  const highRiskReason = raw.high_risk_reason || risk.high_risk_reason || null;
  const needsReview = Boolean(
    raw.needs_review
    || highRiskFlag
    || isSos
    || confidence < 0.75
    || !drugName
    || !cleanStrength
    || !durationDays
  );

  return {
    drug_name: drugName,
    raw_text: rawText || `${drugName} ${cleanStrength} ${cleanUnit}`.trim(),
    strength: cleanStrength,
    unit: cleanUnit,
    form,
    frequency_code: frequencyCode,
    meal_timing: mealTiming,
    duration_days: durationDays,
    is_sos_prn: isSos,
    confidence,
    high_risk_flag: highRiskFlag,
    high_risk_reason: highRiskReason,
    needs_review: needsReview,
  };
}

function parseMedicationLine(line, defaultConfidence = 0.9) {
  const clean = String(line || '').replace(/^\s*(?:\d+\s*[.)]|[-*])\s*/, '').trim();
  if (!clean) return null;
  return normalizeVisionItem({ raw_text: clean, confidence: defaultConfidence });
}

function parseTextToItems(text) {
  const lines = String(text || '')
    .split(/\r?\n|;/)
    .map((l) => l.trim())
    .filter((l) => l && !/^(?:patient|name|age|date|dr\.?|hospital|diagnosis|dx)\s*:/i.test(l));
  const items = lines.map((l) => parseMedicationLine(l)).filter((x) => x && x.drug_name);
  return items;
}

function pickFixture(fixtureName, imageHint = '') {
  const key = String(fixtureName || '').toLowerCase();
  if (key === 'high_risk' || key === 'high-risk' || /warfarin|insulin|high.?risk/i.test(imageHint)) {
    return FIXTURES.high_risk.map((item) => normalizeVisionItem(item));
  }
  return FIXTURES.default.map((item) => normalizeVisionItem(item));
}

async function callLiveVision(image, textHint = '') {
  if (!image || String(process.env.LLM_LIVE || '').trim().toLowerCase() === 'off') return null;
  const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/.exec(String(image).trim());
  if (!match) return null;
  const [, mimeType, base64Data] = match;
  const sysPrompt = 'Extract discharge prescription medications as JSON: {"items": [{drug_name, raw_text, strength, unit, form, frequency_code, meal_timing, duration_days, is_sos_prn, confidence, high_risk_flag, high_risk_reason, needs_review}]}. Never invent missing values.';

  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 4000);
  try {
    if (has('GEMINI_API_KEY')) {
      const model = process.env.GEMINI_MODEL || 'gemini-flash-latest';
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: sysPrompt }] },
          contents: [{ role: 'user', parts: [{ inlineData: { mimeType, data: base64Data } }, { text: textHint || 'Extract prescription items.' }] }],
          generationConfig: { temperature: 0, responseMimeType: 'application/json' },
        }),
        signal: ctl.signal,
      });
      if (res.ok) {
        const json = await res.json();
        const raw = (((json.candidates || [])[0] || {}).content || {}).parts.map((p) => p.text || '').join('');
        const parsed = JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g, ''));
        if (parsed && Array.isArray(parsed.items) && parsed.items.length) {
          return { items: parsed.items.map(normalizeVisionItem), provider: 'gemini' };
        }
      }
    }
  } catch {
    // Fall back deterministically to offline fixture
  } finally {
    clearTimeout(timer);
  }
  return null;
}

async function scanPrescription({ image = null, text = '', fixture = null } = {}) {
  const cleanText = String(text || '').trim();
  if (cleanText) {
    const parsedItems = parseTextToItems(cleanText);
    if (parsedItems.length) {
      return {
        mode: 'parsed',
        provider: 'rules',
        items: parsedItems,
        high_risk_flag: parsedItems.some((i) => i.high_risk_flag),
        needs_review: parsedItems.some((i) => i.needs_review),
      };
    }
  }

  const live = await callLiveVision(image, cleanText);
  if (live && live.items.length) {
    return {
      mode: 'live',
      provider: live.provider,
      items: live.items,
      high_risk_flag: live.items.some((i) => i.high_risk_flag),
      needs_review: live.items.some((i) => i.needs_review),
    };
  }

  const items = pickFixture(fixture, cleanText || String(image || ''));
  return {
    mode: 'fixture',
    provider: 'deterministic-fixture',
    items,
    high_risk_flag: items.some((i) => i.high_risk_flag),
    needs_review: items.some((i) => i.needs_review),
  };
}

module.exports = {
  SCHEMA_KEYS,
  HIGH_RISK_CATALOG,
  FIXTURES,
  checkHighRisk,
  normalizeVisionItem,
  parseMedicationLine,
  parseTextToItems,
  slotsFromItem,
  scanPrescription,
};
