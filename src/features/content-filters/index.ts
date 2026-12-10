/**
 * Hidden words and accounts (FEATURES.md: filter.content). Posts (and, as an
 * option, reels in the Reels viewer) whose shown text contains a hidden word,
 * or whose author is a hidden account, are folded: their content is hidden
 * with this feature's own attribute and a one-line note with "Show" takes its
 * place. Lists belong to the active settings profile (src/core/settings/lists.ts)
 * and are followed live, as is a change of profile.
 */
import type { FeatureContext, FeatureModule } from '../../core/feature';
import { loadList, matchWord, watchList, type ListName } from '../../core/settings/lists';
import { usernameFromHref } from '../../instagram/account';
import { findUnits, isReelsRoute, type MediaUnit } from '../../instagram/media';
import { queryWithin } from '../../instagram/query';
import { DISTRACTIONS as DISTRACTIONS_SELECT, SELECTORS } from '../../instagram/selectors';
import { CONTENT_FILTERS } from '../catalog';

export const FOLD_ATTR = 'data-instahost-folded';
export const STORY_NOTE = 'filtered-story';
const STORY_SELECT = {
  trayItem: 'a[href^="/stories/"]:not([href^="/stories/highlights/"]), [role="button"][aria-label^="Story by "], button[aria-label^="Story by "]',
  nextControl: 'svg[aria-label="Next"]',
} as const;

/** The account a stories-tray item belongs to, from its link or its "Story by name" label. */
export function trayOwner(item: Element): string | null {
  const href = item.getAttribute('href');
  if (href) return storyOwnerFromPath(href);
  const label = /^Story by ([A-Za-z0-9._]{1,30})/.exec(item.getAttribute('aria-label') ?? '');
  return label ? label[1]!.toLowerCase() : null;
}

/** The account whose story a /stories/<name>/… path shows. */
export function storyOwnerFromPath(path: string): string | null {
  const match = /^\/stories\/([A-Za-z0-9._]{1,30})(\/|$)/.exec(path);
  return match && match[1] !== 'highlights' ? match[1]!.toLowerCase() : null;
}
export const NOTE_NAME = 'filtered-note';
const NOTE_SELECTOR = `[data-instahost-control="${NOTE_NAME}"]`;

/** The author of a post or reel: the first profile link in it. */
export function authorOf(unit: Element): string | null {
  for (const anchor of Array.from(unit.querySelectorAll('a[href]'))) {
    if (anchor.closest('[data-instahost]')) continue;
    const name = usernameFromHref(anchor.getAttribute('href') ?? '');
    if (name) return name;
  }
  return null;
}

/** The text a unit shows, without InstaHost's own nodes. */
export function shownText(unit: Element): string {
  const parts: string[] = [];
  const walker = unit.ownerDocument.createTreeWalker(unit, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.parentElement?.closest('[data-instahost]')) continue;
    parts.push(node.nodeValue ?? '');
  }
  return parts.join(' ');
}

export type Match =
  | { kind: 'word'; entry: string }
  | { kind: 'account'; entry: string }
  | { kind: 'likes'; over: boolean; limit: number };

/**
 * A count as Instagram prints it: "1,234", "1.234", "1 234", "12.5K", "12,5 K",
 * "1.2M", "3 likes". Null when the text is not one.
 */
export function parseCount(text: string): number | null {
  const m = /^\s*(\d[\d.,\s\u00a0\u202f]*?)\s*([KMB])?(\s+\p{L}+)?\s*$/iu.exec(text);
  if (!m) return null;
  const digits = m[1]!.replace(/[\s\u00a0\u202f]/g, '');
  const suffix = m[2]?.toUpperCase();
  if (suffix) {
    const value = Number.parseFloat(digits.replace(',', '.'));
    return Number.isFinite(value) ? Math.round(value * (suffix === 'K' ? 1e3 : suffix === 'M' ? 1e6 : 1e9)) : null;
  }
  const whole = digits.replace(/[.,]/g, '');
  return /^\d+$/.test(whole) ? Number(whole) : null;
}

