export const tipKey = 'bndry.tip.dismissed';

// The how-to tip stays hidden once dismissed. Storage may be unavailable, so the tip is never required to persist.
export function wireTip(tip, button, storage) {
  let dismissed = null;
  try { dismissed = storage.getItem(tipKey); } catch { /* Treat unreadable storage as not dismissed. */ }
  if (dismissed === '1') tip.hidden = true;
  button.addEventListener('click', () => {
    tip.hidden = true;
    try { storage.setItem(tipKey, '1'); } catch { /* The tip simply returns on the next visit. */ }
  });
}
