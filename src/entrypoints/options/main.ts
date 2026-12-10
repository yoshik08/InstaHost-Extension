import { browser } from 'wxt/browser';
import '../../ui/tokens.css';
import '../../ui/base.css';
import './dashboard.css';
import { profileName, type Directory } from '../../core/accounts/directory';
import { favoritesItem, normalizeFavorites, toggleFavorite } from '../../core/settings/quick';
import { searchNotOffered, searchSettings } from '../../core/search';
import { NOT_OFFERED, NOT_OFFERED_KIND_TEXT, type NotOffered } from '../../features/not-offered';
import { setKillSwitch, watchState, type StateTarget } from '../../core/settings/store';
import type {
  ExtensionState,
  FeasibilityClass,
  FeatureMeta,
  VerificationLevel,
} from '../../core/settings/types';
import { ACCENT, CATEGORIES, FEATURE_ORDER, OPTION_GROUPS, CHAT_TOOLS, GHOST_MODE, CHAT_BACKGROUNDS, CONTENT_FILTERS, COPY_CLEAN_LINK, DM_TEMPLATES, EXACT_DATES, FEATURES, FONT, REEL_LIMITS } from '../../features/catalog';
import { cleanInstagramLink } from '../../instagram/urls';
import { createKillSwitch, createSearchField, createSettingRow, createSwitch, saveSetting, type RowHandle } from '../../ui/components';
import { h, uniqueId } from '../../ui/dom';
import { createIcon, type IconName } from '../../ui/icons';
import { installLockGate } from '../../ui/lock-gate';
import { createAppLockSection } from './app-lock';
import { createBackupSection } from './backup';
import { createDiagnosticsSection } from './diagnostics';
import { createHistorySection } from './history';
import { createQuickSection } from './quick';
import { createListEditor, EXEMPT_LISTS, GHOST_LISTS, PINNED_LISTS, TEMPLATE_LISTS } from './lists';
import { createProfileBar, createProfilesSection } from './profiles';
import { accentPreview, chatBackgroundPreview, datePreview, fontPreview } from './previews';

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
  for (const handle of handles) handle.update(state);
  for (const handle of searchHandles) handle.update(state);
  const view = { directory, editingProfileId: state.profileId };
  profileBar.update(view);
  profilesSection.update(view);
  historySection.update(directory);
  quickSection.update(state, profileName(directory, state.profileId));
  for (const { category, element } of navCounts) element.textContent = sectionCount(category, state.values);
}

const historySection = createHistorySection();
const quickSection = createQuickSection((message) => showError(message));

/* Favorite stars on feature cards, kept in step with storage. */
const stars = new Map<string, HTMLButtonElement>();
const renderStars = (favorites: readonly string[]) => {
  for (const [id, star] of stars) {
    const on = favorites.includes(id);
    star.setAttribute('aria-pressed', String(on));
  }
};
favoritesItem.watch((value) => renderStars(normalizeFavorites(value)));
void favoritesItem.getValue().then((value) => renderStars(normalizeFavorites(value)));