/** The post's like count: the "1,234 likes" line, else the number beside the like icon. Null when Instagram shows none. */
export function likeCountOf(unit: Element): number | null {
  const line = unit.querySelector(DISTRACTIONS_SELECT.likedByLink);
  if (line) {
    const count = parseCount(line.textContent ?? '');
    if (count !== null) return count;
  }
  const like = unit.querySelector(SELECTORS.likeIcon);
  let holder: Element | null = like?.closest('[role="button"], button') ?? null;
  for (let depth = 0; holder && depth < 2; depth++, holder = holder.parentElement) {
    for (const leaf of Array.from(holder.querySelectorAll('span, div'))) {
      if (leaf.childElementCount > 0 || leaf.closest('[data-instahost]')) continue;
      const count = parseCount(leaf.textContent ?? '');
      if (count !== null) return count;
    }
  }
  return null;
}

export function matchUnit(unit: Element, words: readonly string[], accounts: readonly string[], likes: { max: number; min: number } = { max: 0, min: 0 }): Match | null {
  if (accounts.length) {
    const author = authorOf(unit);
    if (author && accounts.includes(author)) return { kind: 'account', entry: author };
  }
  const word = matchWord(shownText(unit), words);
  if (word) return { kind: 'word', entry: word };
  if (likes.max > 0 || likes.min > 0) {
    const count = likeCountOf(unit);
    if (count !== null && likes.max > 0 && count > likes.max) return { kind: 'likes', over: true, limit: likes.max };
    if (count !== null && likes.min > 0 && count < likes.min) return { kind: 'likes', over: false, limit: likes.min };
  }
  return null;
}

const STYLES = `
[${FOLD_ATTR}] { display: none !important; }
[data-instahost-control="${STORY_NOTE}"] {
  position: fixed;
  inset: 0;
  z-index: 2147483001;
  display: grid;
  place-content: center;
  gap: 14px;
  padding: 24px;
  background: #000;
  color: #f5f5f5;
  text-align: center;
  font: 400 15px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
}
[data-instahost-control="${STORY_NOTE}"] p { margin: 0; font-weight: 600; }
[data-instahost-control="${STORY_NOTE}"] div { display: flex; gap: 8px; justify-content: center; }
[data-instahost-control="${STORY_NOTE}"] button {
  all: unset; box-sizing: border-box; height: 34px; padding: 0 14px; border-radius: 8px; cursor: pointer; font-weight: 600;
  background: #363636;
}
[data-instahost-control="${STORY_NOTE}"] button:hover { background: #474747; }
[data-instahost-control="${STORY_NOTE}"] button:focus-visible { outline: 2px solid #4cb5f9; outline-offset: 2px; }
${NOTE_SELECTOR} {
  box-sizing: border-box;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  padding: 12px 16px;
  color: inherit;
  font: 400 14px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
}
${NOTE_SELECTOR} span { opacity: 0.7; }
${NOTE_SELECTOR} button {
  all: unset;
  box-sizing: border-box;
  padding: 0 14px;
  height: 32px;
  border-radius: 8px;
  border: 1px solid color-mix(in srgb, currentColor 30%, transparent);
  font-weight: 600;
  line-height: 30px;
  cursor: pointer;
}
${NOTE_SELECTOR} button:hover { opacity: 0.7; }
${NOTE_SELECTOR} button:focus-visible { outline: 2px solid #4cb5f9; outline-offset: 2px; }
`;

