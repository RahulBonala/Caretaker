'use strict';
// Scans: one record per photo job (a prescription sheet, a pack, a question with a photo), and
// the photos that go with it. Photos live apart from the state (see store.js) under random keys.
// A handler never deletes a photo itself: a change may run twice in shared mode, so it lists the
// keys in req.dropPhotos and they are deleted once the change is saved (see act in app.js).
const { randomUUID } = require('crypto');
const store = require('./store');
const M = require('./model');

const MAX_PHOTO_CHARS = 900000;
const MAX_PAGES = 4;
// Where a sheet came from when the patient sent it: nobody at the hospital has seen the paper.
const FROM_PATIENT = ['patient_scan', 'lens_scan'];
const PHOTO_RE = /^data:image\/(?:png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/;
// A photo arrives as a data URL made in the browser. Anything else is refused, with words for
// the person holding the phone.
function photoProblem(image) {
  if (!image) return null;
  if (image.length > MAX_PHOTO_CHARS) return 'The photo is too large. Take it again from a little further away.';
  return PHOTO_RE.test(image) ? null : 'That is not a photo this app can read. Use a JPEG or PNG image.';
}
// The pages sent with a request: images (up to four) or the older single image.
function pagesOf(body = {}) {
  const list = Array.isArray(body.images) && body.images.length ? body.images : body.image ? [body.image] : [];
  return list.map(String);
}
function pagesProblem(pages) {
  if (pages.length > MAX_PAGES) return `Add up to ${MAX_PAGES} pages for one sheet.`;
  return pages.map(photoProblem).find(Boolean) || null;
}
// The key a request's photo is kept under. Made once per request, so a change that runs twice
// writes the same photo to the same place.
const keyFor = (req, n = 0) => { const keys = (req.photoKeys = req.photoKeys || []); if (!keys[n]) keys[n] = randomUUID(); return keys[n]; };

const scanOf = (d, id) => (d.scans || []).find((x) => x.id === id);
const keysOf = (scan) => (scan.photoKeys && scan.photoKeys.length ? scan.photoKeys : scan.photoKey ? [scan.photoKey] : []);
// Old scans whose photos are gone are dropped once there are many, so the record stays small.
function addScan(d, scan) {
  const list = (d.scans = d.scans || []);
  list.push(scan);
  while (list.length > 200 && list.some((x) => !keysOf(x).length)) list.splice(list.findIndex((x) => !keysOf(x).length), 1);
}
function dropPhotos(d, req, scan) {
  if (!scan || !keysOf(scan).length) return;
  req.dropPhotos.push(...keysOf(scan));
  scan.photoKey = null;
  scan.photoKeys = [];
  scan.imageDeletedAt = d.clock;
}
// The photo of a sheet is deleted when its last draft has been checked or removed.
function retireScan(d, req, rx) {
  if (rx.scanImage && rx.status !== 'draft_unverified') rx.scanImage = null;
  const scan = rx.scanId && scanOf(d, rx.scanId);
  if (!scan || d.prescriptions.some((r) => r.scanId === scan.id && r.status === 'draft_unverified')) return;
  dropPhotos(d, req, scan);
}
// Keeps the photos of one job and returns the scan record. first is the index of the request's
// first free photo key, for a request that keeps more than one job's photos.
async function keepPhotos(d, req, patient, images, more = {}, first = 0) {
  const keys = images.map((_, n) => keyFor(req, first + n));
  await Promise.all(images.map((image, n) => store.setPhoto(keys[n], image)));
  const scan = { id: M.nextId(d, 'scan'), patientId: patient.id, at: d.clock, by: patient.name, photoKey: keys[0] || null, photoKeys: keys, mode: 'photo', provider: 'none', items: [], asNeeded: [], steps: [], ...more };
  addScan(d, scan);
  return scan;
}
// Medicines a checked sheet lists that get no calls: only when needed, or used with no time of day.
// A sheet counts once a nurse has checked it: every draft from it, or the sheet itself when it
// has no draft (scan.checked).
const settled = (d, scan) => !!scan.checked || (!d.prescriptions.some((r) => r.scanId === scan.id && r.status === 'draft_unverified') && d.prescriptions.some((r) => r.scanId === scan.id && r.verified && r.status !== 'cancelled'));
// Still on the nurse's board: a draft from it is unchecked, or the flag raised for it is open.
const waiting = (d, scan) => d.prescriptions.some((r) => r.scanId === scan.id && r.status === 'draft_unverified') || (!!scan.flagId && d.flags.some((f) => f.id === scan.flagId && f.status === 'open'));
function noCallLines(d, p) {
  return (d.scans || []).filter((x) => x.patientId === p.id && settled(d, x))
    .flatMap((x) => (x.items || []).filter((i) => i.drug_name && ['as_needed', 'as_directed'].includes(i.schedule)).map((i) => ({ name: i.drug_name, dose: i.strength ? `${i.strength} ${i.unit || ''}`.trim() : '', form: i.form || null,
      when: i.schedule === 'as_needed' ? 'Only when needed' : 'As the doctor told you', instructions: i.instructions || null, hospital: (x.header || {}).hospital || null, doctor: (x.header || {}).doctor || null })));
}
async function imagesOf(scan) { return (await Promise.all(keysOf(scan).map((k) => store.getPhoto(k)))).filter(Boolean); }
// A scan for the screens. images: the photos (fetched by the caller), or false to leave them out.
function scanView(d, scan, images = false) {
  const out = { id: scan.id, patientId: scan.patientId, at: scan.at, by: scan.by, source: scan.source, mode: scan.mode, provider: scan.provider,
    asNeeded: scan.asNeeded || [], asDirected: scan.asDirected || [], items: scan.items || [], steps: scan.steps || [],
    header: scan.header || null, warnings: scan.warnings || [], sheet: scan.sheet || null, sheetNotes: scan.sheetNotes || null,
    pages: keysOf(scan).length, hasImage: keysOf(scan).length > 0, imageDeletedAt: scan.imageDeletedAt || null, patientName: (M.patient(d, scan.patientId) || {}).name,
    checked: scan.checked || null, confirmed: scan.confirmed || null, settled: settled(d, scan), flagId: scan.flagId || null, sampleSheet: scan.sampleSheet || null };
  return images === false ? out : { ...out, image: images[0] || null, images };
}

module.exports = { MAX_PAGES, FROM_PATIENT, photoProblem, pagesOf, pagesProblem, keyFor, scanOf, keysOf, addScan, dropPhotos, retireScan, keepPhotos, waiting, noCallLines, imagesOf, scanView };
