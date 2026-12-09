/**
 * Dashboard: editors for the hidden words and hidden accounts lists of the
 * settings profile being edited. One entry per line; saved on "Save lists",
 * normalized (src/core/settings/lists.ts) and shown back as saved.
 */
import { LIST_LIMIT, TEMPLATE_LIMIT, loadList, parseListText, saveList, watchList, type ListName } from '../../core/settings/lists';
import type { ExtensionState } from '../../core/settings/types';
import type { RowHandle } from '../../ui/components';
import { h, uniqueId } from '../../ui/dom';

interface ListSpec {
  name: ListName;
  label: string;
  hint: string;
  placeholder: string;
  limit: number;
}

export const FILTER_LISTS: ListSpec[] = [
  { name: 'hiddenWords', label: 'Hidden words', hint: 'One word or phrase per line.', placeholder: 'spoiler\nfinal score', limit: LIST_LIMIT },
  { name: 'hiddenAccounts', label: 'Hidden accounts', hint: 'One username per line, with or without @.', placeholder: '@someone', limit: LIST_LIMIT },
];

export const EXEMPT_LISTS: ListSpec[] = [
  { name: 'reelExempt', label: 'Accounts that don’t count', hint: 'Reels from these accounts never use up your allowance. One username per line.', placeholder: '@cooking.school', limit: LIST_LIMIT },
];

export const GHOST_LISTS: ListSpec[] = [
  { name: 'ghostStoryAllow', label: 'Accounts that see my story views', hint: 'Opening these accounts’ stories adds you to their viewer list as usual. One username per line.', placeholder: '@best.friend', limit: LIST_LIMIT },
  { name: 'ghostChatAllow', label: 'Chats that get read receipts', hint: 'One-to-one chats with these accounts send read receipts as usual. One username per line.', placeholder: '@family', limit: LIST_LIMIT },
];

export const PINNED_LISTS: ListSpec[] = [
  { name: 'pinnedRecipients', label: 'Pinned people', hint: 'These accounts come first in Instagram’s Share list when they are in it. One username per line, in the order you want.', placeholder: '@best.friend', limit: 20 },
];

export const TEMPLATE_LISTS: ListSpec[] = [
  { name: 'dmTemplates', label: 'Templates', hint: 'One message per line.', placeholder: 'Thanks, talk soon!\nI will get back to you tomorrow.', limit: TEMPLATE_LIMIT },
];

export function createListEditor(onError: (message: string) => void, LISTS: ListSpec[] = FILTER_LISTS): RowHandle {
  let profileId: string | null = null;
  let stops: Array<() => void> = [];
  const status = h('p', { class: 'ih-muted ih-lists-status', attrs: { role: 'status' } });
  const areas = new Map<ListName, HTMLTextAreaElement>();
  const counts = new Map<ListName, HTMLElement>();

  const fields = LISTS.map((list) => {
    const id = uniqueId('list');
    const area = h('textarea', {
      class: 'ih-input ih-list-area',
      attrs: { id, rows: '4', spellcheck: 'false', placeholder: list.placeholder, 'aria-describedby': `${id}-hint` },
    });
    const count = h('span', { class: 'ih-muted' });
    areas.set(list.name, area);
    counts.set(list.name, count);
    return h(
      'div',
      { class: 'ih-list-field' },
      h('label', { text: list.label, attrs: { for: id } }),
      area,
      h('p', { class: 'ih-muted ih-list-hint', attrs: { id: `${id}-hint` } }, `${list.hint} Up to ${list.limit}. `, count),
    );
  });

  const show = (name: ListName, items: string[]) => {
    const area = areas.get(name)!;
    if (document.activeElement !== area) area.value = items.join('\n');
    counts.get(name)!.textContent = items.length === 1 ? '1 saved.' : `${items.length} saved.`;
  };

  const save = h('button', { class: 'ih-btn ih-btn-primary', text: LISTS.length > 1 ? 'Save lists' : 'Save', attrs: { type: 'button' } });
  save.addEventListener('click', async () => {
    if (!profileId) return;
    const target = profileId;
    try {
      for (const list of LISTS) {
        const saved = await saveList(target, list.name, parseListText(list.name, areas.get(list.name)!.value));
        areas.get(list.name)!.value = saved.join('\n');
        show(list.name, saved);
      }
      status.textContent = 'Saved. Open Instagram tabs update right away.';
    } catch {
      onError("Couldn't save the lists.");
    }
  });

  const element = h(
    'div',
    { class: 'ih-preview ih-lists' },
    h('p', { class: 'ih-preview-label', text: LISTS.length > 1 ? 'Your lists, for the settings profile you are editing' : 'For the settings profile you are editing' }),
    ...fields,
    h('div', { class: 'ih-actions' }, save),
    status,
  );

  return {
    element,
    update(state: ExtensionState) {
      if (state.profileId === profileId) return;
      profileId = state.profileId;
      for (const stop of stops) stop();
      const target = profileId;
      stops = LISTS.map((list) => watchList(target, list.name, (items) => profileId === target && show(list.name, items)));
      for (const list of LISTS) {
        areas.get(list.name)!.value = '';
        void loadList(target, list.name).then((items) => profileId === target && show(list.name, items));
      }
      status.textContent = '';
    },
  };
}
