import { browser } from 'wxt/browser';
import '../../ui/tokens.css';
import '../../ui/base.css';
import './dashboard.css';
import type { Directory } from '../../core/accounts/directory';
import { searchSettings } from '../../core/search';
import { setKillSwitch, watchState, type StateTarget } from '../../core/settings/store';
import type {
  ExtensionState,
  FeasibilityClass,
  FeatureMeta,
  VerificationLevel,
} from '../../core/settings/types';
import { CATEGORIES, COPY_CLEAN_LINK, FEATURES, OLED_THEME, SETTINGS_BY_ID } from '../../features/catalog';
import { isSettingActive } from '../../core/settings/resolve';
import { ELEVATED_LIFT } from '../../features/oled-theme/plan';
import { cleanInstagramLink } from '../../instagram/urls';
import { createKillSwitch, createSettingRow, createSwitch, saveSetting, type RowHandle } from '../../ui/components';
import { h, uniqueId } from '../../ui/dom';
import { createIcon } from '../../ui/icons';
import { applyPageTheme } from '../../ui/theme';
import { createProfileBar, createProfilesSection } from './profiles';

const FEASIBILITY_TEXT: Record<FeasibilityClass, { label: string; detail: string }> = {
  'direct support': { label: 'Fully supported', detail: 'Works on Instagram Web as described.' },
  'browser equivalent': {
    label: 'Browser equivalent',
    detail: 'Works differently from the mobile app but gives you the same result.',
  },
  'partial support': { label: 'Partly supported', detail: 'Only part of this is possible on Instagram Web.' },
  'unavailable on Instagram Web': {
    label: 'Unavailable on the web',
    detail: 'Instagram Web does not offer what this needs.',
  },
  'incompatible with security and privacy': {
    label: 'Not offered',
    detail: 'Left out to protect your account security and privacy.',
  },
};

const VERIFICATION_TEXT: Record<VerificationLevel, string> = {
  none: 'not yet tested',
  'fixture-tested': 'tested on sample pages, live check pending',
  'live-verified': 'verified on Instagram',
};

let state: ExtensionState | null = null;
let directory: Directory | null = null;
/** Profile being edited. Until the first load: the most recently seen account's profile. */
let editingProfileId: string | null = null;
const handles: RowHandle[] = [];
let searchHandles: RowHandle[] = [];

const errorLine = h('p', { class: 'ih-error', attrs: { role: 'alert', hidden: '' } });
const showError = (message: string) => {
  errorLine.textContent = message;
  errorLine.hidden = false;
};

function track(handle: RowHandle): HTMLElement {
  handles.push(handle);
  return handle.element;
}

function updateAll(): void {
  if (!state || !directory) return;
  applyPageTheme(document, state);
  for (const handle of handles) handle.update(state);
  for (const handle of searchHandles) handle.update(state);
  const view = { directory, editingProfileId: state.profileId };
  profileBar.update(view);
  profilesSection.update(view);
}

/** A miniature Instagram screen in the given colors. */
function oledScreen(): HTMLElement {
  return h(
    'div',
    { class: 'ih-oled-screen', attrs: { 'aria-hidden': 'true' } },
    h('div', { class: 'ih-oled-line is-short' }),
    h('div', { class: 'ih-oled-panel' }, h('div', { class: 'ih-oled-line' })),
    h('div', { class: 'ih-oled-menu' }, h('div', { class: 'ih-oled-line is-short' })),
    h('div', { class: 'ih-oled-line' }),
  );
}

function paintScreen(screen: HTMLElement, page: string, panel: string, menu: string): void {
  screen.style.background = page;
  (screen.querySelector('.ih-oled-panel') as HTMLElement).style.background = panel;
  (screen.querySelector('.ih-oled-menu') as HTMLElement).style.background = menu;
}

