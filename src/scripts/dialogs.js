const FOCUSABLE = [
  'a[href]',
  'button:not(:disabled)',
  'input:not(:disabled):not([type="hidden"])',
  'select:not(:disabled)',
  'textarea:not(:disabled)',
  'summary',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function getFocusable(dialog) {
  return [...dialog.querySelectorAll(FOCUSABLE)].filter(el => {
    if (el.disabled || el.hidden) return false;
    if (typeof el.closest === 'function') {
      if (el.closest('[hidden]')) return false;
      const details = el.closest('details:not([open])');
      if (details && el.tagName !== 'SUMMARY') return false;
    }
    return true;
  });
}

export function wireDialogs(doc = document, win = globalThis) {
  const openers = new WeakMap();

  function openDialog(dialog, opener) {
    if (!dialog || dialog.open) return;
    openers.set(dialog, opener || doc.activeElement || null);
    dialog.showModal();
  }

  for (const button of doc.querySelectorAll('[data-open]')) {
    button.addEventListener('click', () => {
      const dialog = doc.querySelector('#' + button.dataset.open);
      openDialog(dialog, button);
    });
  }

  for (const dialog of doc.querySelectorAll('dialog')) {
    dialog.querySelector('[data-cancel]')?.addEventListener('click', () => dialog.close());

    dialog.addEventListener('keydown', event => {
      if (!dialog.open) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        dialog.close();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = getFocusable(dialog);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = doc.activeElement;
      if (event.shiftKey) {
        if (active === first || active === dialog || !items.includes(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !items.includes(active)) {
        event.preventDefault();
        first.focus();
      }
    });

    dialog.addEventListener('close', () => {
      const output = dialog.querySelector('output');
      if (output) output.textContent = '';
      dialog.querySelector('form')?.reset();
      if (win?.location && win?.history && win.location.hash === '#' + dialog.id) {
        win.history.replaceState(null, '', win.location.pathname + win.location.search);
      }
      const opener = openers.get(dialog);
      openers.delete(dialog);
      if (opener && opener.isConnected !== false && typeof opener.focus === 'function') {
        opener.focus();
      }
    });
  }

  return { openDialog };
}
