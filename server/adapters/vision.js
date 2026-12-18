'use strict';
// Vision adapter: the one door the rest of the app uses to read a photo or a PDF.
// The reader itself lives in server/vision (start with index.js there). External calls are
// env-gated (SARVAM_API_KEY, GEMINI_API_KEY, OPENAI_API_KEY) and fall back to the named samples
// or to rule-based reading when keys are absent or offline. Every prescription line is put into
// the 13-field schema and checked against the high-risk rules. Nothing read here ever starts a
// call or logs a dose: a nurse confirms each line first.
const reader = require('../vision');
const sheet = require('../vision/sheet');
const pack = require('../vision/pack');
const labreport = require('../vision/labreport');
const lexicon = require('../vision/lexicon');
const models = require('../vision/models');
const { ocrText, fileParts } = models;
const { FIXTURES, REPORTS, SAMPLE_REPORT_FILES } = require('../vision/fixtures');
const { FIELD_WORDS, BANDS } = require('../vision/score');

module.exports = {
  ...reader,
  SCHEMA_KEYS: sheet.SCHEMA_KEYS, NO_TIMES: sheet.NO_TIMES, MAX_LINES: sheet.MAX_LINES, FIELD_WORDS, BANDS, FIXTURES, REPORTS, SAMPLE_REPORT_FILES,
  normalizeVisionItem: sheet.normalizeVisionItem, parseMedicationLine: sheet.parseMedicationLine, parseTextToItems: sheet.parseTextToItems,
  applyComboRules: sheet.applyComboRules, slotsFromItem: sheet.slotsFromItem, scheduleOf: sheet.scheduleOf, kindOfLine: sheet.kindOfLine,
  meaningOf: sheet.meaningOf, reviewOf: sheet.reviewOf, headerOf: sheet.headerOf, sheetChecks: sheet.sheetChecks, scoreSheet: sheet.scoreSheet, WRONG_KIND: sheet.WRONG_KIND,
  matchStrip: pack.matchPack, matchPack: pack.matchPack, checkPack: pack.checkPack, normalizePack: pack.normalizePack,
  summaryOf: labreport.summaryOf, normalizeResult: labreport.normalizeResult,
  HIGH_RISK_CATALOG: lexicon.HIGH_RISK_CATALOG, checkHighRisk: lexicon.checkHighRisk, ocrText, fileParts,
  canRead: () => models.liveOn() && models.anyReader(),
};
