/**
 * After InstaHost was reloaded or updated, this tab's controls are gone until it is reloaded:
 * say so once, briefly, with a button that reloads it. Text only; nothing is read from the page.
 */
export function showReloadNote(doc: Document): void {
  if (doc.visibilityState === 'hidden' || doc.querySelector('[data-instahost-reload-note]')) return;
  const host = doc.createElement('div');
  host.setAttribute('data-instahost-reload-note', '');
  const root = host.attachShadow({ mode: 'closed' });
  root.innerHTML = `<style>
    .note { position: fixed; z-index: 2147483646; right: 20px; bottom: 20px; display: flex; align-items: center; gap: 12px;
      max-width: 360px; padding: 12px 14px; border-radius: 12px; background: #262626; color: #f5f5f5;
      font: 14px/1.4 -apple-system, system-ui, 'Segoe UI', Roboto, sans-serif; box-shadow: 0 8px 24px rgb(0 0 0 / 45%); }
    button { min-height: 32px; padding: 0 12px; border: 0; border-radius: 8px; background: #0095f6; color: #fff; font: 600 14px/1 inherit; cursor: pointer; }
    button:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
    .close { background: transparent; color: #a8a8a8; padding: 0 6px; }
  </style><div class="note" role="status"><span>InstaHost was reloaded or turned off. Reload this tab to use it here.</span><button type="button" class="reload">Reload</button><button type="button" class="close" aria-label="Dismiss">✕</button></div>`;
  root.querySelector('.reload')?.addEventListener('click', () => doc.defaultView?.location.reload());
  root.querySelector('.close')?.addEventListener('click', () => host.remove());
  doc.documentElement.append(host);
  doc.defaultView?.setTimeout(() => host.remove(), 15_000);
}
