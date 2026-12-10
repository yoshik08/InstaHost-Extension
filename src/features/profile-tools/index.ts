/**
 * Profile tools (FEATURES.md: profile.tools). On profile pages:
 *
 * - Profile menu (profile.copy-info, dl.profile-picture): a button after the
 *   username opens an InstaHost menu to copy the username, link, name, bio or
 *   all of them, and to download the full-size profile picture. Name, bio and
 *   picture come from one web_profile_info request, made when the menu opens
 *   so the copy itself stays inside the click.
 * - Exact counts (profile.full-counts): an abbreviated count whose title holds
 *   the exact number shows that number, by attribute and stylesheet only, so
 *   Instagram's own nodes are never rewritten.
 * - Visit history (profile.visit-history): each navigation to a profile is
 *   counted for the confirmed account (src/features/profile-tools/visits.ts).
 */
import { browser } from 'wxt/browser';
import { storage } from 'wxt/utils/storage';
import type { FeatureContext, FeatureModule } from '../../core/feature';
import { DownloadClient } from '../../core/downloads/client';
import { OPEN_DASHBOARD } from '../../core/messages';
import { isAllowedMediaUrl } from '../../core/downloads/protocol';
import { ScanError, sleep } from '../../instagram/friendships';
import { extensionFor, MediaApi, MediaApiError, pageFetch, type ProfileInfo } from '../../instagram/media-api';
import { MAX_POSTS, scanUserFeed } from '../../instagram/user-feed';
import { queryWithin } from '../../instagram/query';
import { PROFILE, RESERVED_ROOT_PATHS } from '../../instagram/selectors';
import { writeClipboardText } from '../../ui/clipboard';
import { INJECTED_CONTROL_STYLES } from '../../ui/control-styles';
import { createIcon } from '../../ui/icons';
import { ImageViewer } from '../../ui/image-viewer';
import { PageMenu, type PageMenuItem } from '../../ui/page-menu';
import { DOWNLOADS, PROFILE_TOOLS } from '../catalog';
import { filenamesFor, safePart } from '../downloads';
import { largestFromSrcset } from '../story-tools';
import { GRID_STYLES, GridStats } from './grid-stats';
import { recordVisit } from './visits';
import { loadNotes, notesKey, type NoteBook } from './notes';

export const MENU_CONTROL = 'profile-menu';
export const FULL_COUNT_ATTR = 'data-instahost-full-count';
export const FOLLOWS_YOU = 'follows-you';
export const NOTE_CONTROL = 'profile-note';
const NOTE_SELECTOR = `[data-instahost-control="${NOTE_CONTROL}"]`;
const NOTE_STYLES = `
:host { display: block; margin-top: 8px; max-width: 100%; }
.note { display: inline-block; max-width: 100%; padding: 6px 10px; border-radius: 10px; background: rgba(143, 137, 255, 0.12);
  box-shadow: inset 0 0 0 1px rgba(143, 137, 255, 0.45); color: inherit;
  font: 400 13px/1.4 system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; white-space: pre-wrap; overflow-wrap: anywhere; }
strong { font-weight: 600; }
`;
const FOLLOWS_SELECTOR = `[data-instahost-control="${FOLLOWS_YOU}"]`;
const CONTROL_SELECTOR = `[data-instahost-control="${MENU_CONTROL}"]`;
const USERNAME = /^[A-Za-z0-9._]{1,30}$/;

/** The profile a path shows (`/name/`, `/name/reels/`), lower-case, or null. */
export function profileFromPath(pathname: string): string | null {
  const segments = pathname.split('/').filter(Boolean);
  const name = segments[0];
  if (!name || !USERNAME.test(name) || RESERVED_ROOT_PATHS.has(name.toLowerCase())) return null;
  if (segments.length > 2) return null;
  if (segments.length === 2 && !(PROFILE.profileTabs as readonly string[]).includes(segments[1]!)) return null;
  return name.toLowerCase();
}

