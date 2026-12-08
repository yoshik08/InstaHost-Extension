/**
 * Chat backgrounds (FEATURES.md: dm.backgrounds). In a conversation
 * (/direct/t/<id>/), the conversation pane (`main`) gets the chosen
 * background: the chat's own choice, kept for the confirmed account under
 * accountDataKey(account, 'chatBackgrounds'), else the default setting.
 * A button before the message box opens a menu to choose one for this chat.
 * Attribute and stylesheet only; stopping removes both.
 */
import { storage } from 'wxt/utils/storage';
import type { FeatureContext, FeatureModule } from '../../core/feature';
import { accountDataKey } from '../../core/settings/store';
import { INJECTED_CONTROL_STYLES } from '../../ui/control-styles';
import { createIcon } from '../../ui/icons';
import { PageMenu } from '../../ui/page-menu';
import { CHAT_BACKGROUND_PRESETS, CHAT_BACKGROUNDS } from '../catalog';
import { findComposer } from '../dm-templates';

export const BG_ATTR = 'data-instahost-chat-bg';
export const BUTTON_NAME = 'chat-background';
const BUTTON_SELECTOR = `[data-instahost-control="${BUTTON_NAME}"]`;
const MAX_CHATS = 200;

export function threadFromPath(path: string): string | null {
  const match = /^\/direct\/t\/([A-Za-z0-9_-]{1,64})\/?/.exec(path);
  return match ? match[1]! : null;
}

const STYLES = `${INJECTED_CONTROL_STYLES}
${CHAT_BACKGROUND_PRESETS.filter((p) => p.css)
  .map((p) => `[${BG_ATTR}="${p.value}"] { background: ${p.css} !important; }`)
  .join('\n')}
.ih-control${BUTTON_SELECTOR} { flex: none; }
${BUTTON_SELECTOR} svg[data-icon='moon'] { display: block; }
`;

function startChatBackgrounds(ctx: FeatureContext): void {
  const { doc, scope, values, dom, nav, account } = ctx;
  const fallback = Number(values[CHAT_BACKGROUNDS.default] ?? 1);
  const key = account ? accountDataKey(account, 'chatBackgrounds') : null;
  let perChat: Record<string, number> = {};
  const menu = new PageMenu(doc, scope, 'chat-background-menu');

  const clear = () => {
    for (const element of Array.from(doc.querySelectorAll(`[${BG_ATTR}]`))) element.removeAttribute(BG_ATTR);
  };
  scope.add(() => {
    clear();
    for (const button of Array.from(doc.querySelectorAll(BUTTON_SELECTOR))) button.remove();
  });

  const apply = () => {
    const thread = threadFromPath(nav.url.pathname);
    const pane = thread ? doc.querySelector('main, [role="main"]') : null;
    for (const element of Array.from(doc.querySelectorAll(`[${BG_ATTR}]`))) if (element !== pane) element.removeAttribute(BG_ATTR);
    if (!thread || !pane) return;
    const value = perChat[thread] ?? fallback;
    if (value === 0) pane.removeAttribute(BG_ATTR);
    else if (pane.getAttribute(BG_ATTR) !== String(value)) pane.setAttribute(BG_ATTR, String(value));
    ensureButton();
  };

  const ensureButton = () => {
    const box = findComposer(doc);
    const holder = box?.parentElement;
    if (!box || !holder || holder.parentElement?.querySelector(`:scope > ${BUTTON_SELECTOR}`)) return;
    const button = doc.createElement('button');
    button.type = 'button';
    button.className = 'ih-control';
    button.setAttribute('data-instahost', '');
    button.setAttribute('data-instahost-control', BUTTON_NAME);
    button.setAttribute('aria-haspopup', 'menu');
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-label', 'Chat background');
    button.title = 'Chat background (InstaHost)';
    button.append(createIcon(doc, 'moon'));
    holder.before(button);
  };

  const choose = async (thread: string, value: number | null) => {
    if (value === null) delete perChat[thread];
    else perChat[thread] = value;
    apply();
    if (!key) return;
    const entries = Object.entries(perChat).slice(-MAX_CHATS);
    perChat = Object.fromEntries(entries);
    await storage.setItem(key, perChat).catch(() => ctx.warn('chat backgrounds: not saved'));
  };

  scope.listen(
    doc,
    'click',
    (event) => {
      const button = (event.target as Element | null)?.closest?.<HTMLElement>(BUTTON_SELECTOR);
      if (!button) return;
      event.preventDefault();
      event.stopPropagation();
      const thread = threadFromPath(nav.url.pathname);
      if (!thread) return;
      if (menu.opener === button) {
        menu.close(true);
        return;
      }
      const current = perChat[thread];
      menu.open(
        button,
        'Background for this chat',
        [
          { id: 'default', label: 'Same as every chat', detail: current === undefined ? 'current' : undefined },
          ...CHAT_BACKGROUND_PRESETS.map((p) => ({ id: String(p.value), label: p.label, detail: current === p.value ? 'current' : undefined })),
        ],
        (id) => {
          void choose(thread, id === 'default' ? null : Number(id));
          menu.close(true);
        },
      );
    },
    { capture: true },
  );

  scope.add(dom.subscribe(apply));
  scope.add(nav.subscribe(apply));
  apply();
  if (key) {
    void storage.getItem<Record<string, number>>(key).then((stored) => {
      if (scope.disposed || !stored || typeof stored !== 'object') return;
      perChat = Object.fromEntries(
        Object.entries(stored).filter(([thread, v]) => /^[A-Za-z0-9_-]{1,64}$/.test(thread) && CHAT_BACKGROUND_PRESETS.some((p) => p.value === v)),
      );
      apply();
    });
  }
}

export const chatBackgroundsModule: FeatureModule = {
  id: CHAT_BACKGROUNDS.id,
  styles: STYLES,
  start: startChatBackgrounds,
};
