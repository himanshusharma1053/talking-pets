// Features sheet: the songs / voice-FX / stickers / quests panel lives
// behind a "More fun" button as an overlay sheet, instead of permanently
// taking a slice of the stage height and shrinking the pet (the panel was
// 24dvh in flow, leaving a 194px arena on a 360x640 phone).
//
// This module only toggles the sheet. All panel content is built by
// features-ui.js; captions, karaoke-while-singing and the bedtime overlay
// stay visible while the sheet is closed (see the closed-state rules in
// styles.css) because they are live output, not menu items.

export function setSheetOpen(bar, toggle, open) {
  if (!bar || !toggle) return false;
  bar.classList.toggle('is-open', open);
  toggle.setAttribute('aria-expanded', String(open));
  toggle.textContent = open ? '✖ Close' : '⭐ More fun';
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
  const close = doc.createElement('button');
  close.type = 'button';
  close.className = 'features-sheet-close';
  close.textContent = '✖ Close';
  close.setAttribute('aria-label', 'Close the More fun panel');
  bar.prepend(close);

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
  return { bar, toggle, close, set };
}

if (typeof document !== 'undefined') initFeaturesSheet();