/** Where a header control goes: after the innermost element showing the username, outside any link around it. */
export function usernameElement(header: Element, username: string): Element | null {
  let found: Element | null = null;
  for (const element of Array.from(header.querySelectorAll(PROFILE.usernameCandidates))) {
    if (element.closest('[data-instahost]') || element.childElementCount > 1) continue;
    if (element.textContent?.trim().toLowerCase() !== username) continue;
    if (!found || found.contains(element)) found = element;
  }
  return found?.closest('a') ?? found;
}

export function formatCount(value: number | null): string {
  return value === null ? '' : value.toLocaleString('en-US');
}

/** The "copy all" text: name and username, link, bio, counts. */
export function allInfoText(info: ProfileInfo): string {
  const lines = [info.fullName ? `${info.fullName} (@${info.username})` : `@${info.username}`, profileUrl(info.username)];
  if (info.biography) lines.push(info.biography);
  const counts = [
    info.posts !== null ? `${formatCount(info.posts)} posts` : '',
    info.followers !== null ? `${formatCount(info.followers)} followers` : '',
    info.following !== null ? `${formatCount(info.following)} following` : '',
  ].filter(Boolean);
  if (counts.length) lines.push(counts.join(' · '));
  return lines.join('\n');
}

export function profileUrl(username: string): string {
  return `https://www.instagram.com/${username}/`;
}

const STYLES = `${INJECTED_CONTROL_STYLES}
${GRID_STYLES}
${CONTROL_SELECTOR} svg[data-icon='sliders'] { display: block; }
[${FULL_COUNT_ATTR}] { font-size: 0 !important; }
[${FULL_COUNT_ATTR}] > * { display: none !important; }
[${FULL_COUNT_ATTR}]::before { content: attr(title); font-size: var(--ih-count-size, inherit); }
${FOLLOWS_SELECTOR} {
  display: inline-flex;
  align-items: center;
  height: 22px;
  padding: 0 8px;
  margin: 0 8px;
  border-radius: 6px;
  background: color-mix(in srgb, currentColor 12%, transparent);
  color: inherit;
  font: 600 12px/22px system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  vertical-align: middle;
}
`;

const MENU_TEXT = {
  title: (username: string) => `@${username}`,
  copied: (what: string) => `${what} copied`,
  copyFailed: "Couldn't copy",
  loading: 'Loading…',
  unavailable: 'Not available',
  downloading: 'Downloading profile picture…',
  downloaded: 'Profile picture saved',
  downloadFailed: "Couldn't download the profile picture",
} as const;