/* Live previews keyed by feature id. */
const PREVIEWS: Record<string, () => HTMLElement> = {
  [CONTENT_FILTERS.id]: () => track(createListEditor(showError)),
  [DM_TEMPLATES.id]: () => track(createListEditor(showError, TEMPLATE_LISTS)),
  [REEL_LIMITS.id]: () => track(createListEditor(showError, EXEMPT_LISTS)),
  [GHOST_MODE.id]: () => track(createListEditor(showError, GHOST_LISTS)),
  [CHAT_TOOLS.id]: () => track(createListEditor(showError, PINNED_LISTS)),
  [ACCENT.id]: () => track(accentPreview()),
  [FONT.id]: () => track(fontPreview()),
  [EXACT_DATES.id]: () => track(datePreview()),
  [CHAT_BACKGROUNDS.id]: () => track(chatBackgroundPreview()),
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

/** What the expander of a card with no options holds. */
const DETAIL_LABELS: Record<string, string> = {
  [DM_TEMPLATES.id]: 'Your templates',
  [COPY_CLEAN_LINK.id]: 'Try a link',
};

function featureCard(feature: FeatureMeta): HTMLElement {
  const titleId = uniqueId('feature-title');
  const summaryId = uniqueId('feature-summary');
  // A permanent feature has no switch, only a plain statement that it is on.
  let control: HTMLElement;
  if (feature.alwaysOn) {
    control = h('span', { class: 'ih-always-on', text: 'Always on' });
  } else {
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
    control = master.button;
  }

  let star: HTMLButtonElement | null = null;
  if (!feature.alwaysOn) {
    star = h('button', {
      class: 'ih-star',
      attrs: { type: 'button', 'aria-pressed': 'false', 'aria-label': `Favorite: ${feature.name}`, title: 'Keep in Quick access and the popup' },
    }, createIcon(document, 'star', 18));
    star.addEventListener('click', () => {
      toggleFavorite(feature.id).catch(() => showError("Couldn't save that change."));
    });
    stars.set(feature.id, star);
  }

  const feasibility = FEASIBILITY_TEXT[feature.feasibility];
  const options = feature.settings.filter((s) => s.id !== feature.masterSetting);
  const preview = PREVIEWS[feature.id]?.();
  const rowFor = (setting: (typeof options)[number]) => track(createSettingRow(setting, feature, { quietMaster: true, onError: showError }));
  // Said once per card, instead of under every option, while the feature is off.
  const offNote = h('p', { class: 'ih-options-off', text: `Turn on ${feature.name} to use these options.`, attrs: { hidden: '' } });
  if (!feature.alwaysOn && options.length > 0) {
    handles.push({ element: offNote, update(next) { offNote.hidden = next.values[feature.masterSetting] === true; } });
  }
  const groups = OPTION_GROUPS[feature.id] ?? [];
  const grouped = new Set(groups.flatMap((g) => g.settings));
  const optionNodes: HTMLElement[] = options.filter((o) => !grouped.has(o.id)).map(rowFor);
  for (const group of groups) {
    const members = group.settings.map((id) => options.find((o) => o.id === id)).filter((o) => o !== undefined);
    if (members.length === 0) continue;
    const labelId = uniqueId('option-group');
    optionNodes.push(h('div', { class: 'ih-option-group', attrs: { role: 'group', 'aria-labelledby': labelId } },
      h('p', { class: 'ih-option-group-label', text: group.label, attrs: { id: labelId } }),
      ...members.map(rowFor),
    ));
  }
  const optionsLabel = options.length === 0 ? (DETAIL_LABELS[feature.id] ?? 'Preview') : options.length === 1 ? '1 option' : `${options.length} options`;
  const { chrome, firefox } = feature.verification;

  return h(
    'article',
    { class: 'ih-card ih-feature-card', attrs: { id: `feature-${feature.id}`, 'aria-labelledby': titleId } },
    h(
      'div',
      { class: 'ih-card-head' },
      h(
        'div',
        { class: 'ih-card-title' },
        h('h3', { text: feature.name, attrs: { id: titleId, tabindex: '-1' } }),
        h('p', { class: 'ih-muted', text: feature.summary, attrs: { id: summaryId } }),
      ),
      h('div', { class: 'ih-card-controls' }, star, control),
    ),
    options.length > 0 || preview
      ? h(
          'details',
          { class: 'ih-options' },
          h('summary', {}, createIcon(document, 'chevron', 16), h('span', { text: optionsLabel })),
          h('div', { class: 'ih-options-body' }, offNote, ...optionNodes, preview),
        )
      : null,
    h('details', { class: 'ih-options ih-feature-compat' },
      h('summary', {}, createIcon(document, 'info', 16), h('span', { text: 'Compatibility' }), h('span', { class: 'ih-compat-label', text: feasibility.label })),
      h('div', { class: 'ih-compat-body' },
        h('p', { text: feature.compatibilityNote ?? feasibility.detail }),
        h('ul', { class: 'ih-card-meta', attrs: { 'aria-label': 'Browser verification' } },
          ...(chrome === firefox
            ? [h('li', { class: 'ih-badge', text: `Chrome and Firefox: ${VERIFICATION_TEXT[chrome]}` })]
            : [h('li', { class: 'ih-badge', text: `Chrome: ${VERIFICATION_TEXT[chrome]}` }), h('li', { class: 'ih-badge', text: `Firefox: ${VERIFICATION_TEXT[firefox]}` })]),
        ),
      ),
    ),
  );
}

const orderOf = (id: string) => {
  const index = FEATURE_ORDER.indexOf(id);
  return index === -1 ? FEATURE_ORDER.length + FEATURES.findIndex((f) => f.id === id) : index;
};

function categorySection(categoryId: string, name: string, summary: string): HTMLElement | null {
  const features = FEATURES.filter((f) => f.category === categoryId).sort((a, b) => orderOf(a.id) - orderOf(b.id));
  if (features.length === 0) return null;
  return h(
    'section',
    { class: 'ih-category', attrs: { id: `cat-${categoryId}`, 'aria-labelledby': `cat-${categoryId}-title` } },
    h('div', { class: 'ih-category-head' },
      h('h2', { text: name, attrs: { id: `cat-${categoryId}-title`, tabindex: '-1' } }),
      h('p', { class: 'ih-muted', text: summary }),
    ),
    ...features.map(featureCard),
  );
}

/** How many switchable features of a section are on, for the sidebar. */
function sectionCount(categoryId: string, values: ExtensionState['values']): string {
  const features = FEATURES.filter((f) => f.category === categoryId && !f.alwaysOn);
  if (features.length === 0) return '';
  return `${features.filter((f) => values[f.masterSetting] === true).length}/${features.length}`;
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
  showActivePage(searching);
  updateNavigation();
  if (!searching) {
    searchHandles = [];
    searchResults.replaceChildren();
    return;
  }
  const hits = searchSettings(query);
  searchHandles = hits.map((hit) =>
    createSettingRow(hit.item.setting, hit.item.feature, { featureHref: `#feature-${hit.item.feature.id}`, onError: showError }),
  );
  if (state) for (const handle of searchHandles) handle.update(state);
  const declined = searchNotOffered(query).slice(0, 3);
  searchResults.replaceChildren(...searchHandles.map((handle) => handle.element), ...declined.map((hit) => notOfferedRow(hit.item)));
  const settingsText =
    hits.length === 0 ? `No settings match “${query}”.` : `${hits.length === 1 ? '1 setting matches' : `${hits.length} settings match`} “${query}”.`;
  searchStatus.textContent =
    hits.length === 0 && declined.length === 0
      ? `No settings match “${query}”. Try a shorter or different word.`
      : declined.length > 0
        ? `${settingsText} ${declined.length === 1 ? 'One related behavior is' : `${declined.length} related behaviors are`} not offered; see why below.`
        : settingsText;
}

searchInput.addEventListener('input', renderSearch);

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

const killSwitch = createKillSwitch({ compact: true, onError: showError });
handles.push(killSwitch);

/** A behavior InstaHost does not offer, with its reason. */
function notOfferedRow(item: NotOffered): HTMLElement {
  return h(
    'div',
    { class: 'ih-row ih-not-offered', attrs: { 'data-not-offered': item.id } },
    h(
      'div',
      { class: 'ih-row-text' },
      h('span', { class: 'ih-row-label', text: item.name }),
      h('span', { class: 'ih-row-context', text: NOT_OFFERED_KIND_TEXT[item.kind] }),
      h('p', { class: 'ih-row-desc', text: item.reason }),
    ),
  );
}

function notOfferedSection(): HTMLElement {
  return h(
    'section',
    { class: 'ih-category', attrs: { id: 'not-offered', 'aria-labelledby': 'not-offered-title' } },
    h('h2', { text: 'Not offered', attrs: { id: 'not-offered-title', tabindex: '-1' } }),
    h(
      'details',
      { class: 'ih-card ih-options' },
      h('summary', {}, createIcon(document, 'chevron', 16), h('span', { text: `${NOT_OFFERED.length} behaviors from Instagram mods that InstaHost leaves out, and why` })),
      h('div', { class: 'ih-options-body' }, ...NOT_OFFERED.map(notOfferedRow)),
    ),
  );
}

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
          text: 'Downloads permission: saves the posts, reels and profile pictures you choose to download into your downloads folder, and shows their progress. InstaHost downloads only files from Instagram’s own media servers, and only when you click.',
        }),
        h('li', {
          text: 'Access to www.instagram.com: adds InstaHost controls there, runs ghost mode’s script in Instagram pages (it only holds back the signals you choose and never sends anything), and lets the popup read the address of an Instagram tab for quick actions.',
        }),
        h('li', {
          text: 'Access to Instagram’s media servers: retrieves the photo or video you choose to save to Gallery. The file is stored in this browser for your Instagram account.',
        }),
      ),
      h('p', { class: 'ih-muted', text: `Version ${version}` }),
    ),
  );
}

