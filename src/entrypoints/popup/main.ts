import { browser } from 'wxt/browser';
import '../../ui/tokens.css';
import '../../ui/base.css';
import './popup.css';
import type { Directory } from '../../core/accounts/directory';
import { accountView, handle } from '../../core/accounts/view';
import { isTabStatus, STATUS_REQUEST, type StatusRequest, type TabGhostStatus } from '../../core/messages';
import { isSettingActive } from '../../core/settings/resolve';
import { FEATURES_BY_ID, GHOST_MODE, SETTINGS_BY_ID } from '../../features/catalog';
import { searchSettings } from '../../core/search';
import { linkAccount, watchState } from '../../core/settings/store';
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
import { applyPageTheme } from '../../ui/theme';

const INSTAGRAM_ORIGIN = 'https://www.instagram.com/*';
const MAX_RESULTS = 6;

let state: ExtensionState | null = null;
let directory: Directory | null = null;
let tabUrl: string | undefined;
let tabId: number | undefined;
/** Account shown by the active Instagram tab, if it answered. */
let tabAccount: string | null = null;
/** Ghost mode status of the active Instagram tab, if it answered. */
let tabGhost: TabGhostStatus | null = null;
let hasHostAccess = false;
let quickAction: QuickActionState = { kind: 'no-media' };
let resultRows: RowHandle[] = [];

const errorLine = h('p', { class: 'ih-error', attrs: { role: 'alert', hidden: '' } });
const showError = (message: string) => {
  errorLine.textContent = message;
  errorLine.hidden = false;
};

const killSwitch = createKillSwitch({ onError: showError });

/* Account and settings profile */
const accountName = h('span', { class: 'ih-account-name' });
const accountSource = h('span', { class: 'ih-account-source' });
const accountHint = h('p', { class: 'ih-account-hint', attrs: { hidden: '' } });
const profileSelect = h('select', { class: 'ih-select', attrs: { id: 'profile-select' } });
const profileField = h(
  'div',
  { class: 'ih-field' },
  h('label', { text: 'Settings profile', attrs: { for: 'profile-select' } }),
  profileSelect,
);
const accountStatus = h('p', { class: 'ih-account-status', attrs: { role: 'status' } });
const manageProfiles = h('button', {
  class: 'ih-link-btn',
  text: 'Manage profiles and accounts',
  attrs: { type: 'button' },
});

function renderAccount(): void {
  if (!state || !directory) return;
  const view = accountView(directory, state, tabAccount);
  if (view.account) {
    accountName.textContent = handle(view.account.username);
    accountSource.textContent = view.account.source === 'tab' ? 'On this tab' : 'Seen most recently';
    accountHint.hidden = true;
  } else {
    accountName.textContent = 'No account seen yet';
    accountSource.textContent = '';
    accountHint.textContent = `Open instagram.com while signed in. Until then, changes here apply to the “${view.profileName}” profile.`;
    accountHint.hidden = false;
  }
  profileField.hidden = view.account === null;
  const options = directory.profiles.map((profile) =>
    h('option', { text: profile.name, attrs: { value: profile.id } }),
  );
  const focused = document.activeElement === profileSelect;
  const unchanged =
    profileSelect.options.length === options.length &&
    options.every((o, i) => profileSelect.options[i]?.value === o.value && profileSelect.options[i]?.text === o.text);
  // Rebuilding the options of a focused select closes it, so only rebuild when the list changed.
  if (!unchanged || !focused) profileSelect.replaceChildren(...options);
  profileSelect.value = view.profileId;
}

profileSelect.addEventListener('change', () => {
  if (!state || !directory) return;
  const view = accountView(directory, state, tabAccount);
  if (!view.account) return;
  const username = view.account.username;
  const profileId = profileSelect.value;
  const name = directory.profiles.find((p) => p.id === profileId)?.name ?? '';
  linkAccount(username, profileId)
    .then(() => {
      accountStatus.textContent = `${handle(username)} now uses the “${name}” profile.`;
    })
    .catch(() => showError("Couldn't change the profile."));
});

manageProfiles.addEventListener('click', () => {
  void browser.tabs
    .create({ url: browser.runtime.getURL('/options.html#profiles') })
    .then(() => window.close())
    .catch(() => showError("Couldn't open the dashboard."));
});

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
    tabId = tab?.id;
  } catch {
    tabUrl = undefined;
    tabId = undefined;
  }
  try {
    hasHostAccess = await browser.permissions.contains({ origins: [INSTAGRAM_ORIGIN] });
  } catch {
    hasHostAccess = false;
  }
  await askTabStatus();
}