/* Live previews keyed by feature id. */
const PREVIEWS: Record<string, () => HTMLElement> = {
  [OLED_THEME.id]: () => {
    // Before: typical dark grey surfaces. After: what this feature sets, following "Full OLED".
    const before = oledScreen();
    paintScreen(before, '#121212', '#262626', '#262626');
    const after = oledScreen();
    const status = h('p', { class: 'ih-preview-output', attrs: { 'aria-live': 'polite' } });
    handles.push({
      element: after,
      update(next) {
        const full = isSettingActive(OLED_THEME.fullBlack, next.values, SETTINGS_BY_ID);
        const lift = `rgb(${ELEVATED_LIFT}, ${ELEVATED_LIFT}, ${ELEVATED_LIFT})`;
        paintScreen(after, '#000', '#000', full ? '#000' : lift);
        status.textContent = full
          ? 'Page, panels, menus and dialogs: pure black.'
          : 'Page and panels: pure black. Menus and dialogs: a shade lighter so their edges stay visible.';
      },
    });
    return h(
      'div',
      { class: 'ih-preview' },
      h('p', { class: 'ih-preview-label', text: 'Preview' }),
      h(
        'div',
        { class: 'ih-oled-preview' },
        h('figure', { class: 'ih-oled-sample' }, before, h('figcaption', { text: 'Dark grey (typical dark mode)' })),
        h('figure', { class: 'ih-oled-sample' }, after, h('figcaption', { text: 'OLED dark' })),
      ),
      status,
    );
  },
  [COPY_CLEAN_LINK.id]: () => {
    const inputId = uniqueId('preview-input');
    const output = h('output', { class: 'ih-preview-output', attrs: { for: inputId, 'aria-live': 'polite' } });
    const input = h('input', {
      attrs: {
        id: inputId,
        type: 'url',
        placeholder: 'https://www.instagram.com/reel/…/?igsh=…',
        autocomplete: 'off',
        spellcheck: 'false',
      },
    });
    const render = () => {
      const value = input.value.trim();
      if (!value) {
        output.textContent = 'Paste a post or reel link to see the clean version.';
        output.classList.remove('is-result', 'is-invalid');
        return;
      }
      const clean = cleanInstagramLink(value);
      output.textContent = clean ?? 'That is not an Instagram post or reel link.';
      output.classList.toggle('is-result', clean !== null);
      output.classList.toggle('is-invalid', clean === null);
    };
    input.addEventListener('input', render);
    render();
    return h(
      'div',
      { class: 'ih-preview' },
      h('label', { class: 'ih-preview-label', text: 'Try a link', attrs: { for: inputId } }),
      input,
      output,
    );
  },
};

function featureCard(feature: FeatureMeta): HTMLElement {
  const titleId = uniqueId('feature-title');
  const summaryId = uniqueId('feature-summary');
  const master = createSwitch({
    labelledBy: titleId,
    describedBy: summaryId,
    onToggle(next) {
      saveSetting(state?.profileId ?? null, feature.masterSetting, next, showError);
    },
  });
  handles.push({
    element: master.button,
    update(next) {
      master.set(next.values[feature.masterSetting] === true);
    },
  });

  const feasibility = FEASIBILITY_TEXT[feature.feasibility];
  const options = feature.settings.filter((s) => s.id !== feature.masterSetting);
  const preview = PREVIEWS[feature.id]?.();

  return h(
    'article',
    { class: 'ih-card', attrs: { id: `feature-${feature.id}`, 'aria-labelledby': titleId } },
    h(
      'div',
      { class: 'ih-card-head' },
      h(
        'div',
        { class: 'ih-card-title' },
        h('h3', { text: feature.name, attrs: { id: titleId } }),
        h('p', { class: 'ih-muted', text: feature.summary, attrs: { id: summaryId } }),
      ),
      master.button,
    ),
    h(
      'ul',
      { class: 'ih-card-meta', attrs: { 'aria-label': 'Compatibility' } },
      h('li', { class: 'ih-badge ih-badge-accent', text: feasibility.label, attrs: { title: feasibility.detail } }),
      h('li', { class: 'ih-badge', text: `Chrome: ${VERIFICATION_TEXT[feature.verification.chrome]}` }),
      h('li', { class: 'ih-badge', text: `Firefox: ${VERIFICATION_TEXT[feature.verification.firefox]}` }),
    ),
    feature.compatibilityNote
      ? h(
          'p',
          { class: 'ih-compat' },
          createIcon(document, 'info', 16),
          h('span', { text: feature.compatibilityNote }),
        )
      : null,
    options.length > 0
      ? h(
          'details',
          { class: 'ih-options', attrs: { open: '' } },
          h('summary', { text: `Options (${options.length})` }),
          h(
            'div',
            { class: 'ih-options-body' },
            ...options.map((setting) => track(createSettingRow(setting, feature, { onError: showError }))),
          ),
        )
      : null,
    preview ?? null,
  );
}