const navigationGroups = [
  {
    name: 'Settings',
    links: [
      { href: '#quick', label: 'Quick access' },
      ...CATEGORIES.filter((c) => FEATURES.some((f) => f.category === c.id)).map((c) => ({ href: `#cat-${c.id}`, label: c.name, count: c.id })),
    ],
  },
  {
    name: 'Accounts and data',
    links: [
      { href: '#profiles', label: 'Profiles and accounts' },
      { href: '#history', label: 'Your history' },
      { href: '/gallery.html', label: 'Gallery' },
      { href: '#app-lock', label: 'App lock' },
      { href: '#backup', label: 'Backup and restore' },
    ],
  },
  {
    name: 'Help',
    links: [
      { href: '#not-offered', label: 'Not offered' },
      { href: '#troubleshooting', label: 'Troubleshooting' },
      { href: '#about', label: 'About and privacy' },
    ],
  },
];
const sectionIcons: Record<string, IconName> = {
  '#quick': 'bolt',
  '#cat-privacy': 'shield',
  '#cat-feed': 'filter',
  '#cat-playback': 'play',
  '#cat-stories': 'clock',
  '#cat-messages': 'chat',
  '#cat-profiles': 'user',
  '#cat-downloads': 'download',
  '#cat-layout': 'check',
  '#cat-appearance': 'palette',
  '#profiles': 'users',
  '#history': 'clock',
  '/gallery.html': 'image',
  '#app-lock': 'lock',
  '#backup': 'folder',
  '#not-offered': 'ban',
  '#troubleshooting': 'wrench',
  '#about': 'info',
};
const sectionSelect = h('select', { class: 'ih-select', attrs: { id: 'section-select' } },
  h('option', { text: 'Jump to a section', attrs: { value: '' } }),
  ...navigationGroups.map((group) => h('optgroup', { attrs: { label: group.name } },
    ...group.links.map((link) => h('option', { text: link.label, attrs: { value: link.href } })),
  )),
);
const sectionLinks = new Map<string, HTMLAnchorElement>();
const navCounts: { category: string; element: HTMLElement }[] = [];
const nav = h('nav', { class: 'ih-nav', attrs: { 'aria-label': 'Settings sections' } },
  h('div', { class: 'ih-nav-panel' }, ...navigationGroups.map((group) => h('div', { class: 'ih-nav-group' },
    h('p', { class: 'ih-eyebrow', text: group.name }),
    h('ul', {}, ...group.links.map((link: { href: string; label: string; count?: string }) => {
      const external = !link.href.startsWith('#');
      let count: HTMLElement | null = null;
      if (link.count) {
        count = h('span', { class: 'ih-nav-count', attrs: { title: 'Features turned on' } });
        navCounts.push({ category: link.count, element: count });
      }
      const anchor = h('a', { attrs: { href: link.href } },
        createIcon(document, sectionIcons[link.href] ?? 'info', 17),
        h('span', { text: link.label }),
        count ?? createIcon(document, external ? 'external' : 'chevron', 14),
      );
      if (!external) sectionLinks.set(link.href, anchor);
      return h('li', {}, anchor);
    })),
  ))),
  h('div', { class: 'ih-nav-picker' }, h('label', { text: 'Section', attrs: { for: sectionSelect.id } }), sectionSelect),
);

