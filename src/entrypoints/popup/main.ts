import { browser } from 'wxt/browser';
import '../../ui/tokens.css';
import '../../ui/base.css';
import './popup.css';
import { searchSettings } from '../../core/search';
import { watchState } from '../../core/settings/store';
import type { ExtensionState } from '../../core/settings/types';
import { writeClipboardText } from '../../features/copy-clean-link/clipboard';
import {
  QUICK_ACTION_TEXT,
  quickActionState,
  type QuickActionState,
} from '../../features/copy-clean-link/quick-action';
import { createKillSwitch, createSettingRow, type RowHandle } from '../../ui/components';
import { h } from '../../ui/dom';
import { createIcon } from '../../ui/icons';

const INSTAGRAM_ORIGIN = 'https://www.instagram.com/*';
const MAX_RESULTS = 6;

let state: ExtensionState | null = null;
let tabUrl: string | undefined;
let hasHostAccess = false;
let quickAction: QuickActionState = { kind: 'no-media' };
let resultRows: RowHandle[] = [];

const errorLine = h('p', { class: 'ih-error', attrs: { role: 'alert', hidden: '' } });
const showError = (message: string) => {
  errorLine.textContent = message;
  errorLine.hidden = false;
};

const killSwitch = createKillSwitch({ onError: showError });

const qaNote = h('p', { class: 'ih-qa-note', attrs: { id: 'qa-note', 'aria-live': 'polite' } });
const copyButton = h(
  'button',
  { class: 'ih-btn ih-btn-primary ih-qa-btn', attrs: { type: 'button', 'aria-describedby': 'qa-note' } },
  createIcon(document, 'link', 18),
  h('span', { text: 'Copy clean link' }),
);
const grantButton = h('button', {
  class: 'ih-btn',
  text: 'Allow on instagram.com',
  attrs: { type: 'button', hidden: '' },
});

const searchInput = h('input', {
  attrs: {
    id: 'popup-search',
    type: 'search',
    placeholder: 'Search settings',
    autocomplete: 'off',
    spellcheck: 'false',
    'aria-describedby': 'popup-search-status',
  },
});
const searchStatus = h('p', {
  class: 'ih-search-status ih-muted',
  attrs: { id: 'popup-search-status', role: 'status' },
});
const results = h('div', { class: 'ih-results' });

const openDashboard = h(
  'button',
  { class: 'ih-btn ih-footer-btn', attrs: { type: 'button' } },
  h('span', { text: 'Open dashboard' }),
  createIcon(document, 'external', 18),
);

function renderQuickAction(): void {
  if (!state) return;
  quickAction = quickActionState({ tabUrl, hasHostAccess, state });
  const ready = quickAction.kind === 'ready';
  copyButton.disabled = !ready;
  grantButton.hidden = quickAction.kind !== 'no-access';
  qaNote.classList.toggle('ih-qa-url', ready);
  qaNote.textContent = quickAction.kind === 'ready' ? quickAction.url : QUICK_ACTION_TEXT[quickAction.kind];
}

function renderSearch(): void {
  const query = searchInput.value;
  if (!query.trim()) {
    resultRows = [];
    results.replaceChildren();
    searchStatus.textContent = 'Try “tracking”, “reels” or “link”.';
    return;
  }
  const hits = searchSettings(query).slice(0, MAX_RESULTS);
  resultRows = hits.map((hit) => createSettingRow(hit.item.setting, hit.item.feature, { showFeature: true, onError: showError }));
  if (state) for (const row of resultRows) row.update(state);
  results.replaceChildren(...resultRows.map((row) => row.element));
  searchStatus.textContent =
    hits.length === 0
      ? `No settings match “${query.trim()}”.`
      : `${hits.length} setting${hits.length === 1 ? '' : 's'} found.`;
}

async function readActiveTab(): Promise<void> {
  try {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    tabUrl = tab?.url;
  } catch {
    tabUrl = undefined;
  }
  try {
    hasHostAccess = await browser.permissions.contains({ origins: [INSTAGRAM_ORIGIN] });
  } catch {
    hasHostAccess = false;
  }
}

copyButton.addEventListener('click', () => {
  if (quickAction.kind !== 'ready') return;
  const url = quickAction.url;
  void writeClipboardText(url, document).then((copied) => {
    qaNote.classList.toggle('ih-qa-url', false);
    qaNote.textContent = copied ? `Copied ${url}` : "Couldn't copy the link. Try again.";
  });
});

grantButton.addEventListener('click', () => {
  void browser.permissions
    .request({ origins: [INSTAGRAM_ORIGIN] })
    .then(async () => {
      await readActiveTab();
      renderQuickAction();
    })
    .catch(() => showError("Couldn't request access to instagram.com."));
});

searchInput.addEventListener('input', renderSearch);
searchInput.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && searchInput.value) {
    event.preventDefault();
    searchInput.value = '';
    renderSearch();
  }
});

openDashboard.addEventListener('click', () => {
  void browser.runtime.openOptionsPage().then(() => window.close());
});

const app = document.getElementById('app');
if (app) {
  app.append(
    h(
      'header',
      { class: 'ih-popup-header' },
      h(
        'div',
        { class: 'ih-brand' },
        h('img', { attrs: { src: '/icon/32.png', alt: '', width: '20', height: '20' } }),
        h('h1', { text: 'InstaHost' }),
      ),
      killSwitch.element,
    ),
    h(
      'section',
      { class: 'ih-popup-section', attrs: { 'aria-labelledby': 'qa-title' } },
      h('h2', { class: 'ih-eyebrow', text: 'Quick actions', attrs: { id: 'qa-title' } }),
      copyButton,
      qaNote,
      grantButton,
    ),
    h(
      'section',
      { class: 'ih-popup-section', attrs: { 'aria-labelledby': 'search-title' } },
      h('h2', { class: 'ih-eyebrow', text: 'Find a setting', attrs: { id: 'search-title' } }),
      h(
        'label',
        { class: 'ih-search', attrs: { for: 'popup-search' } },
        createIcon(document, 'search', 18),
        h('span', { class: 'ih-sr-only', text: 'Search settings' }),
        searchInput,
      ),
      searchStatus,
      results,
    ),
    errorLine,
    h('footer', { class: 'ih-popup-footer' }, openDashboard),
  );
}

renderSearch();
void readActiveTab().then(() => {
  watchState(
    (next) => {
      state = next;
      killSwitch.update(next);
      for (const row of resultRows) row.update(next);
      renderQuickAction();
    },
    { immediate: true },
  );
});