function categorySection(categoryId: string, name: string): HTMLElement | null {
  const features = FEATURES.filter((f) => f.category === categoryId);
  if (features.length === 0) return null;
  return h(
    'section',
    { class: 'ih-category', attrs: { id: `cat-${categoryId}`, 'aria-labelledby': `cat-${categoryId}-title` } },
    h('h2', { text: name, attrs: { id: `cat-${categoryId}-title`, tabindex: '-1' } }),
    ...features.map(featureCard),
  );
}

/* Search */
const searchInput = h('input', {
  attrs: {
    id: 'dashboard-search',
    type: 'search',
    placeholder: 'Search settings',
    autocomplete: 'off',
    spellcheck: 'false',
    'aria-keyshortcuts': '/',
    'aria-describedby': 'search-hint',
  },
});
const searchStatus = h('p', { class: 'ih-muted', attrs: { role: 'status' } });
const searchResults = h('div', { class: 'ih-search-results' });
const searchSection = h(
  'section',
  { class: 'ih-category', attrs: { id: 'search-results', hidden: '', 'aria-labelledby': 'search-results-title' } },
  h('h2', { text: 'Search results', attrs: { id: 'search-results-title' } }),
  searchStatus,
  searchResults,
);
const browseSections: HTMLElement[] = [];

function renderSearch(): void {
  const query = searchInput.value.trim();
  const searching = query.length > 0;
  searchSection.hidden = !searching;
  for (const section of browseSections) section.hidden = searching;
  if (!searching) {
    searchHandles = [];
    searchResults.replaceChildren();
    return;
  }
  const hits = searchSettings(query);
  searchHandles = hits.map((hit) =>
    createSettingRow(hit.item.setting, hit.item.feature, { showFeature: true, onError: showError }),
  );
  if (state) for (const handle of searchHandles) handle.update(state);
  searchResults.replaceChildren(...searchHandles.map((handle) => handle.element));
  searchStatus.textContent =
    hits.length === 0
      ? `No settings match “${query}”. Try a shorter or different word.`
      : `${hits.length} setting${hits.length === 1 ? '' : 's'} match “${query}”.`;
}

searchInput.addEventListener('input', renderSearch);
searchInput.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    event.preventDefault();
    searchInput.value = '';
    renderSearch();
  }
});

document.addEventListener('keydown', (event) => {
  if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
  const target = event.target as HTMLElement | null;
  if (target && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) return;
  event.preventDefault();
  searchInput.focus();
  searchInput.select();
});

/* Profiles */
let watch: ReturnType<typeof watchState> | null = null;

function editProfile(profileId: string): void {
  editingProfileId = profileId;
  watch?.refresh();
}

const profileBar = createProfileBar(editProfile);
const profilesSection = createProfilesSection({
  onError: showError,
  onEdit(profileId) {
    editProfile(profileId);
    profileBar.select.scrollIntoView({ block: 'center' });
    profileBar.select.focus({ preventScroll: true });
  },
});

/* Kill switch banner */
const banner = h(
  'div',
  { class: 'ih-banner', attrs: { hidden: '' } },
  h('p', { text: 'InstaHost is paused. Instagram tabs show no InstaHost controls until you resume.' }),
  h('button', {
    class: 'ih-btn ih-btn-primary',
    text: 'Resume InstaHost',
    attrs: { type: 'button' },
    on: {
      click: () => {
        setKillSwitch(false).catch(() => showError("Couldn't save that change."));
      },
    },
  }),
);
handles.push({
  element: banner,
  update(next) {
    banner.hidden = !next.killSwitch;
  },
});

const killSwitch = createKillSwitch({ onError: showError });
handles.push(killSwitch);

function aboutSection(): HTMLElement {
  const version = browser.runtime.getManifest().version;
  return h(
    'section',
    { class: 'ih-category', attrs: { id: 'about', 'aria-labelledby': 'about-title' } },
    h('h2', { text: 'About and privacy', attrs: { id: 'about-title', tabindex: '-1' } }),
    h(
      'div',
      { class: 'ih-card ih-about' },
      h('p', {
        text: 'InstaHost runs only in this browser. It has no account, backend, subscription, analytics, ads or remote code, and it never asks for your Instagram password or reads your session cookies.',
      }),
      h('p', {
        text: 'Settings are stored in this browser profile. Each Instagram account you use here gets its own settings profile; see Profiles and accounts. This separates InstaHost settings only. It does not change what other people can see on Instagram.',
      }),
      h(
        'ul',
        { class: 'ih-about-list' },
        h('li', {
          text: 'Storage permission: keeps your settings, your settings profiles, the pause switch, and the usernames of the Instagram accounts you used here.',
        }),
        h('li', {
          text: 'Access to www.instagram.com: adds InstaHost controls there, runs ghost mode’s script in Instagram pages (it only holds back the signals you choose and never sends anything), and lets the popup read the address of an Instagram tab for quick actions.',
        }),
      ),
      h('p', { class: 'ih-muted', text: `Version ${version}` }),
    ),
  );
}