function startContentFilters(ctx: FeatureContext): void {
  const { doc, win, scope, values, dom, nav } = ctx;
  const wordsOn = values[CONTENT_FILTERS.words] === true;
  const accountsOn = values[CONTENT_FILTERS.accounts] === true;
  const reelsOn = values[CONTENT_FILTERS.inReels] === true;
  const storiesOn = values[CONTENT_FILTERS.inStories] === true && accountsOn;
  const likeLimits = { max: Number(values[CONTENT_FILTERS.maxLikes] ?? 0), min: Number(values[CONTENT_FILTERS.minLikes] ?? 0) };
  /** Stories the user chose to show anyway, by path, until the lists change. */
  let shownStories = new Set<string>();
  let words: string[] = [];
  let accounts: string[] = [];
  let profileId = ctx.state().profileId;
  /** Units the user chose to show; kept until the lists change. */
  let revealed = new WeakSet<Element>();
  let stopWatching: Array<() => void> = [];

  const unfold = (unit: Element) => {
    unit.querySelector(`:scope > ${NOTE_SELECTOR}`)?.remove();
    for (const child of Array.from(unit.querySelectorAll(`:scope > [${FOLD_ATTR}]`))) child.removeAttribute(FOLD_ATTR);
  };
  const unfoldAll = () => {
    for (const note of Array.from(doc.querySelectorAll(NOTE_SELECTOR))) note.remove();
    for (const element of Array.from(doc.querySelectorAll(`[${FOLD_ATTR}]`))) element.removeAttribute(FOLD_ATTR);
  };
  scope.add(unfoldAll);

  const fold = (unit: MediaUnit, match: Match) => {
    const element = unit.element;
    if (element.querySelector(`:scope > ${NOTE_SELECTOR}`)) return;
    for (const child of Array.from(element.children)) child.setAttribute(FOLD_ATTR, '');
    for (const video of Array.from(element.querySelectorAll('video'))) video.pause();
    const note = doc.createElement('div');
    note.setAttribute('data-instahost', '');
    note.setAttribute('data-instahost-control', NOTE_NAME);
    note.setAttribute('role', 'group');
    const what = unit.surface === 'reels' ? 'Reel' : 'Post';
    const text = doc.createElement('span');
    text.textContent =
      match.kind === 'account'
        ? `${what} from @${match.entry} hidden by your filters`
        : match.kind === 'likes'
          ? `${what} hidden by your filters (${match.over ? 'more' : 'fewer'} than ${match.limit.toLocaleString('en')} likes)`
          : `${what} hidden by your filters (“${match.entry}”)`;
    const show = doc.createElement('button');
    show.type = 'button';
    show.textContent = `Show ${what.toLowerCase()}`;
    note.setAttribute('aria-label', text.textContent);
    note.append(text, show);
    element.prepend(note);
  };

  const check = (unit: MediaUnit) => {
    if (revealed.has(unit.element)) return;
    if (unit.surface === 'reels' && !reelsOn) return;
    // A recycled node may now show another post: decide again from scratch.
    if (unit.element.querySelector(`:scope > ${NOTE_SELECTOR}`)) unfold(unit.element);
    const match = matchUnit(unit.element, wordsOn ? words : [], accountsOn ? accounts : [], likeLimits);
    if (match) fold(unit, match);
  };

  // --- Stories: tray items and the viewer, by account only ---------------
  const storyCover = doc.createElement('div');
  storyCover.setAttribute('data-instahost', '');
  storyCover.setAttribute('data-instahost-control', STORY_NOTE);
  storyCover.setAttribute('role', 'dialog');
  storyCover.setAttribute('aria-modal', 'false');
  storyCover.setAttribute('aria-labelledby', 'instahost-story-note');
  scope.own(storyCover);

  const hideTrayItems = (root: ParentNode) => {
    for (const item of queryWithin(root, STORY_SELECT.trayItem)) {
      if (item.closest('[data-instahost], [role="dialog"]')) continue;
      const owner = trayOwner(item);
      if (owner && accounts.includes(owner)) (item.closest('li') ?? item).setAttribute(FOLD_ATTR, '');
    }
  };

  const updateStoryCover = () => {
    const owner = storyOwnerFromPath(win.location.pathname);
    const path = win.location.pathname;
    if (!storiesOn || !owner || !accounts.includes(owner) || shownStories.has(path)) {
      storyCover.remove();
      return;
    }
    for (const video of Array.from(doc.querySelectorAll('video'))) video.pause();
    if (storyCover.isConnected && storyCover.dataset.path === path) return;
    storyCover.dataset.path = path;
    const title = doc.createElement('p');
    title.id = 'instahost-story-note';
    title.textContent = `Story from @${owner} hidden by your filters`;
    const show = doc.createElement('button');
    show.type = 'button';
    show.textContent = 'Show story';
    show.dataset.action = 'show';
    const skip = doc.createElement('button');
    skip.type = 'button';
    skip.textContent = 'Skip';
    skip.dataset.action = 'skip';
    const row = doc.createElement('div');
    row.append(show, skip);
    storyCover.replaceChildren(title, row);
    doc.body.append(storyCover);
    skip.focus({ preventScroll: true });
  };

  const process = (roots: readonly Element[]) => {
    if (words.length === 0 && accounts.length === 0 && !likeLimits.max && !likeLimits.min) return;
    const includeReels = reelsOn && isReelsRoute(win.location.pathname);
    for (const unit of findUnits(roots, { includeReels })) check(unit);
    if (storiesOn && accounts.length) {
      for (const root of roots) hideTrayItems(root);
      updateStoryCover();
    }
  };

  const recheckAll = () => {
    unfoldAll();
    revealed = new WeakSet();
    shownStories = new Set();
    storyCover.remove();
    if (doc.body) process([doc.body]);
  };

  // "Show": reveal that one post until the lists change. Its clicks stay away from Instagram.
  scope.listen(
    doc,
    'click',
    (event) => {
      const button = (event.target as Element | null)?.closest?.(`${NOTE_SELECTOR} button`);
      if (!button) return;
      event.preventDefault();
      event.stopPropagation();
      const unit = button.closest(NOTE_SELECTOR)?.parentElement;
      if (!unit) return;
      revealed.add(unit);
      unfold(unit);
      unit.querySelector<HTMLElement>('a[href], button, [role="button"]')?.focus({ preventScroll: true });
    },
    { capture: true },
  );

  scope.listen(
    doc,
    'click',
    (event) => {
      const button = (event.target as Element | null)?.closest?.<HTMLElement>(`[data-instahost-control="${STORY_NOTE}"] button`);
      if (!button) return;
      event.preventDefault();
      event.stopPropagation();
      if (button.dataset.action === 'show') {
        shownStories.add(win.location.pathname);
        storyCover.remove();
        return;
      }
      // Skip: Instagram's own Next control, else leave the viewer.
      storyCover.remove();
      const next = doc.querySelector<HTMLElement>(STORY_SELECT.nextControl);
      if (next) (next.closest('button, [role="button"]') as HTMLElement | null ?? next).click();
      else win.history.back();
    },
    { capture: true },
  );
  for (const type of ['pointerdown', 'mousedown', 'keydown'] as const) {
    scope.listen(doc, type, (event) => {
      if ((event.target as Element | null)?.closest?.(`[data-instahost-control="${STORY_NOTE}"]`)) event.stopPropagation();
    }, { capture: true });
  }
  if (storiesOn) {
    scope.add(nav.subscribe(() => updateStoryCover()));
    // The viewer starts the next video by itself; keep it still while covered.
    scope.listen(doc, 'play', (event) => {
      if (storyCover.isConnected && event.target instanceof HTMLVideoElement) event.target.pause();
    }, { capture: true });
  }

  const load = (id: string) => {
    for (const stop of stopWatching) stop();
    const names: ListName[] = ['hiddenWords', 'hiddenAccounts'];
    stopWatching = names.map((name) =>
      watchList(id, name, (items) => {
        if (scope.disposed || id !== profileId) return;
        if (name === 'hiddenWords') words = items;
        else accounts = items;
        recheckAll();
      }),
    );
    void Promise.all(names.map((name) => loadList(id, name))).then(([w, a]) => {
      if (scope.disposed || id !== profileId) return;
      words = w ?? [];
      accounts = a ?? [];
      recheckAll();
    });
  };
  scope.add(() => {
    for (const stop of stopWatching) stop();
  });
  ctx.onState((state) => {
    if (state.profileId === profileId) return;
    profileId = state.profileId;
    load(profileId);
  });

  scope.add(dom.subscribe(process));
  load(profileId);
}

export const contentFiltersModule: FeatureModule = {
  id: CONTENT_FILTERS.id,
  styles: STYLES,
  start: startContentFilters,
};
