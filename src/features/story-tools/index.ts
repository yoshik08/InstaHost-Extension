/**
 * Story tools (FEATURES.md: stories.tools). On /stories/ pages a "Story
 * tools" button sits in the bottom-right corner of the window (the story
 * viewer's own controls are at the top and the reply box at the bottom
 * centre). It opens InstaHost's menu:
 *
 * - Copy story link (links.copy-story): /stories/<name>/<id>/, nothing else;
 * - Download story (dl.stories): the item's files from the media-info endpoint
 *   by the id in the URL; in highlights, whose URL has no item id, the
 *   full-size photo or direct video file the viewer shows.
 */
import type { FeatureContext, FeatureModule } from '../../core/feature';
import { DownloadClient } from '../../core/downloads/client';
import { isAllowedMediaUrl } from '../../core/downloads/protocol';
import { extensionFor, MediaApi, MediaApiError, pageFetch, type MediaFile } from '../../instagram/media-api';
import { STORIES } from '../../instagram/selectors';
import { writeClipboardText } from '../../ui/clipboard';
import { INJECTED_CONTROL_STYLES } from '../../ui/control-styles';
import { createIcon } from '../../ui/icons';
import { PageMenu, type PageMenuItem } from '../../ui/page-menu';
import { DOWNLOADS, STORY_TOOLS } from '../catalog';
import { safePart } from '../downloads';

export const CONTROL_NAME = 'story-tools';
/** How close to its end a video story is paused, seconds. */
export const HOLD_BEFORE_END_S = 0.3;
const CONTROL_SELECTOR = `[data-instahost-control="${CONTROL_NAME}"]`;

export type StoryRef =
  | { kind: 'story'; username: string; pk: string }
  | { kind: 'highlight'; id: string }
  | { kind: 'user'; username: string };

/** What a /stories/ path shows, or null outside stories. */
export function storyFromPath(pathname: string): StoryRef | null {
  const s = pathname.split('/').filter(Boolean);
  if (s[0] !== 'stories' || !s[1]) return null;
  if (s[1] === 'highlights') return s[2] && /^\d{1,25}$/.test(s[2]) ? { kind: 'highlight', id: s[2] } : null;
  if (!/^[A-Za-z0-9._]{1,30}$/.test(s[1])) return null;
  if (s[2] && /^\d{1,25}$/.test(s[2])) return { kind: 'story', username: s[1].toLowerCase(), pk: s[2] };
  return { kind: 'user', username: s[1].toLowerCase() };
}

export function storyLink(ref: StoryRef): string | null {
  if (ref.kind === 'story') return `https://www.instagram.com/stories/${ref.username}/${ref.pk}/`;
  if (ref.kind === 'highlight') return `https://www.instagram.com/stories/highlights/${ref.id}/`;
  return null;
}

/** The largest URL in a srcset. */
export function largestFromSrcset(srcset: string): string | null {
  let best: { url: string; size: number } | null = null;
  for (const part of srcset.split(',')) {
    const [url, descriptor] = part.trim().split(/\s+/);
    if (!url) continue;
    const size = Number.parseFloat(descriptor ?? '0') || 0;
    if (!best || size > best.size) best = { url, size };
  }
  return best?.url ?? null;
}

/** The media the viewer shows, from the page: the largest visible photo or a direct (not blob:) video file. */
export function shownMedia(doc: Document): MediaFile | null {
  let best: { file: MediaFile; area: number } | null = null;
  for (const element of Array.from(doc.querySelectorAll<HTMLImageElement | HTMLVideoElement>(STORIES.media))) {
    if (element.closest('[data-instahost]')) continue;
    const rect = element.getBoundingClientRect();
    const area = rect.width * rect.height;
    let url: string | null = null;
    let kind: MediaFile['kind'] = 'image';
    if (element instanceof HTMLVideoElement) {
      url = element.currentSrc || element.src || element.querySelector('source')?.src || null;
      kind = 'video';
    } else {
      url = largestFromSrcset(element.srcset) ?? element.src;
    }
    if (!url || !isAllowedMediaUrl(url)) continue;
    // A video beats the poster photo under it.
    const score = area + (kind === 'video' ? 1 : 0);
    if (!best || score > best.area) best = { file: { kind, url, width: 0, height: 0, ext: extensionFor(url, kind) }, area: score };
  }
  return best?.file ?? null;
}