function startProfileTools(ctx: FeatureContext): void {
  const { doc, win, scope, values, dom, nav, account } = ctx;
  const menuOn = values[PROFILE_TOOLS.menu] === true;
  const countsOn = values[PROFILE_TOOLS.fullCounts] === true;
  const historyOn = values[PROFILE_TOOLS.visitHistory] === true && account !== null;
  const followsOn = values[PROFILE_TOOLS.followsYou] === true && account !== null;
  const bulkOn = values[PROFILE_TOOLS.bulk] === true;
  const notesOn = values[PROFILE_TOOLS.notes] === true && account !== null;
  const api = new MediaApi({ fetch: pageFetch() });
  const grid = values[PROFILE_TOOLS.gridStats] === true ? new GridStats(doc, scope, api, pageFetch()) : null;
  let profile = profileFromPath(win.location.pathname);

  const liveRegion = scope.own(doc.createElement('div'));
  liveRegion.setAttribute('data-instahost', '');
  liveRegion.className = 'ih-sr-only';
  liveRegion.setAttribute('role', 'status');
  liveRegion.setAttribute('aria-live', 'polite');
  doc.body.append(liveRegion);
  const announce = (message: string) => {
    liveRegion.textContent = liveRegion.textContent === message ? `${message} ` : message;
  };

  // --- Exact counts -------------------------------------------------------
  const markCounts = (root: ParentNode) => {
    for (const element of queryWithin<HTMLElement>(root, PROFILE.titled)) {
      if (element.hasAttribute(FULL_COUNT_ATTR) || element.closest('[data-instahost]')) continue;
      const title = element.getAttribute('title')?.trim() ?? '';
      const shown = element.textContent?.trim() ?? '';
      if (!PROFILE.exactCount.test(title) || shown === title || !/^[\d.,]+\s?[KMB万億]?$/i.test(shown)) continue;
      element.style.setProperty('--ih-count-size', win.getComputedStyle(element).fontSize || 'inherit');
      element.setAttribute(FULL_COUNT_ATTR, '');
    }
  };
  if (countsOn) {
    scope.add(() => {
      for (const element of Array.from(doc.querySelectorAll<HTMLElement>(`[${FULL_COUNT_ATTR}]`))) {
        element.removeAttribute(FULL_COUNT_ATTR);
        element.style.removeProperty('--ih-count-size');
      }
    });
  }

  // --- Profile menu -------------------------------------------------------
  const menu = menuOn ? new PageMenu(doc, scope, 'profile-menu') : null;
  /** Created on first use: most visits never open the picture. */
  let viewer: ImageViewer | null = null;
  let info: ProfileInfo | null = null;
  let infoError = false;
  const downloads = menuOn ? new DownloadClient(scope) : null;

  const findHeader = () => doc.querySelector(PROFILE.header);


  const ensureButton = () => {
    if (!menuOn || !profile) return;
    const header = findHeader();
    if (!header || header.querySelector(CONTROL_SELECTOR)) return;
    const button = doc.createElement('button');
    button.type = 'button';
    button.className = 'ih-control';
    button.setAttribute('data-instahost', '');
    button.setAttribute('data-instahost-control', MENU_CONTROL);
    button.setAttribute('aria-haspopup', 'menu');
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-label', 'Profile tools');
    button.title = 'Profile tools (InstaHost)';
    button.append(createIcon(doc, 'sliders', 22));
    const name = usernameElement(header, profile);
    if (name) name.after(button);
    else header.append(button);
  };

  const removeButtons = () => {
    for (const button of Array.from(doc.querySelectorAll(CONTROL_SELECTOR))) button.remove();
  };
  scope.add(removeButtons);

  const menuItems = (username: string): PageMenuItem[] => {
    const pending = info === null && !infoError;
    const loaded = info?.username === username ? info : null;
    const detail = (value: string | undefined) => (pending ? MENU_TEXT.loading : value || MENU_TEXT.unavailable);
    return [
      { id: 'username', label: 'Copy username', detail: `@${username}` },
      { id: 'link', label: 'Copy profile link', detail: `instagram.com/${username}` },
      { id: 'name', label: 'Copy name', detail: detail(loaded?.fullName), disabled: !loaded?.fullName },
      { id: 'bio', label: 'Copy bio', detail: detail(loaded?.biography.split('\n')[0]), disabled: !loaded?.biography },
      { id: 'all', label: 'Copy all info', disabled: !loaded },
      ...(notesOn ? [{ id: 'note', label: notes[username] ? 'Edit your note' : 'Add a private note', detail: 'in InstaHost' }] : []),
      { id: 'view-picture', label: 'View profile picture', detail: pending ? MENU_TEXT.loading : undefined, disabled: !loaded?.picture },
      { id: 'picture', label: 'Download profile picture', detail: pending ? MENU_TEXT.loading : undefined, disabled: !loaded?.picture },
      ...(bulkOn ? bulkItems(loaded) : []),
    ];
  };

  // --- Highlight covers and bulk post downloads ---------------------------
  let bulk: { controller: AbortController; total: number; settled: number; failed: number } | null = null;
  const bulkItems = (loaded: ProfileInfo | null): PageMenuItem[] => {
    const covers = highlightCovers();
    const items: PageMenuItem[] = [
      { id: 'covers', label: 'Download highlight covers', detail: covers.length ? String(covers.length) : 'None here', disabled: covers.length === 0 },
    ];
    if (bulk) return [...items, { id: 'bulk-stop', label: 'Stop downloading posts' }];
    const none = !loaded?.id;
    return [
      ...items,
      { id: 'bulk-12', label: 'Download the last 12 posts', disabled: none },
      { id: 'bulk-50', label: 'Download the last 50 posts', disabled: none },
      { id: 'bulk-all', label: `Download all posts (up to ${MAX_POSTS})`, disabled: none },
      { id: 'bulk-tagged', label: 'Download the last 50 tagged posts', disabled: none },
    ];
  };

  const highlightCovers = (): string[] => {
    const urls: string[] = [];
    for (const img of Array.from(doc.querySelectorAll<HTMLImageElement>(PROFILE.highlightCover))) {
      const url = largestFromSrcset(img.srcset ?? '') ?? img.src;
      if (url && isAllowedMediaUrl(url) && !urls.includes(url)) urls.push(url);
    }
    return urls.slice(0, 20);
  };

  const folder = (name: string) => (ctx.state().values[DOWNLOADS.folder] !== false ? `InstaHost/${name}` : name);

  const downloadCovers = (username: string) => {
    const urls = highlightCovers();
    if (!urls.length || !downloads || !menu) return;
    const files = urls.map((url, index) => ({ url, filename: folder(`${safePart(username)}_highlight_cover_${index + 1}.${safePart(extensionFor(url, 'image'))}`) }));
    menu.setStatus(MENU_TEXT.downloading.replace('profile picture', 'highlight covers'));
    downloads.start('covers', files, (end) => {
      if (scope.disposed) return;
      const text = end.state === 'complete' ? `${end.total} highlight covers saved` : "Couldn't download the highlight covers";
      announce(text);
      if (menu.isOpen) menu.setStatus(text);
    });
  };

  const tellBulk = (text: string) => {
    announce(text);
    if (menu?.isOpen) menu.setStatus(text);
  };

  const downloadPosts = async (username: string, limit: number, source: 'posts' | 'tagged' = 'posts') => {
    if (bulk || !info?.id || !downloads) return;
    const controller = new AbortController();
    const state = { controller, total: 0, settled: 0, failed: 0 };
    bulk = state;
    scope.add(() => controller.abort());
    if (menu?.isOpen) menu.setItems(menuItems(username));
    tellBulk('Reading posts…');
    try {
      const posts = await scanUserFeed({
        fetch: pageFetch(),
        userId: info.id,
        limit,
        source,
        signal: controller.signal,
        sleep,
        onProgress: (count) => tellBulk(`Reading posts… ${count}`),
      });
      if (controller.signal.aborted) throw new ScanError('cancelled');
      state.total = posts.length;
      if (posts.length === 0) {
        bulk = null;
        tellBulk('No posts to download');
        return;
      }
      tellBulk(`Downloading ${posts.length} posts…`);
      const inFolder = ctx.state().values[DOWNLOADS.folder] !== false;
      for (const post of posts) {
        if (controller.signal.aborted) break;
        const names = filenamesFor({ ...post, owner: post.owner ?? username }, inFolder, Number(ctx.state().values[DOWNLOADS.naming] ?? 0));
        const jobId = downloads.start(
          'bulk',
          post.files.map((file, index) => ({ url: file.url, filename: names[index]! })),
          (end) => {
            state.settled++;
            if (end.state !== 'complete') state.failed++;
            if (scope.disposed) return;
            if (state.settled === state.total || (controller.signal.aborted && state.settled >= state.total)) {
              bulk = null;
              tellBulk(state.failed ? `${state.total - state.failed} of ${state.total} posts saved` : `${state.total} posts saved`);
              if (menu?.isOpen && profile) menu.setItems(menuItems(profile));
            } else {
              tellBulk(`Downloading posts… ${state.settled} of ${state.total}`);
            }
          },
        );
        controller.signal.addEventListener('abort', () => downloads.cancel(jobId), { once: true });
      }
    } catch (error) {
      bulk = null;
      if (scope.disposed) return;
      const code = error instanceof ScanError ? error.code : 'unexpected';
      tellBulk(code === 'cancelled' ? 'Stopped' : code === 'rate-limited' ? 'Instagram asked to slow down, so InstaHost stopped' : "Couldn't read this profile's posts");
      if (menu?.isOpen && profile) menu.setItems(menuItems(profile));
    }
  };

  const choose = async (username: string, id: string) => {
    if (!menu) return;
    if (id === 'note') {
      menu.close(false);
      void browser.runtime.sendMessage({ type: OPEN_DASHBOARD, section: 'notes', user: username }).catch(() => ctx.warn('profile tools: dashboard not opened'));
      return;
    }
    if (id === 'view-picture') {
      const url = info?.username === username ? info.picture?.url : undefined;
      if (!url || !isAllowedMediaUrl(url)) return;
      viewer ??= new ImageViewer(doc, scope);
      menu.close(false);
      viewer.open({ url, label: `@${username}'s profile picture` }, doc.querySelector<HTMLElement>(CONTROL_SELECTOR));
      return;
    }
    if (id === 'picture') {
      downloadPicture(username);
      return;
    }
    if (id === 'covers') {
      downloadCovers(username);
      return;
    }
    if (id === 'bulk-stop') {
      bulk?.controller.abort();
      bulk = null;
      tellBulk('Stopped');
      menu.setItems(menuItems(username));
      return;
    }
    if (id.startsWith('bulk-')) {
      if (id === 'bulk-tagged') void downloadPosts(username, 50, 'tagged');
      else void downloadPosts(username, id === 'bulk-12' ? 12 : id === 'bulk-50' ? 50 : MAX_POSTS);
      return;
    }
    const texts: Record<string, [string, string | undefined]> = {
      username: ['Username', username],
      link: ['Profile link', profileUrl(username)],
      name: ['Name', info?.fullName],
      bio: ['Bio', info?.biography],
      all: ['Profile info', info ? allInfoText(info) : undefined],
    };
    const [what, text] = texts[id] ?? ['', undefined];
    if (!text) return;
    const copied = await writeClipboardText(text, doc);
    if (scope.disposed) return;
    const message = copied ? MENU_TEXT.copied(what) : MENU_TEXT.copyFailed;
    announce(message);
    menu.setStatus(message);
    if (copied) scope.timeout(() => menu.close(true), 700);
  };

  const downloadPicture = (username: string) => {
    const picture = info?.picture;
    if (!picture || !menu || !downloads) return;
    const inFolder = ctx.state().values[DOWNLOADS.folder] !== false;
    const name = `${safePart(username)}_profile_picture.${safePart(picture.ext)}`;
    menu.setStatus(MENU_TEXT.downloading);
    announce(MENU_TEXT.downloading);
    downloads.start('pp', [{ url: picture.url, filename: inFolder ? `InstaHost/${name}` : name }], (end) => {
      if (scope.disposed) return;
      const text = end.state === 'complete' ? MENU_TEXT.downloaded : MENU_TEXT.downloadFailed;
      announce(text);
      if (menu.isOpen) menu.setStatus(text);
    });
  };

  const openMenu = (button: HTMLElement) => {
    if (!menu || !profile) return;
    const username = profile;
    if (info?.username !== username) {
      info = null;
      infoError = false;
    }
    const select = (id: string) => void choose(username, id);
    menu.open(button, MENU_TEXT.title(username), menuItems(username), select);
    if (info) return;
    api.profileInfo(username).then(
      (loaded) => {
        if (scope.disposed || profile !== username) return;
        info = loaded;
        if (menu.isOpen) menu.setItems(menuItems(username));
      },
      (error: unknown) => {
        if (scope.disposed || profile !== username) return;
        infoError = true;
        if (error instanceof MediaApiError && error.code === 'rate-limited') ctx.warn('profile tools: rate limited by Instagram');
        if (menu.isOpen) menu.setItems(menuItems(username));
      },
    );
  };

  if (menuOn) {
    scope.listen(
      doc,
      'click',
      (event) => {
        const button = (event.target as Element | null)?.closest?.<HTMLElement>(CONTROL_SELECTOR);
        if (!button) return;
        event.preventDefault();
        event.stopPropagation();
        if (menu?.opener === button) menu.close(true);
        else openMenu(button);
      },
      { capture: true },
    );
  }

  // --- Navigation, rendering and history ------------------------------------
  const visit = () => {
    if (!historyOn || !account || !profile || profile === account) return;
    void recordVisit(account, profile).catch(() => ctx.warn('profile tools: visit not saved'));
  };

  // --- Follows you -----------------------------------------------------
  let followsFor: string | null = null;
  const removeBadges = () => {
    for (const badge of Array.from(doc.querySelectorAll(FOLLOWS_SELECTOR))) badge.remove();
  };
  scope.add(removeBadges);
  const placeBadge = (username: string) => {
    const header = findHeader();
    if (!header || header.querySelector(FOLLOWS_SELECTOR)) return;
    const badge = doc.createElement('span');
    badge.setAttribute('data-instahost', '');
    badge.setAttribute('data-instahost-control', FOLLOWS_YOU);
    badge.textContent = 'Follows you';
    const name = usernameElement(header, username);
    if (name) name.after(badge);
    else header.prepend(badge);
  };
  const checkFollows = () => {
    if (!followsOn || !profile || profile === account) return;
    const username = profile;
    if (followsFor === username) {
      if (info?.username === username && info.followsViewer) placeBadge(username);
      return;
    }
    followsFor = username;
    api.profileInfo(username).then(
      (loaded) => {
        if (scope.disposed || profile !== username) return;
        info ??= loaded;
        if (loaded.followsViewer) placeBadge(username);
      },
      () => undefined,
    );
  };

  // --- Private notes -------------------------------------------------------
  let notes: NoteBook = {};
  const removeNoteChips = () => {
    for (const chip of Array.from(doc.querySelectorAll(NOTE_SELECTOR))) chip.remove();
  };
  scope.add(removeNoteChips);
  /** The note about this profile, beside the username, in a closed shadow root Instagram's scripts cannot read. */
  const renderNote = () => {
    const existing = doc.querySelector<HTMLElement>(NOTE_SELECTOR);
    const note = notesOn && profile ? notes[profile] : undefined;
    if (!note || !profile) {
      existing?.remove();
      return;
    }
    if (existing?.dataset.username === profile && existing.dataset.updated === String(note.updatedAt)) return;
    existing?.remove();
    const header = findHeader();
    if (!header) return;
    const host = doc.createElement('span');
    host.setAttribute('data-instahost', '');
    host.setAttribute('data-instahost-control', NOTE_CONTROL);
    host.dataset.username = profile;
    host.dataset.updated = String(note.updatedAt);
    const root = host.attachShadow({ mode: 'closed' });
    const style = doc.createElement('style');
    style.textContent = NOTE_STYLES;
    const box = doc.createElement('span');
    box.className = 'note';
    const label = doc.createElement('strong');
    label.textContent = 'Your note: ';
    const text = doc.createElement('span');
    text.textContent = note.text;
    box.append(label, text);
    root.append(style, box);
    const after = header.querySelector(`[data-instahost-control="${MENU_CONTROL}"]`) ?? usernameElement(header, profile);
    if (after?.parentElement) after.parentElement.insertBefore(host, after.nextSibling);
    else header.append(host);
  };
  if (notesOn && account) {
    void loadNotes(account).then((book) => {
      if (scope.disposed) return;
      notes = book;
      renderNote();
    });
    scope.add(
      storage.watch<unknown>(notesKey(account), () =>
        void loadNotes(account).then((book) => {
          if (scope.disposed) return;
          notes = book;
          renderNote();
          if (menu?.isOpen && profile) menu.setItems(menuItems(profile));
        }),
      ),
    );
  }

  const refresh = (roots: readonly Element[]) => {
    grid?.setProfile(profile);
    if (!profile) return;
    ensureButton();
    renderNote();
    checkFollows();
    grid?.refresh();
    if (countsOn) {
      const header = findHeader();
      if (header) markCounts(header);
      else for (const root of roots) markCounts(root);
    }
  };

  scope.add(
    nav.subscribe((url, previous) => {
      const next = profileFromPath(url.pathname);
      const before = profileFromPath(previous.pathname);
      if (next !== profile) {
        removeButtons();
        removeBadges();
        removeNoteChips();
        followsFor = null;
        menu?.close(false);
        info = null;
        infoError = false;
      }
      profile = next;
      if (next && next !== before) visit();
      if (doc.body) refresh([doc.body]);
    }),
  );
  scope.add(dom.subscribe(refresh));
  visit();
  if (doc.body) refresh([doc.body]);
}

export const profileToolsModule: FeatureModule = {
  id: PROFILE_TOOLS.id,
  styles: STYLES,
  detect: ({ doc }) => (doc.body ? null : 'The page has no document body yet.'),
  start: startProfileTools,
};
