// One realistic phone, shared by the Patient phone screen and the tour preview.
//   kind 'keypad': a candybar keypad phone. A small screen, green and red call keys, 12 hard keys.
//   kind 'touch':  a smartphone in a call. Edge to edge glass, the on-screen dial pad, round
//                  answer and decline buttons.
// Every key is there: 1 to 9, *, 0 and #. Keys 1, 2, 3 and 9 carry their Caretaker meaning
// under the digit; the rest show their letters, as on a real phone.
// controls: the live Patient phone. The smartphone then behaves like a real one: Answer and
// Decline only while ringing; in a call, a row of Mute, Keypad, Speaker and End; the dial pad
// only after tapping Keypad, with Hide to go back. The keypad phone keeps its hard keys, and its
// red key ends the call.
import { esc, icon } from './lib.js';

export const MEANING = { 1: 'keyTaken', 2: 'keyLater', 3: 'keyNurse', 9: 'keyStop' };
const DEFAULTS = { keyTaken: 'Taken', keyLater: 'Later', keyNurse: 'Nurse', keyStop: 'Stop calls', answer: 'Answer', decline: 'Decline' };
const CONTROLS = [
  ['mute', 'mic', 'Mute', true],
  ['keys', 'keypad', 'Keypad', true],
  ['speaker', 'speaker', 'Speaker', true],
  ['end', 'phone-down', 'End', false],
  ['hide', 'arrow-left', 'Hide', false],
];
const LETTERS = { 2: 'ABC', 3: 'DEF', 4: 'GHI', 5: 'JKL', 6: 'MNO', 7: 'PQRS', 8: 'TUV', 9: 'WXYZ', 0: '+' };
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'];

// live: real buttons; otherwise a picture of the keys (the tour). spot: the tour's highlight target.
export function handset({ kind = 'keypad', id = 'hs', live = false, screen = '', labels = {}, lit = false, spot = '', controls = false } = {}) {
  const L = { ...DEFAULTS, ...labels };
  const btn = (cls, attrs, inner) => (live
    ? `<button type="button" class="${cls}" ${attrs}>${inner}</button>`
    : `<span class="${cls}">${inner}</span>`);
  const keys = KEYS.map((k) => {
    const meaning = MEANING[k];
    const sub = meaning
      ? `<span class="ct-hs__hint" data-ui="${meaning}">${esc(L[meaning])}</span>`
      : `<span class="ct-hs__abc">${LETTERS[k] || '&nbsp;'}</span>`;
    const label = meaning ? `${k}, ${L[meaning]}` : `${k}`;
    return btn(`ct-hs__key${meaning ? ' ct-hs__key--care' : ''}`, `data-key="${k}" aria-label="${esc(label)}"`,
      `<span class="ct-hs__digit" aria-hidden="true">${k}</span>${sub}`);
  }).join('');
  const row = controls ? `
          <div class="ct-hs__controls" role="group" aria-label="Call controls">${CONTROLS.map(([k, ic, text, toggle]) => `
            <button type="button" class="ct-hs__ctl ct-hs__ctl--${k}" id="${id}-${k}"${toggle ? ' aria-pressed="false"' : ''}${k === 'keys' ? ` aria-controls="${id}-pad"` : ''}>
              <span class="ct-hs__ctl-round">${icon(ic)}</span><span>${text}</span></button>`).join('')}
          </div>` : '';
  return `
    <div class="ct-hs ct-hs--${kind}${lit ? ' is-lit' : ''}${controls ? ' ct-hs--callui' : ''}" data-kind="${kind}">
      <div class="ct-hs__body">
        <span class="ct-hs__ear" aria-hidden="true"></span>
        <div class="ct-hs__glass">
          <div class="ct-hs__screen">${screen}</div>
          <div class="ct-hs__call"${live ? '' : ' aria-hidden="true"'}>
            ${btn('ct-hs__answer', `id="${id}-answer"`, `<span class="ct-hs__round">${icon('phone')}</span><span data-ui="answer">${esc(L.answer)}</span>`)}
            ${btn('ct-hs__decline', `id="${id}-decline"`, `<span class="ct-hs__round">${icon('phone-down')}</span><span data-ui="decline">${esc(L.decline)}</span>`)}
          </div>
          <div class="ct-hs__pad"${controls ? ` id="${id}-pad"` : ''}${spot ? ` data-spot="${esc(spot)}"` : ''} ${live ? 'role="group" aria-label="Keypad"' : 'aria-hidden="true"'}>${keys}</div>${row}
        </div>
      </div>
    </div>`;
}