// .ih-control in the selector: every feature injects the shared control rules (all: unset)
// in its own stylesheet, and a later copy would win a tie.
const STYLES = `${INJECTED_CONTROL_STYLES}
.ih-control${CONTROL_SELECTOR} {
  position: fixed;
  right: 24px;
  bottom: 24px;
  z-index: 2147483000;
  background: rgba(0, 0, 0, 0.6);
  color: #fff;
  border-radius: 20px;
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.2);
}
${CONTROL_SELECTOR} svg[data-icon='dots'] { display: block; }
`;

const TEXT = {
  label: 'Story tools',
  copied: 'Story link copied',
  copyFailed: "Couldn't copy the link",
  looking: 'Finding the story…',
  downloading: 'Downloading the story…',
  saved: 'Story saved',
  failed: "Couldn't download this story",
  notFound: "This story can't be downloaded here",
  rateLimited: 'Instagram asked to slow down. Try again in a minute',
} as const;

function startStoryTools(ctx: FeatureContext): void {
  const { doc, scope, values, nav } = ctx;
  const copyOn = values[STORY_TOOLS.copyLink] === true;
  const downloadOn = values[STORY_TOOLS.download] === true;
  const mentionsOn = values[STORY_TOOLS.mentions] === true;
  const holdOn = values[STORY_TOOLS.holdAtEnd] === true;
  if (holdOn) {
    // A video story pauses just before its end, so the viewer waits instead of moving on.
    // Photo stories run on Instagram's own timer, which a page cannot hold.
    const held = new WeakSet<HTMLVideoElement>();
    scope.listen(
      doc,
      'timeupdate',
      (event) => {
        const video = event.target;
        if (!(video instanceof HTMLVideoElement) || !storyFromPath(nav.url.pathname)) return;
        if (!Number.isFinite(video.duration) || video.duration <= 0) return;
        if (video.currentTime < 0.5) held.delete(video); // a new story item in a reused element
        if (!held.has(video) && video.duration - video.currentTime <= HOLD_BEFORE_END_S) {
          held.add(video);
          video.pause();
        }
      },
      { capture: true },
    );
  }
  if (!copyOn && !downloadOn && !mentionsOn) return;
  const api = new MediaApi({ fetch: pageFetch() });
  const downloads = new DownloadClient(scope);
  const menu = new PageMenu(doc, scope, 'story-menu');

  const liveRegion = scope.own(doc.createElement('div'));
  liveRegion.setAttribute('data-instahost', '');
  liveRegion.className = 'ih-sr-only';
  liveRegion.setAttribute('role', 'status');
  doc.body.append(liveRegion);
  const tell = (message: string) => {
    liveRegion.textContent = liveRegion.textContent === message ? `${message} ` : message;
    if (menu.isOpen) menu.setStatus(message);
  };

  const button = scope.own(doc.createElement('button'));
  button.type = 'button';
  button.className = 'ih-control';
  button.setAttribute('data-instahost', '');
  button.setAttribute('data-instahost-control', CONTROL_NAME);
  button.setAttribute('aria-haspopup', 'menu');
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-label', TEXT.label);
  button.title = `${TEXT.label} (InstaHost)`;
  button.append(createIcon(doc, 'dots'));

  const current = () => storyFromPath(nav.url.pathname);

  let mentions: { pk: string; users: string[] } | null = null;
  const items = (ref: StoryRef): PageMenuItem[] => {
    const list: PageMenuItem[] = [];
    if (copyOn) list.push({ id: 'copy', label: 'Copy story link', disabled: storyLink(ref) === null });
    if (downloadOn) list.push({ id: 'download', label: 'Download story' });
    if (mentionsOn && ref.kind === 'story' && mentions?.pk === ref.pk) {
      for (const user of mentions.users) list.push({ id: `mention:${user}`, label: `Open @${user}`, detail: 'mentioned' });
    }
    return list;
  };

  /** Load the story's mentions once per item and add them to the open menu. */
  const loadMentions = (ref: StoryRef) => {
    if (!mentionsOn || ref.kind !== 'story' || mentions?.pk === ref.pk) return;
    const pk = ref.pk;
    api.mediaInfoByPk(pk).then(
      (info) => {
        if (scope.disposed) return;
        mentions = { pk, users: info.mentions };
        const now = current();
        if (menu.isOpen && now?.kind === 'story' && now.pk === pk) menu.setItems(items(now));
      },
      () => undefined,
    );
  };

  const filesFor = async (ref: StoryRef): Promise<{ files: MediaFile[]; owner: string; code: string }> => {
    if (ref.kind === 'story') {
      const info = await api.mediaInfoByPk(ref.pk);
      return { files: info.files, owner: info.owner ?? ref.username, code: ref.pk };
    }
    const shown = shownMedia(doc);
    if (!shown) throw new MediaApiError('not-found');
    return { files: [shown], owner: ref.kind === 'user' ? ref.username : `highlight_${ref.id}`, code: String(Date.now()) };
  };

  const download = async (ref: StoryRef) => {
    tell(TEXT.looking);
    let found: Awaited<ReturnType<typeof filesFor>>;
    try {
      found = await filesFor(ref);
    } catch (error) {
      if (scope.disposed) return;
      tell(error instanceof MediaApiError && error.code === 'rate-limited' ? TEXT.rateLimited : error instanceof MediaApiError && error.code === 'not-found' ? TEXT.notFound : TEXT.failed);
      return;
    }
    if (scope.disposed) return;
    const inFolder = ctx.state().values[DOWNLOADS.folder] !== false;
    const many = found.files.length > 1;
    const files = found.files.map((file, index) => {
      const name = `${safePart(found.owner)}_story_${safePart(found.code)}${many ? `_${index + 1}` : ''}.${safePart(file.ext)}`;
      return { url: file.url, filename: inFolder ? `InstaHost/${name}` : name };
    });
    tell(TEXT.downloading);
    downloads.start('story', files, (end) => {
      if (!scope.disposed) tell(end.state === 'complete' ? TEXT.saved : TEXT.failed);
    });
  };

  const choose = async (id: string) => {
    const ref = current();
    if (!ref) return;
    if (id === 'copy') {
      const link = storyLink(ref);
      if (!link) return;
      const ok = await writeClipboardText(link, doc);
      if (!scope.disposed) tell(ok ? TEXT.copied : TEXT.copyFailed);
      if (ok) scope.timeout(() => menu.close(true), 700);
    } else if (id === 'download') {
      void download(ref);
    } else if (id.startsWith('mention:')) {
      const user = id.slice('mention:'.length);
      if (/^[a-z0-9._]{1,30}$/.test(user)) doc.defaultView?.location.assign(`/${user}/`);
    }
  };

  scope.listen(
    doc,
    'click',
    (event) => {
      if (!(event.target as Element | null)?.closest?.(CONTROL_SELECTOR)) return;
      event.preventDefault();
      event.stopPropagation();
      const ref = current();
      if (!ref) return;
      if (menu.opener === button) menu.close(true);
      else {
        menu.open(button, TEXT.label, items(ref), (id) => void choose(id));
        loadMentions(ref);
      }
    },
    { capture: true },
  );
  // Instagram's story viewer pauses on pointer down and skips on arrow keys; not on our button.
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'keydown', 'keyup'] as const) {
    scope.listen(
      doc,
      type,
      (event) => {
        if ((event.target as Element | null)?.closest?.(CONTROL_SELECTOR)) event.stopPropagation();
      },
      { capture: true },
    );
  }

  const update = () => {
    const ref = current();
    if (ref && !button.isConnected) doc.body.append(button);
    if (!ref) {
      button.remove();
      menu.close(false);
    }
  };
  scope.add(nav.subscribe(update));
  update();
}

export const storyToolsModule: FeatureModule = {
  id: STORY_TOOLS.id,
  styles: STYLES,
  detect: ({ doc }) => (doc.body ? null : 'The page has no document body yet.'),
  start: startStoryTools,
};
