import { browser } from 'wxt/browser';
import '../../ui/tokens.css';
import '../../ui/base.css';
import './dashboard.css';
import { searchSettings } from '../../core/search';
import { setKillSwitch, setSetting, watchState } from '../../core/settings/store';
import type {
  ExtensionState,
  FeasibilityClass,
  FeatureMeta,
  VerificationLevel,
} from '../../core/settings/types';
import { CATEGORIES, COPY_CLEAN_LINK, FEATURES } from '../../features/catalog';
import { cleanInstagramLink } from '../../instagram/urls';
import { createKillSwitch, createSettingRow, createSwitch, type RowHandle } from '../../ui/components';
import { h, uniqueId } from '../../ui/dom';
import { createIcon } from '../../ui/icons';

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
  if (!state) return;
  for (const handle of handles) handle.update(state);
  for (const handle of searchHandles) handle.update(state);
}

/* Live previews keyed by feature id. */
const PREVIEWS: Record<string, () => HTMLElement> = {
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
      setSetting(feature.masterSetting, next).catch(() => showError("Couldn't save that change."));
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
        text: 'Settings are stored in this browser profile. Every Instagram account you use in this profile currently shares the same settings.',
      }),
      h(
        'ul',
        { class: 'ih-about-list' },
        h('li', { text: 'Storage permission: keeps your settings and the pause switch.' }),
        h('li', {
          text: 'Access to www.instagram.com: adds InstaHost controls there and lets the popup read the address of an Instagram tab for quick actions.',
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
      h('main', { attrs: { id: 'main', tabindex: '-1' } }, searchSection, ...browseSections),
    ),
  );
}

watchState(
  (next) => {
    state = next;
    updateAll();
  },
  { immediate: true },
);
