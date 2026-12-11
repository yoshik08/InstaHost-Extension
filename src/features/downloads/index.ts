/**
 * Downloads (FEATURES.md: dl.posts). A download button beside the Share
 * icon of posts and reels opens a menu for a local download or Gallery save.
 * Choosing a destination looks the post up with Instagram's
 * own media-info endpoint (src/instagram/media-api.ts), names each file, and
 * hands the job to the background download manager (src/core/downloads),
 * which saves the files and reports progress back here. A second click while
 * it works cancels the job.
 *
 * With "Remember what I downloaded" each saved post is recorded for the
 * confirmed account only, and its button shows that it was saved before.
 */
import { browser } from 'wxt/browser';
import type { FeatureContext, FeatureModule } from '../../core/feature';
import {
  DOWNLOAD_CANCEL,
  DOWNLOAD_START,
  SAVE_TO_GALLERY,
  isAllowedMediaUrl,
  isDownloadUpdate,
  type DownloadCancel,
  type DownloadStart,
  type DownloadUpdate,
  type GallerySaveError,
  type GallerySaveRequest,
  type GallerySaveResult,
  type JobError,
} from '../../core/downloads/protocol';
import { DownloadClient } from '../../core/downloads/client';
import { applyRail, findActionRow, findUnits, isRailColumn, isReelsRoute, resolveMediaRef, unitForControl, type MediaUnit } from '../../instagram/media';
import { extensionFor, MediaApi, MediaApiError, pageFetch, type ApiErrorCode, type MediaInfo } from '../../instagram/media-api';
import { INJECTED_CONTROL_STYLES } from '../../ui/control-styles';
import { createIcon } from '../../ui/icons';
import { PageMenu } from '../../ui/page-menu';
import { DOWNLOADS } from '../catalog';
import { addRecord, loadHistory } from './history';

export const CONTROL_NAME = 'download';
export const DOWNLOAD_MENU = 'download-menu';
export const VOICE_NAME = 'voice-download';
const VOICE_SELECTOR = `[data-instahost-control="${VOICE_NAME}"]`;
const CONTROL_SELECTOR = `[data-instahost-control="${CONTROL_NAME}"]`;
const FEATURE_SELECTOR = `[data-instahost-feature="${DOWNLOADS.id}"]`;
const RESET_AFTER_MS = 2400;

export const DOWNLOAD_MESSAGES = {
  label: 'Download',
  savedBefore: 'Downloaded before. Download again',
  looking: 'Finding the files…',
  progress: (done: number, total: number) => (total > 1 ? `Downloading ${done} of ${total}. Click to cancel` : 'Downloading. Click to cancel'),
  saved: (total: number) => (total > 1 ? `${total} files saved` : 'Saved'),
  cancelled: 'Download cancelled',
  notFound: "Couldn't find this post",
  api: {
    'rate-limited': 'Instagram asked to slow down. Try again in a minute',
    'not-found': "This post isn't available to download",
    unavailable: "Instagram hasn't loaded this post's files yet. Open the post or scroll to it, then try again",
    'not-signed-in': 'Sign in to Instagram to download',
    network: "Couldn't reach Instagram. Check your connection",
    unexpected: "Couldn't read this post's files",
  } satisfies Record<ApiErrorCode, string>,
  job: {
    expired: 'The file link expired. Click to try again',
    network: 'Download failed after retrying. Click to try again',
    disk: "Couldn't save the file. Check your downloads folder",
    refused: 'The browser refused the download',
    cancelled: 'Download cancelled',
  } satisfies Record<JobError, string>,
  partial: (done: number, total: number) => `Saved ${done} of ${total} files. Click to try again`,
  unavailable: 'Downloads need InstaHost to be reloaded. Reload this tab',
  audioLabel: 'Download audio',
  noAudio: 'This reel has no separate audio track',
  audioSaved: 'Audio saved',
  voiceLabel: 'Download voice message',
  voiceSaved: 'Voice message saved',
  voiceFailed: "Couldn't download the voice message",
  gallerySaving: 'Saving to Gallery…',
  gallerySaved: (count: number) => count > 1 ? `${count} files saved to Gallery` : 'Saved to Gallery',
  gallery: {
    unavailable: 'Gallery is unavailable for this account',
    busy: 'A Gallery save is already in progress',
    full: 'This account’s Gallery is full',
    size: 'This file is too large for Gallery',
    type: 'Gallery couldn’t read this media format',
    network: 'Couldn’t retrieve the media for Gallery. Try again',
    disk: 'Couldn’t save to Gallery. Check browser storage',
    expired: 'The media link expired. Try again',
  } satisfies Record<GallerySaveError, string>,
} as const;

