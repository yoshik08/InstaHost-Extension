/**
 * Write text to the clipboard from inside a user click. The async Clipboard
 * API is called synchronously within the click so user activation holds; a
 * temporary text area with execCommand('copy') is the fallback.
 * The copied text is never logged.
 */
export async function writeClipboardText(text: string, doc: Document): Promise<boolean> {
  const clipboard = doc.defaultView?.navigator.clipboard;
  if (clipboard && typeof clipboard.writeText === 'function') {
    try {
      await clipboard.writeText(text);
      return true;
    } catch {
      // Refused by permissions policy or the browser: fall through.
    }
  }
  return copyWithTextArea(text, doc);
}

function copyWithTextArea(text: string, doc: Document): boolean {
  const body = doc.body;
  if (!body || typeof doc.execCommand !== 'function') return false;
  const previous = doc.activeElement as HTMLElement | null;
  const area = doc.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.setAttribute('aria-hidden', 'true');
  area.setAttribute('data-instahost', 'clipboard');
  area.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none;';
  body.append(area);
  let copied = false;
  try {
    area.select();
    copied = doc.execCommand('copy');
  } catch {
    copied = false;
  } finally {
    area.remove();
    previous?.focus?.({ preventScroll: true });
  }
  return copied;
}
