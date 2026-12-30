// Features sheet: the songs / voice-FX / stickers / quests panel lives
// behind a "More fun" button as an overlay sheet, instead of permanently
// taking a slice of the stage height and shrinking the pet (the panel was
// 24dvh in flow, leaving a 194px arena on a 360x640 phone).
//
// This module only toggles the sheet. All panel content is built by
// features-ui.js; captions, karaoke-while-singing and the bedtime overlay
// stay visible while the sheet is closed (see the closed-state rules in
// styles.css) because they are live output, not menu items.

// Closing the sheet must also close whatever panel is open inside it
// (My day / board / playtime / photo booth): those panels keep the mic
// shut while open, so merely hiding the sheet left the pet deaf with a
// sub-UI still running behind it. The sheet announces every open/close
// transition; features-ui.js closes its panels on close and app.js
// reopens the mic.
export const FEATURES_SHEET_EVENT = 'talking-pets:features-sheet';

export function setSheetOpen(bar, toggle, open) {
  if (!bar || !toggle) return false;
  const wasOpen = isSheetOpen(bar);
  bar.classList.toggle('is-open', open);
  toggle.setAttribute('aria-expanded', String(open));
  toggle.textContent = open ? '✖ Close' : '⭐ More fun';
  if (wasOpen !== open && typeof bar.dispatchEvent === 'function'
    && typeof CustomEvent !== 'undefined') {
    bar.dispatchEvent(new CustomEvent(FEATURES_SHEET_EVENT, {
      bubbles: true, detail: { open },
    }));
  }
  return open;
}

export function isSheetOpen(bar) {
  return Boolean(bar?.classList.contains('is-open'));
}

export function initFeaturesSheet(doc = globalThis.document) {
  if (!doc) return null;
  const bar = doc.getElementById('features-bar');
  const toggle = doc.getElementById('features-toggle');
  if (!bar || !toggle) return null;

  // A close button inside the sheet: the toggle sits under the sheet
  // while it is open, so the sheet must be dismissible from within.
  // It lives in a full-width sticky header band (styles.css): a lone
  // sticky pill floated over whatever scrolled beneath it, half-
  // covering chips like "My day" (QA P3). The opaque band lets sheet
  // content slide cleanly underneath instead.
  const head = doc.createElement('div');
  head.className = 'features-sheet-head';
  const close = doc.createElement('button');
  close.type = 'button';
  close.className = 'features-sheet-close';
  close.textContent = '✖ Close';
  close.setAttribute('aria-label', 'Close the More fun panel');
  head.append(close);
  bar.prepend(head);

  const set = (open) => setSheetOpen(bar, toggle, open);
  toggle.addEventListener('click', () => set(!isSheetOpen(bar)));
  close.addEventListener('click', () => set(false));
  doc.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && isSheetOpen(bar)) set(false);
  });

  // Starting a game or going to sleep hides the panel (styles.css); make
  // sure it does not pop back open over the pet afterwards.
  const stage = doc.getElementById('stage');
  if (stage && typeof MutationObserver !== 'undefined') {
    new MutationObserver(() => {
      const state = stage.dataset?.state;
      if (state === 'playing' || state === 'sleeping') set(false);
    }).observe(stage, { attributes: true, attributeFilter: ['data-state'] });
  }
  return { bar, toggle, head, close, set };
}

if (typeof document !== 'undefined') initFeaturesSheet();