type ControlState = 'idle' | 'working' | 'saved' | 'error';

/** Keep only characters every file system accepts. */
export function safePart(text: string): string {
  return text.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^[._]+/, '').slice(0, 60) || 'instagram';
}

/** Relative file paths for each of a post's files. */
/** File naming patterns (the `downloads.naming` choice). */
export const NAMING = {
  ownerCode: 0,
  dateOwnerCode: 1,
  ownerFolder: 2,
  code: 3,
} as const;

/** Local "2026-12-08" for a post's time, or today. */
function dayOf(takenAt: number | null | undefined): string {
  const d = takenAt ? new Date(takenAt * 1000) : new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function filenamesFor(info: MediaInfo, inFolder: boolean, naming: number = NAMING.ownerCode): string[] {
  const owner = safePart(info.owner ?? 'instagram');
  const code = safePart(info.shortcode);
  const date = dayOf(info.stats?.takenAt);
  return info.files.map((file, index) => {
    const suffix = info.files.length > 1 ? `_${index + 1}` : '';
    const ext = safePart(file.ext);
    let name: string;
    if (naming === NAMING.dateOwnerCode) name = `${date}_${owner}_${code}${suffix}.${ext}`;
    else if (naming === NAMING.ownerFolder) name = `${owner}/${date}_${code}${suffix}.${ext}`;
    else if (naming === NAMING.code) name = `${code}${suffix}.${ext}`;
    else name = `${owner}_${code}${suffix}.${ext}`;
    return inFolder ? `InstaHost/${name}` : name;
  });
}

/** The audio file's path: in the author's folder under the folder-per-account pattern. */
export function audioFilename(info: MediaInfo, inFolder: boolean, naming: number = NAMING.ownerCode): string {
  const owner = safePart(info.owner ?? 'instagram');
  const code = safePart(info.shortcode);
  const name = naming === NAMING.ownerFolder ? `${owner}/${code}_audio.m4a` : `${owner}_${code}_audio.m4a`;
  return inFolder ? `InstaHost/${name}` : name;
}

const STYLES = `${INJECTED_CONTROL_STYLES}
${CONTROL_SELECTOR}[data-state='idle'] svg[data-icon='download'],
${VOICE_SELECTOR}[data-state='idle'] svg[data-icon='download'],
${VOICE_SELECTOR}[data-state='saved'] svg[data-icon='check'],
${VOICE_SELECTOR}[data-state='error'] svg[data-icon='error'],
${CONTROL_SELECTOR}[data-state='idle'] svg[data-icon='music'],
${CONTROL_SELECTOR}[data-state='saved'] svg[data-icon='check'],
${CONTROL_SELECTOR}[data-state='error'] svg[data-icon='error'] { display: block; }
${CONTROL_SELECTOR} .ih-progress { display: none; }
${CONTROL_SELECTOR}[data-state='working'] .ih-progress,
${VOICE_SELECTOR}[data-state='working'] .ih-progress {
  display: block;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  border: 2px solid currentColor;
  border-right-color: transparent;
  animation: ih-spin 800ms linear infinite;
}
${CONTROL_SELECTOR} .ih-count { font-variant-numeric: tabular-nums; }
${CONTROL_SELECTOR} .ih-count:empty { display: none; }
${CONTROL_SELECTOR}[data-saved-before][data-state='idle'] svg[data-icon='download'] { opacity: 0.55; }
@keyframes ih-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) {
  ${CONTROL_SELECTOR}[data-state='working'] .ih-progress,
${VOICE_SELECTOR}[data-state='working'] .ih-progress { animation: none; border-right-color: currentColor; opacity: 0.6; }
}
`;

function markOwned(element: Element): void {
  element.setAttribute('data-instahost', '');
  element.setAttribute('data-instahost-feature', DOWNLOADS.id);
}

interface Job {
  audio: boolean;
  id: string;
  shortcode: string;
  owner: string | null;
  control: HTMLElement;
}

function startDownloads(ctx: FeatureContext): void {
  const { doc, win, scope, values, dom, account } = ctx;
  const showInPosts = values[DOWNLOADS.inPosts] === true;
  const showInReels = values[DOWNLOADS.inReels] === true;
  const inFolder = values[DOWNLOADS.folder] === true;
  const naming = Number(values[DOWNLOADS.naming] ?? NAMING.ownerCode);
  const keepHistory = values[DOWNLOADS.history] === true && account !== null;
  const audioOn = values[DOWNLOADS.audio] === true;
  const voiceOn = values[DOWNLOADS.voice] === true;
  const voiceClient = voiceOn ? new DownloadClient(scope) : null;
  const menu = new PageMenu(doc, scope, DOWNLOAD_MENU);
  const MAIN_SELECTOR = `${CONTROL_SELECTOR}:not([data-kind="audio"])`;
  const AUDIO_SELECTOR = `${CONTROL_SELECTOR}[data-kind="audio"]`;
  const api = new MediaApi({ fetch: pageFetch() });
  const jobs = new Map<string, Job>();
  const saved = new Set<string>();
  const resetTimers = new WeakMap<Element, ReturnType<typeof setTimeout> | undefined>();

  const liveRegion = scope.own(doc.createElement('div'));
  markOwned(liveRegion);
  liveRegion.className = 'ih-sr-only';
  liveRegion.setAttribute('role', 'status');
  liveRegion.setAttribute('aria-live', 'polite');
  doc.body.append(liveRegion);
  const announce = (message: string) => {
    liveRegion.textContent = liveRegion.textContent === message ? `${message} ` : message;
  };

  scope.add(() => {
    for (const node of Array.from(doc.querySelectorAll(FEATURE_SELECTOR))) node.remove();
  });

  const setState = (control: HTMLElement, state: ControlState, label: string, count = '') => {
    scope.clearTimeout(resetTimers.get(control));
    control.setAttribute('data-state', state);
    control.setAttribute('aria-label', label);
    control.title = label;
    if (state === 'working') control.setAttribute('aria-busy', 'true');
    else control.removeAttribute('aria-busy');
    const counter = control.querySelector('.ih-count');
    if (counter) counter.textContent = count;
  };

  const idleLabel = (control: HTMLElement) =>
    control.getAttribute('data-kind') === 'audio'
      ? DOWNLOAD_MESSAGES.audioLabel
      : control.hasAttribute('data-saved-before')
        ? DOWNLOAD_MESSAGES.savedBefore
        : DOWNLOAD_MESSAGES.label;

  const resetLater = (control: HTMLElement) => {
    resetTimers.set(
      control,
      scope.timeout(() => setState(control, 'idle', idleLabel(control)), RESET_AFTER_MS),
    );
  };

  const createControl = (labelled: boolean): HTMLButtonElement => {
    const button = doc.createElement('button');
    button.type = 'button';
    button.className = 'ih-control';
    markOwned(button);
    button.setAttribute('data-instahost-control', CONTROL_NAME);
    const progress = doc.createElement('span');
    progress.className = 'ih-progress';
    progress.setAttribute('aria-hidden', 'true');
    const count = doc.createElement('span');
    count.className = 'ih-count';
    count.setAttribute('aria-hidden', 'true');
    button.append(createIcon(doc, 'download'), createIcon(doc, 'check'), createIcon(doc, 'error'), progress, count);
    if (labelled) {
      const text = doc.createElement('span');
      text.textContent = DOWNLOAD_MESSAGES.label;
      text.setAttribute('aria-hidden', 'true');
      button.append(text);
    }
    setState(button, 'idle', DOWNLOAD_MESSAGES.label);
    return button;
  };

  const markSavedBefore = (control: HTMLElement, unit: MediaUnit) => {
    const ref = resolveMediaRef(unit, win);
    const before = ref !== null && saved.has(ref.shortcode);
    control.toggleAttribute('data-saved-before', before);
    if (control.getAttribute('data-state') === 'idle') setState(control, 'idle', idleLabel(control));
  };

  const allowed = (unit: MediaUnit) => (unit.surface === 'post' ? showInPosts : showInReels);

  /** The audio button, after the download button, on reels only. */
  const ensureAudio = (unit: MediaUnit, main: HTMLElement) => {
    if (!audioOn || unit.surface !== 'reels' || unit.element.querySelector(AUDIO_SELECTOR)) return;
    const audio = createControl(false);
    audio.setAttribute('data-kind', 'audio');
    audio.querySelector('svg[data-icon="download"]')?.replaceWith(createIcon(doc, 'music'));
    setState(audio, 'idle', DOWNLOAD_MESSAGES.audioLabel);
    audio.setAttribute('aria-haspopup', 'menu');
    audio.setAttribute('aria-expanded', 'false');
    main.after(audio);
    const rail = main.getAttribute('data-rail');
    if (rail) audio.setAttribute('data-rail', rail);
  };

  /** Where a unit's button goes, read before any button is inserted (one layout per batch, not per post). */
  const plan = (unit: MediaUnit) => {
    const existing = unit.element.querySelector<HTMLElement>(MAIN_SELECTOR);
    if (existing) return { unit, existing, placement: null, column: false };
    const placement = findActionRow(unit.element);
    return { unit, existing: null, placement, column: placement ? isRailColumn(placement.row, win) : false };
  };

  const ensureControl = ({ unit, existing, placement, column }: ReturnType<typeof plan>) => {
    if (existing) {
      ensureAudio(unit, existing);
      return;
    }
    // Checked again at insert time: nested units planned in the same batch share one button.
    const placedMeanwhile = unit.element.querySelector<HTMLElement>(MAIN_SELECTOR) ?? placement?.row.querySelector<HTMLElement>(MAIN_SELECTOR) ?? null;
    if (placedMeanwhile) {
      ensureAudio(unit, placedMeanwhile);
      return;
    }
    let control: HTMLButtonElement;
    if (placement) {
      control = createControl(false);
      let after = placement.after;
      // Keep Copy clean link, when present, directly after Share.
      while (after?.nextElementSibling?.matches('[data-instahost-control="copy-clean-link"]')) after = after.nextElementSibling;
      if (after) after.after(control);
      else placement.row.append(control);
      applyRail(control, placement.row, column);
    } else if (unit.surface === 'post') {
      const bar = doc.createElement('div');
      bar.className = 'ih-control-bar';
      markOwned(bar);
      control = createControl(true);
      bar.append(control);
      unit.element.append(bar);
    } else {
      return;
    }
    control.setAttribute('aria-haspopup', 'menu');
    control.setAttribute('aria-expanded', 'false');
    if (saved.size > 0) markSavedBefore(control, unit);
    ensureAudio(unit, control);
  };

  /** Voice messages in chats: a button after each audio element that plays a direct Instagram media file. */
  const ensureVoice = (root: Element) => {
    if (!voiceOn || !win.location.pathname.startsWith('/direct/')) return;
    const audios = root instanceof HTMLAudioElement ? [root] : Array.from(root.querySelectorAll('audio'));
    for (const audio of audios) {
      const url = audio.currentSrc || audio.src || audio.querySelector('source')?.src || '';
      if (!isAllowedMediaUrl(url)) continue;
      const holder = audio.parentElement;
      if (!holder || holder.querySelector(`:scope > ${VOICE_SELECTOR}`)) continue;
      const button = createControl(false);
      button.setAttribute('data-instahost-control', VOICE_NAME);
      button.dataset.url = url;
      setState(button, 'idle', DOWNLOAD_MESSAGES.voiceLabel);
      audio.after(button);
    }
  };

  const process = (roots: readonly Element[]) => {
    const includeReels = showInReels && isReelsRoute(win.location.pathname);
    const plans = findUnits(roots, { includeReels, includePostPages: true }).filter(allowed).map(plan);
    for (const planned of plans) ensureControl(planned);
    for (const root of roots) ensureVoice(root);
  };

  const fail = (control: HTMLElement, message: string) => {
    setState(control, 'error', message);
    announce(message);
    resetLater(control);
  };

  const saveToGallery = async (control: HTMLElement, request: GallerySaveRequest) => {
    const { files } = request;
    setState(control, 'working', DOWNLOAD_MESSAGES.gallerySaving);
    announce(DOWNLOAD_MESSAGES.gallerySaving);
    let result: GallerySaveResult | undefined;
    try {
      result = await browser.runtime.sendMessage(request);
    } catch (failure) {
      // The background handler may be unavailable after an extension reload.
      ctx.warn(`downloads: gallery save got no answer (${failure instanceof Error ? failure.message : 'unknown'})`);
    }
    if (scope.disposed) return;
    if (result?.saved === files.length) {
      const message = DOWNLOAD_MESSAGES.gallerySaved(result.saved);
      announce(message);
      setState(control, 'saved', message);
      resetLater(control);
      return;
    }
    if (result) ctx.warn(`downloads: gallery save failed (${result.error ?? 'unknown'}, ${result.saved} saved)`);
    const error = DOWNLOAD_MESSAGES.gallery[result?.error ?? 'unavailable'];
    fail(control, result?.saved ? `Saved ${result.saved} of ${files.length} to Gallery. ${error}` : error);
  };

  const begin = async (control: HTMLElement, galleryAccount?: string) => {
    const unit = unitForControl(control);
    const ref = unit ? resolveMediaRef(unit, win) : null;
    if (!ref) {
      fail(control, DOWNLOAD_MESSAGES.notFound);
      return;
    }
    setState(control, 'working', DOWNLOAD_MESSAGES.looking);
    let info: MediaInfo;
    try {
      info = await api.mediaInfo(ref.shortcode);
    } catch (error) {
      if (scope.disposed) return;
      const code = error instanceof MediaApiError ? error.code : 'unexpected';
      fail(control, DOWNLOAD_MESSAGES.api[code]);
      if (code === 'rate-limited') ctx.warn('downloads: rate limited by Instagram');
      return;
    }
    if (scope.disposed) return;
    const audio = control.getAttribute('data-kind') === 'audio';
    if (audio && !info.audio) {
      fail(control, DOWNLOAD_MESSAGES.noAudio);
      return;
    }
    const sourceFiles = audio && info.audio ? [info.audio] : info.files;
    const names = audio
      ? [audioFilename(info, inFolder, naming)]
      : filenamesFor(info, inFolder, naming);
    if (galleryAccount) {
      await saveToGallery(control, {
        type: SAVE_TO_GALLERY,
        account: galleryAccount,
        collection: info.owner ? safePart(info.owner) : undefined,
        files: sourceFiles.map((file, index) => ({ url: file.url, filename: names[index]!.split('/').at(-1)! })),
      });
      return;
    }
    const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    const job: Job = { audio, id, shortcode: info.shortcode, owner: info.owner, control };
    jobs.set(id, job);
    control.setAttribute('data-job', id);
    const message: DownloadStart = {
      type: DOWNLOAD_START,
      jobId: id,
      files: sourceFiles.map((file, index) => ({ url: file.url, filename: names[index]! })),
    };
    setState(control, 'working', DOWNLOAD_MESSAGES.progress(0, names.length), names.length > 1 ? `0/${names.length}` : '');
    try {
      await browser.runtime.sendMessage(message);
    } catch {
      jobs.delete(id);
      if (!scope.disposed) fail(control, DOWNLOAD_MESSAGES.unavailable);
    }
  };

  const cancel = (control: HTMLElement) => {
    const id = control.getAttribute('data-job');
    if (!id || !jobs.has(id)) return;
    const message: DownloadCancel = { type: DOWNLOAD_CANCEL, jobId: id };
    void browser.runtime.sendMessage(message).catch(() => undefined);
  };

  const controlForJob = (job: Job): HTMLElement | null => {
    if (job.control.isConnected) return job.control;
    return doc.querySelector<HTMLElement>(`${CONTROL_SELECTOR}[data-job="${job.id}"]`);
  };

  const onUpdate = (update: DownloadUpdate) => {
    const job = jobs.get(update.jobId);
    if (!job) return;
    const control = controlForJob(job);
    if (update.state === 'active') {
      if (control) {
        setState(
          control,
          'working',
          DOWNLOAD_MESSAGES.progress(update.done, update.total),
          update.total > 1 ? `${update.done}/${update.total}` : '',
        );
      }
      return;
    }
    jobs.delete(job.id);
    control?.removeAttribute('data-job');
    if (update.state === 'complete' && job.audio) {
      announce(DOWNLOAD_MESSAGES.audioSaved);
      if (control) {
        setState(control, 'saved', DOWNLOAD_MESSAGES.audioSaved);
        resetLater(control);
      }
      return;
    }
    if (update.state === 'complete') {
      saved.add(job.shortcode);
      if (keepHistory && account) {
        void addRecord(account, { shortcode: job.shortcode, owner: job.owner, files: update.total, at: Date.now() }).catch(() =>
          ctx.warn('downloads: history not saved'),
        );
      }
      announce(DOWNLOAD_MESSAGES.saved(update.total));
      if (control) {
        if (keepHistory) control.setAttribute('data-saved-before', '');
        setState(control, 'saved', DOWNLOAD_MESSAGES.saved(update.total));
        resetLater(control);
      }
      return;
    }
    if (update.state === 'cancelled') {
      announce(DOWNLOAD_MESSAGES.cancelled);
      if (control) setState(control, 'idle', idleLabel(control));
      return;
    }
    const message =
      update.done > 0 ? DOWNLOAD_MESSAGES.partial(update.done, update.total) : DOWNLOAD_MESSAGES.job[update.error ?? 'network'];
    if (control) fail(control, message);
    else announce(message);
  };

  const onMessage = (message: unknown) => {
    if (isDownloadUpdate(message)) onUpdate(message);
    return undefined;
  };
  browser.runtime.onMessage.addListener(onMessage);
  scope.add(() => {
    browser.runtime.onMessage.removeListener(onMessage);
    // Downloads already handed to the browser finish on their own.
    jobs.clear();
  });

  scope.listen(
    doc,
    'click',
    (event) => {
      const button = (event.target as Element | null)?.closest?.<HTMLElement>(VOICE_SELECTOR);
      if (!button || !voiceClient) return;
      event.preventDefault();
      event.stopPropagation();
      const url = button.dataset.url ?? '';
      if (!isAllowedMediaUrl(url) || button.getAttribute('data-state') === 'working') return;
      const name = `voice_message_${new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '')}.${safePart(extensionFor(url, 'audio') === 'mp4' ? 'm4a' : extensionFor(url, 'audio'))}`;
      setState(button, 'working', DOWNLOAD_MESSAGES.progress(0, 1));
      voiceClient.start('voice', [{ url, filename: inFolder ? `InstaHost/${name}` : name }], (end) => {
        if (scope.disposed) return;
        const ok = end.state === 'complete';
        setState(button, ok ? 'saved' : 'error', ok ? DOWNLOAD_MESSAGES.voiceSaved : DOWNLOAD_MESSAGES.voiceFailed);
        announce(ok ? DOWNLOAD_MESSAGES.voiceSaved : DOWNLOAD_MESSAGES.voiceFailed);
        resetLater(button);
      });
    },
    { capture: true },
  );

  const controlFrom = (event: Event): HTMLElement | null =>
    (event.target as Element | null)?.closest?.<HTMLElement>(CONTROL_SELECTOR) ?? null;
  scope.listen(
    doc,
    'click',
    (event) => {
      const control = controlFrom(event);
      if (!control) return;
      event.preventDefault();
      event.stopPropagation();
      if (control.getAttribute('data-state') === 'working') {
        cancel(control);
        return;
      }
      const audio = control.getAttribute('data-kind') === 'audio';
      const alreadyOpen = menu.opener === control;
      menu.close(false);
      if (alreadyOpen) return;
      // The audio button offers the same two destinations (gallery.audio-download).
      menu.open(control, audio ? 'Save audio' : 'Save media', [
        { id: 'local', label: 'Download locally' },
        { id: 'gallery', label: 'Save to Gallery', disabled: !account, detail: account ? undefined : 'Sign in first' },
      ], (choice) => {
        menu.close(true);
        if (choice === 'local') void begin(control);
        else if (choice === 'gallery' && account) void begin(control, account);
      });
    },
    { capture: true },
  );
  const isolateKeys = (event: KeyboardEvent) => {
    if ((event.key === 'Enter' || event.key === ' ') && controlFrom(event)) event.stopPropagation();
  };
  scope.listen(doc, 'keydown', isolateKeys, { capture: true });
  scope.listen(doc, 'keyup', isolateKeys, { capture: true });

  scope.add(dom.subscribe((roots) => {
    if (menu.opener && !menu.opener.isConnected) menu.close(false);
    process(roots);
  }));
  scope.add(ctx.nav.subscribe(() => menu.close(false)));
  if (doc.body) process([doc.body]);

  if (keepHistory && account) {
    void loadHistory(account).then((history) => {
      if (scope.disposed) return;
      for (const record of history) saved.add(record.shortcode);
      if (saved.size === 0) return;
      for (const control of Array.from(doc.querySelectorAll<HTMLElement>(MAIN_SELECTOR))) {
        const unit = unitForControl(control);
        if (unit) markSavedBefore(control, unit);
      }
    });
  }
}

export const downloadsModule: FeatureModule = {
  id: DOWNLOADS.id,
  styles: STYLES,
  detect: ({ doc }) => (doc.body ? null : 'The page has no document body yet.'),
  start: startDownloads,
};