function navigation(): HTMLElement {
  const links = [
    ...CATEGORIES.filter((c) => FEATURES.some((f) => f.category === c.id)).map((c) => ({
      href: `#cat-${c.id}`,
      label: c.name,
      count: FEATURES.filter((f) => f.category === c.id).length,
    })),
    { href: '#profiles', label: 'Profiles and accounts', count: undefined },
    { href: '#about', label: 'About and privacy', count: undefined },
  ];
  return h(
    'nav',
    { class: 'ih-nav', attrs: { 'aria-label': 'Settings sections' } },
    h(
      'ul',
      {},
      ...links.map((link) =>
        h(
          'li',
          {},
          h(
            'a',
            {
              attrs: { href: link.href },
              on: {
                click: (event) => {
                  const heading = document.querySelector<HTMLElement>(`${link.href} h2`);
                  if (!heading) return;
                  event.preventDefault();
                  if (searchInput.value) {
                    searchInput.value = '';
                    renderSearch();
                  }
                  heading.scrollIntoView({ block: 'start' });
                  heading.focus({ preventScroll: true });
                },
              },
            },
            h('span', { text: link.label }),
            link.count !== undefined ? h('span', { class: 'ih-nav-count', text: String(link.count) }) : null,
          ),
        ),
      ),
    ),
  );
}

const app = document.getElementById('app');
if (app) {
  for (const category of CATEGORIES) {
    const section = categorySection(category.id, category.name);
    if (section) browseSections.push(section);
  }
  browseSections.push(profilesSection.element);
  const about = aboutSection();
  browseSections.push(about);

  app.append(
    h(
      'header',
      { class: 'ih-topbar' },
      h(
        'div',
        { class: 'ih-brand' },
        h('img', { attrs: { src: '/icon/48.png', alt: '', width: '28', height: '28' } }),
        h('h1', {}, h('span', { text: 'InstaHost' }), h('span', { class: 'ih-muted', text: ' settings' })),
      ),
      h(
        'div',
        { class: 'ih-topbar-search' },
        h(
          'label',
          { class: 'ih-search', attrs: { for: 'dashboard-search' } },
          createIcon(document, 'search', 18),
          h('span', { class: 'ih-sr-only', text: 'Search settings' }),
          searchInput,
        ),
        h('p', { class: 'ih-sr-only', text: 'Press / to search. Press Escape to clear.', attrs: { id: 'search-hint' } }),
        h('kbd', { class: 'ih-kbd', text: '/', attrs: { 'aria-hidden': 'true' } }),
      ),
      killSwitch.element,
    ),
    banner,
    errorLine,
    h(
      'div',
      { class: 'ih-layout' },
      navigation(),
      h('main', { attrs: { id: 'main', tabindex: '-1' } }, profileBar.element, searchSection, ...browseSections),
    ),
  );
}

let initialHashHandled = false;

watch = watchState(
  (snapshot) => {
    state = snapshot.state;
    directory = snapshot.directory;
    // A deleted profile falls back to the default one; follow it.
    editingProfileId = snapshot.state.profileId;
    updateAll();
    if (!initialHashHandled) {
      initialHashHandled = true;
      focusHashTarget();
    }
  },
  {
    immediate: true,
    target: (): StateTarget => (editingProfileId ? { profileId: editingProfileId } : { account: null }),
    onError: () => showError("Couldn't load your settings."),
  },
);

/** Opened as options.html#profiles from the popup: show that section. */
function focusHashTarget(): void {
  const id = location.hash.slice(1);
  if (!/^[a-z-]+$/.test(id)) return;
  const heading = document.querySelector<HTMLElement>(`#${id} h2`);
  heading?.scrollIntoView({ block: 'start' });
  heading?.focus({ preventScroll: true });
}
