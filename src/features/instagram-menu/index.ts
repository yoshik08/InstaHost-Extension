/**
 * InstaHost in Instagram's menu (FEATURES.md: nav.instagram-menu). When
 * Instagram's More menu opens, an "InstaHost settings" entry is added right
 * after its Settings link, with the menu's own text color and font and
 * InstaHost's ghost icon. Choosing it asks the background to open
 * the dashboard; the content script cannot open extension pages itself.
 */
import { browser } from 'wxt/browser';
import type { FeatureContext, FeatureModule } from '../../core/feature';
import { OPEN_DASHBOARD } from '../../core/messages';
import { MORE_MENU } from '../../instagram/selectors';
import { createIcon } from '../../ui/icons';
import { INSTAGRAM_MENU } from '../catalog';

export const ENTRY_NAME = 'instagram-menu-entry';
const ENTRY_SELECTOR = `[data-instahost-control="${ENTRY_NAME}"]`;

/** The Settings link's menu item: the link widened to the child of the menu list that holds it. */
export function settingsItem(link: Element): { item: Element; menu: Element } | null {
  let item: Element = link;
  let node = link.parentElement;
  for (let depth = 0; node && depth < MORE_MENU.maxDepth; depth++, node = node.parentElement) {
    // Page content is never the menu (the profile's "Edit profile" link also goes to /accounts/edit/).
    if (node.matches(MORE_MENU.notMenu) || node.querySelector(MORE_MENU.notMenu)) return null;
    if (node.querySelector(MORE_MENU.companion)) return { item, menu: node };
    item = node;
  }
  return null;
}

const STYLES = `
${ENTRY_SELECTOR} { cursor: pointer; }
${ENTRY_SELECTOR}:focus-visible { outline: 2px solid #4cb5f9; outline-offset: -2px; }
${ENTRY_SELECTOR} .ih-entry {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 16px;
  color: inherit;
  font: inherit;
  text-decoration: none;
}
${ENTRY_SELECTOR} svg { flex: none; width: 18px; height: 18px; }
`;

function startInstagramMenu(ctx: FeatureContext): void {
  const { doc, scope, dom } = ctx;

  const ensure = () => {
    for (const link of Array.from(doc.querySelectorAll(MORE_MENU.settingsLink))) {
      if (link.closest('[data-instahost]')) continue;
      const found = settingsItem(link);
      if (!found || found.menu.querySelector(ENTRY_SELECTOR)) continue;
      const entry = doc.createElement('div');
      entry.setAttribute('data-instahost', '');
      entry.setAttribute('data-instahost-control', ENTRY_NAME);
      const button = doc.createElement('a');
      button.className = 'ih-entry';
      button.href = '#';
      button.setAttribute('role', link.getAttribute('role') ?? 'link');
      button.append(createIcon(doc, 'ghost', 18), doc.createTextNode('InstaHost settings'));
      entry.append(button);
      found.item.after(entry);
    }
  };

  scope.listen(
    doc,
    'click',
    (event) => {
      if (!(event.target as Element | null)?.closest?.(ENTRY_SELECTOR)) return;
      event.preventDefault();
      event.stopPropagation();
      void browser.runtime.sendMessage({ type: OPEN_DASHBOARD }).catch(() => ctx.warn('instagram menu: dashboard not opened'));
    },
    { capture: true },
  );
  scope.add(() => {
    for (const entry of Array.from(doc.querySelectorAll(ENTRY_SELECTOR))) entry.remove();
  });
  scope.add(dom.subscribe(ensure));
  ensure();
}

export const instagramMenuModule: FeatureModule = {
  id: INSTAGRAM_MENU.id,
  styles: STYLES,
  start: startInstagramMenu,
};