/** Ask the content script of an Instagram tab which account it shows and what ghost mode held back. */
async function askTabStatus(): Promise<void> {
  tabAccount = null;
  tabGhost = null;
  if (tabId === undefined || !hasHostAccess || !tabUrl?.startsWith('https://www.instagram.com/')) return;
  try {
    const request: StatusRequest = { type: STATUS_REQUEST };
    const response: unknown = await browser.tabs.sendMessage(tabId, request);
    if (!isTabStatus(response)) return;
    tabAccount = response.account;
    tabGhost = response.ghost ?? null;
  } catch {
    // No content script yet, for example on a tab opened before InstaHost was installed.
  }
}

/* Ghost mode quick switch */
const ghostRow = createSettingRow(SETTINGS_BY_ID.get(GHOST_MODE.enabled)!, FEATURES_BY_ID.get(GHOST_MODE.id)!, {
  onError: showError,
});
const ghostNote = h('p', { class: 'ih-qa-note', attrs: { 'aria-live': 'polite' } });

const SIGNAL_TEXT = {
  storySeen: ['story view', 'story views'],
  dmRead: ['read receipt', 'read receipts'],
  typing: ['typing signal', 'typing signals'],
} as const;

function renderGhost(): void {
  if (!state) return;
  ghostRow.update(state);
  const on = isSettingActive(GHOST_MODE.enabled, state.values, SETTINGS_BY_ID);
  const onInstagram = Boolean(tabUrl?.startsWith('https://www.instagram.com/'));
  if (state.killSwitch || !on) {
    ghostNote.textContent = '';
  } else if (onInstagram && tabGhost && !tabGhost.shim) {
    ghostNote.textContent = 'Reload this Instagram tab to use ghost mode here.';
  } else if (tabGhost?.config) {
    const config = tabGhost.config;
    const parts = (Object.keys(SIGNAL_TEXT) as Array<keyof typeof SIGNAL_TEXT>)
      .filter((key) => config[key])
      .map((key) => `${tabGhost!.held[key]} ${SIGNAL_TEXT[key][tabGhost!.held[key] === 1 ? 0 : 1]}`);
    ghostNote.textContent =
      parts.length > 0 ? `Held back on this tab: ${parts.join(', ')}.` : 'Every signal is allowed in its options.';
  } else {
    ghostNote.textContent = 'Applies to your Instagram tabs. Not yet verified on Instagram; see the dashboard.';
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
      watch?.refresh();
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
      { class: 'ih-popup-section ih-account', attrs: { 'aria-labelledby': 'account-title' } },
      h('h2', { class: 'ih-eyebrow', text: 'Instagram account', attrs: { id: 'account-title' } }),
      h('p', { class: 'ih-account-line' }, accountName, accountSource),
      accountHint,
      profileField,
      accountStatus,
      manageProfiles,
    ),
    h(
      'section',
      { class: 'ih-popup-section', attrs: { 'aria-labelledby': 'qa-title' } },
      h('h2', { class: 'ih-eyebrow', text: 'Quick actions', attrs: { id: 'qa-title' } }),
      copyButton,
      qaNote,
      grantButton,
      h('div', { class: 'ih-qa-ghost' }, ghostRow.element, ghostNote),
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

let watch: ReturnType<typeof watchState> | null = null;
let statusTimer: number | undefined;

renderSearch();
void readActiveTab().then(() => {
  watch = watchState(
    (snapshot) => {
      state = snapshot.state;
      directory = snapshot.directory;
      applyPageTheme(document, state);
      killSwitch.update(state);
      for (const row of resultRows) row.update(state);
      renderAccount();
      renderQuickAction();
      renderGhost();
      // The tab applies the change on its own; ask it again shortly for what it now does.
      window.clearTimeout(statusTimer);
      statusTimer = window.setTimeout(() => {
        void askTabStatus().then(renderGhost);
      }, 300);
    },
    {
      immediate: true,
      // The tab's account, or (null) the most recently seen account's profile.
      target: () => ({ account: tabAccount }),
      onError: () => showError("Couldn't load your settings."),
    },
  );
});
