/**
 * Dashboard: the browser keyboard shortcuts, as the browser actually set them.
 * Suggested keys are only suggestions: a browser leaves one unset when another
 * extension or the browser already uses it (seen live in Chrome, 2026-12-10,
 * for Alt+Shift+P), so this card says which ones work and where to set them.
 */
import { browser } from 'wxt/browser';
import { COMMAND_MANIFEST } from '../../core/commands';
import { h } from '../../ui/dom';
import { createIcon } from '../../ui/icons';

export interface ShortcutInfo {
  name: string;
  description: string;
  shortcut: string;
  /** InstaHost suggests keys for it; unset then means the browser refused them. */
  suggested: boolean;
}

/** The commands this extension declares, with the key the browser assigned ('' when none). */
export function describeShortcuts(commands: readonly { name?: string; description?: string; shortcut?: string }[]): ShortcutInfo[] {
  return Object.entries(COMMAND_MANIFEST).map(([name, entry]) => {
    const found = commands.find((c) => c.name === name);
    return { name, description: found?.description || entry.description, shortcut: found?.shortcut ?? '', suggested: 'suggested_key' in entry };
  });
}

type CommandsApi = {
  getAll?: () => Promise<{ name?: string; description?: string; shortcut?: string }[]>;
  openShortcutSettings?: () => Promise<void>;
};

export function createShortcutsCard(): HTMLElement {
  const list = h('ul', { class: 'ih-shortcuts' });
  const note = h('p', { class: 'ih-muted' });
  const commands = (browser as unknown as { commands?: CommandsApi }).commands;
  const firefox = browser.runtime.getURL('/').startsWith('moz-extension:');
  const open = h('button', { class: 'ih-btn', text: 'Change shortcuts', attrs: { type: 'button' } });
  open.addEventListener('click', () => {
    if (commands?.openShortcutSettings) void commands.openShortcutSettings().catch(() => undefined);
    else if (!firefox) void browser.tabs.create({ url: 'chrome://extensions/shortcuts' }).catch(() => undefined);
  });
  // Firefox before openShortcutSettings cannot open its add-on settings from an extension page.
  if (firefox && !commands?.openShortcutSettings) open.hidden = true;

  const render = (items: ShortcutInfo[]) => {
    list.replaceChildren(
      ...items.map((item) =>
        h('li', { class: 'ih-shortcut', attrs: { 'data-command': item.name } },
          h('span', { text: item.description }),
          item.shortcut
            ? h('kbd', { class: 'ih-shortcut-key', text: item.shortcut })
            : item.suggested
              ? h('span', { class: 'ih-shortcut-unset', text: 'Not set' })
              : h('span', { class: 'ih-shortcut-none', text: 'None' }),
        ),
      ),
    );
    const unset = items.filter((i) => !i.shortcut && i.suggested).length;
    const where = firefox ? 'Set keys in Add-ons and themes, under the gear menu, Manage extension shortcuts.' : 'Choose your own keys with Change shortcuts.';
    note.textContent = unset === 0
      ? `These work in any tab of this browser. ${where}`
      : `${unset === 1 ? 'One shortcut was' : `${unset} shortcuts were`} not set by the browser, usually because another extension already uses the keys. ${where}`;
  };
  render(describeShortcuts([]));
  try {
    void commands?.getAll?.().then((all) => render(describeShortcuts(all))).catch(() => undefined);
  } catch {
    // No shortcut API here: the declared shortcuts stay listed as not set.
  }

  return h('div', { class: 'ih-card ih-shortcuts-card', attrs: { id: 'shortcuts' } },
    h('h3', {}, createIcon(document, 'bolt', 20), h('span', { text: 'Keyboard shortcuts' })),
    list,
    note,
    h('div', { class: 'ih-actions' }, open),
  );
}