function hashTarget(hash: string): HTMLElement | null {
  return document.getElementById(hash.slice(1).split(':')[0] ?? '');
}

/** The page (top-level section) a location belongs to; Quick access by default. */
function activePage(): HTMLElement | undefined {
  const target = hashTarget(location.hash);
  return browseSections.find((section) => target && section.contains(target)) ?? browseSections[0];
}

/** One section at a time: the dashboard is a set of pages, not one long scroll. */
function showActivePage(searching: boolean): void {
  const active = activePage();
  for (const section of browseSections) section.hidden = searching || section !== active;
}

function updateNavigation(): void {
  const active = searchInput.value.trim() ? '' : `#${activePage()?.id ?? 'quick'}`;
  sectionSelect.value = sectionLinks.has(active) ? active : '';
  for (const [href, link] of sectionLinks) {
    if (href === active) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  }
}

function navigateTo(hash: string): void {
  const url = new URL(location.href);
  url.searchParams.delete('q');
  url.hash = hash;
  if (url.href !== location.href) history.pushState(null, '', url);
  searchInput.value = '';
  searchInput.dispatchEvent(new Event('input', { bubbles: true }));
  focusHashTarget();
}

const handleAnchor = (event: MouseEvent) => {
  if (event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
  const hash = (event.target as Element).closest('a')?.getAttribute('href');
  if (!hash?.startsWith('#') || !hashTarget(hash)) return;
  event.preventDefault();
  navigateTo(hash);
};
nav.addEventListener('click', handleAnchor);
searchResults.addEventListener('click', handleAnchor);
sectionSelect.addEventListener('change', () => {
  if (sectionSelect.value.startsWith('#')) navigateTo(sectionSelect.value);
  else if (sectionSelect.value) location.assign(sectionSelect.value);
});

function restoreLocation(): void {
  const section = location.hash && location.hash !== '#main';
  searchInput.value = section ? '' : new URLSearchParams(location.search).get('q') ?? '';
  searchInput.dispatchEvent(new Event('input', { bubbles: true }));
}

const app = document.getElementById('app');
if (app) {
  installLockGate({ content: app, what: 'the dashboard' });
  browseSections.push(quickSection.element);
  for (const category of CATEGORIES) {
    const section = categorySection(category.id, category.name, category.summary);
    if (section) browseSections.push(section);
  }
  browseSections.push(profilesSection.element);
  browseSections.push(historySection.element);
  browseSections.push(createAppLockSection());
  browseSections.push(createBackupSection());
  browseSections.push(notOfferedSection());
  browseSections.push(createDiagnosticsSection());
  const about = aboutSection();
  browseSections.push(about);

  app.append(
    h(
      'header',
      { class: 'ih-topbar' },
      h('div', { class: 'ih-topbar-inner' },
        h('div', { class: 'ih-brand' }, h('img', { class: 'ih-brand-mark', attrs: { src: '/icon/48.png', alt: '', width: '42', height: '42' } }), h('span', { text: 'InstaHost' })),
        h('div', { class: 'ih-topbar-search' },
          createSearchField(searchInput, 'Settings search', h('kbd', { class: 'ih-kbd', text: '/', attrs: { 'aria-hidden': 'true' } })),
          h('p', { class: 'ih-sr-only', text: 'Press / to search. Press Escape to clear.', attrs: { id: 'search-hint' } }),
        ),
        killSwitch.element,
      ),
    ),
    banner,
    errorLine,
    h(
      'div',
      { class: 'ih-layout' },
      nav,
      h('main', { attrs: { id: 'main', tabindex: '-1' } },
        h('div', { class: 'ih-settings-intro' }, h('h1', { text: 'Settings' }), profileBar.element),
        searchSection,
        ...browseSections,
      ),
    ),
  );
  const topbar = app.querySelector<HTMLElement>('.ih-topbar')!;
  new ResizeObserver(() => document.documentElement.style.setProperty('--ih-topbar-clearance', `${topbar.offsetHeight + 20}px`)).observe(topbar);
  restoreLocation();
}

window.addEventListener('hashchange', () => {
  if (location.hash === '#main') return;
  restoreLocation();
  focusHashTarget();
});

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

function focusHashTarget(): void {
  const target = hashTarget(location.hash);
  if (target?.hidden) return;
  const options = target?.querySelector<HTMLDetailsElement>(':scope > .ih-options:not(.ih-feature-compat)');
  if (options) options.open = true;
  const heading = target?.querySelector<HTMLElement>('h2, h3');
  if (target && browseSections.includes(target)) window.scrollTo({ top: 0 });
  else heading?.scrollIntoView({ block: 'start' });
  heading?.focus({ preventScroll: true });
}
