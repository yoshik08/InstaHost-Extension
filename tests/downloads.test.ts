import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { browser } from 'wxt/browser';
import { FeatureHost } from '../src/core/feature-host';
import { getLiveScopeCount } from '../src/core/scope';
import { resolveValues } from '../src/core/settings/resolve';
import type { ExtensionState } from '../src/core/settings/types';
import { DOWNLOAD_CANCEL, DOWNLOAD_START, DOWNLOAD_UPDATE, SAVE_TO_GALLERY, isGallerySave, type DownloadStart, type DownloadUpdate } from '../src/core/downloads/protocol';
import { ALL_SETTINGS, COPY_CLEAN_LINK, DOWNLOADS, FEATURES } from '../src/features/catalog';
import { CONTROL_NAME, DOWNLOAD_MENU, DOWNLOAD_MESSAGES, filenamesFor, NAMING, safePart } from '../src/features/downloads';
import { historyKey, loadHistory, withRecord, HISTORY_LIMIT } from '../src/features/downloads/history';
import { FEATURE_MODULES } from '../src/features/runtime';
import { feedPage, feedPost, mediaInfoJson, reelItem, reelsPage } from './fixtures/instagram';

const CONTROL = `[data-instahost-control="${CONTROL_NAME}"]`;
let host: FeatureHost;
let baselineScopes: number;
let sent: unknown[];
let fetchMock: ReturnType<typeof vi.fn>;
const realFetch = globalThis.fetch;

const state = (overrides: Record<string, boolean> = {}, account: string | null = 'alice', killSwitch = false): ExtensionState => ({
  killSwitch,
  profileId: 'default',
  account,
  values: resolveValues({ [DOWNLOADS.naming]: 0, ...overrides } as never, ALL_SETTINGS),
});
const control = (id: string) => document.querySelector<HTMLButtonElement>(`[data-test="post-${id}"] ${CONTROL}`)!;
const menu = () => document.querySelector(`[data-instahost="${DOWNLOAD_MENU}"]`)!.shadowRoot!;
function choose(button: HTMLButtonElement, destination: 'local' | 'gallery' = 'local') {
  button.click();
  menu().querySelector<HTMLButtonElement>(`[data-id="${destination}"]`)!.click();
}
const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};
const update = (jobId: string, rest: Partial<DownloadUpdate>) =>
  fakeBrowser.runtime.onMessage.trigger({ type: DOWNLOAD_UPDATE, jobId, total: 1, done: 0, failed: 0, state: 'active', ...rest }, {}, () => undefined);
const starts = () => sent.filter((m): m is DownloadStart => (m as { type?: string }).type === DOWNLOAD_START);

function makeHost(ids: readonly string[] = [DOWNLOADS.id]): FeatureHost {
  return new FeatureHost(FEATURE_MODULES.filter((m) => ids.includes(m.id)), FEATURES, { doc: document, win: window }, { domDelayMs: 0 });
}

beforeEach(() => {
  fakeBrowser.reset();
  sent = [];
  vi.spyOn(browser.runtime, 'sendMessage').mockImplementation(async (message: unknown) => {
    sent.push(message);
    if (isGallerySave(message)) return { saved: message.files.length };
    return undefined;
  });
  fetchMock = vi.fn(async (path: string) => {
    const code = path.includes('/media/') ? 'P1' : 'X';
    return new Response(JSON.stringify(mediaInfoJson(code, 'Some.One', { carousel: path.includes('carousel') ? 2 : 0 })), { status: 200 });
  });
  globalThis.fetch = fetchMock as never;
  document.body.innerHTML = feedPage(feedPost('P1'), feedPost('P2'));
  baselineScopes = getLiveScopeCount();
  host = makeHost();
});

afterEach(() => {
  host.stopAll();
  globalThis.fetch = realFetch;
  vi.restoreAllMocks();
});

describe('file names', () => {
  it('names files after the owner and post, numbering carousel items, inside the InstaHost folder', () => {
    const info = { shortcode: 'C1', owner: 'some.one', files: [{ ext: 'jpg' }, { ext: 'mp4' }] } as never;
    expect(filenamesFor(info, true)).toEqual(['InstaHost/some.one_C1_1.jpg', 'InstaHost/some.one_C1_2.mp4']);
    expect(filenamesFor({ shortcode: 'C1', owner: null, files: [{ ext: 'jpg' }] } as never, false)).toEqual(['instagram_C1.jpg']);
    expect(safePart('../..//etc')).toBe('etc');
  });

  it('follows the chosen naming pattern, with the post’s date', () => {
    const takenAt = new Date(2026, 11, 8, 12).getTime() / 1000;
    const info = { shortcode: 'C1', owner: 'someone', files: [{ ext: 'jpg' }], stats: { takenAt } } as never;
    expect(filenamesFor(info, true, NAMING.dateOwnerCode)).toEqual(['InstaHost/2026-12-08_someone_C1.jpg']);
    expect(filenamesFor(info, true, NAMING.ownerFolder)).toEqual(['InstaHost/someone/2026-12-08_C1.jpg']);
    expect(filenamesFor(info, false, NAMING.code)).toEqual(['C1.jpg']);
    expect(filenamesFor(info, false)).toEqual(['someone_C1.jpg']);
  });
});

describe('Downloads', () => {
  it('adds one named download button after Share in each post', () => {
    host.apply(state());
    expect(control('P1').getAttribute('aria-label')).toBe('Download');
    expect(control('P1').previousElementSibling?.getAttribute('data-test')).toBe('share-P1');
    host.apply(state());
    expect(document.querySelectorAll(CONTROL)).toHaveLength(2);
  });

  it('opens a two-option menu without fetching and restores focus on Escape', () => {
    host.apply(state());
    const button = control('P1');
    button.click();
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect([...menu().querySelectorAll('[role="menuitem"]')].map((item) => item.textContent)).toEqual(['Download locally', 'Save to Gallery']);
    expect(fetchMock).not.toHaveBeenCalled();
    menu().activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(button);
  });

  it('saves to the detected account’s Gallery without starting a local download', async () => {
    host.apply(state());
    choose(control('P1'), 'gallery');
    await flush();
    expect(sent).toContainEqual({
      type: SAVE_TO_GALLERY, account: 'alice', collection: 'some.one', files: [{ url: 'https://scontent.cdninstagram.com/v/big.jpg?stp=1', filename: 'some.one_P1.jpg' }],
    });
    expect(starts()).toHaveLength(0);
    expect(control('P1').getAttribute('aria-label')).toBe('Saved to Gallery');
    expect(await loadHistory('alice')).toEqual([]);
  });

  it('offers local downloads when the Gallery has no detected account', () => {
    host.apply(state({}, null));
    choose(control('P1'), 'gallery');
    expect(menu().querySelector('[data-id="gallery"]')?.getAttribute('aria-disabled')).toBe('true');
    expect(menu().querySelector('[data-id="local"]')?.hasAttribute('aria-disabled')).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sits after Copy clean link when both run, whichever starts first', () => {
    host.stopAll();
    host = makeHost([DOWNLOADS.id, COPY_CLEAN_LINK.id]);
    host.apply(state());
    const share = document.querySelector('[data-test="share-P1"]')!;
    expect(share.nextElementSibling?.getAttribute('data-instahost-control')).toBe('copy-clean-link');
    expect(share.nextElementSibling?.nextElementSibling?.getAttribute('data-instahost-control')).toBe(CONTROL_NAME);
  });

  it('looks the post up once and hands the named files to the background', async () => {
    host.apply(state());
    choose(control('P1'));
    expect(control('P1').getAttribute('data-state')).toBe('working');
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(starts()).toHaveLength(1);
    expect(starts()[0]!.files).toEqual([
      { url: 'https://scontent.cdninstagram.com/v/big.jpg?stp=1', filename: 'InstaHost/some.one_P1.jpg' },
    ]);
    expect(control('P1').getAttribute('aria-busy')).toBe('true');
  });

  it('shows completion, records the post for this account only, and marks it saved before', async () => {
    host.apply(state());
    choose(control('P1'));
    await flush();
    const { jobId } = starts()[0]!;
    await update(jobId, { state: 'complete', done: 1 });
    await flush();
    expect(control('P1').getAttribute('data-state')).toBe('saved');
    expect(control('P1').getAttribute('aria-label')).toBe('Saved');
    expect(document.querySelector('[role="status"][data-instahost-feature="downloads"]')!.textContent).toContain('Saved');
    const history = await loadHistory('alice');
    expect(history.map((r) => r.shortcode)).toEqual(['P1']);
    expect(await loadHistory('bob')).toEqual([]);

    // A new page for the same account shows it was downloaded before.
    host.stopAll();
    document.body.innerHTML = feedPage(feedPost('P1'));
    host = makeHost();
    host.apply(state());
    await flush();
    expect(control('P1').hasAttribute('data-saved-before')).toBe(true);
    expect(control('P1').getAttribute('aria-label')).toBe(DOWNLOAD_MESSAGES.savedBefore);
  });

  it('stores no history without a confirmed account', async () => {
    host.apply(state({}, null));
    choose(control('P1'));
    await flush();
    await update(starts()[0]!.jobId, { state: 'complete', done: 1 });
    await flush();
    expect(control('P1').getAttribute('data-state')).toBe('saved');
    const all = await fakeBrowser.storage.local.get(null);
    expect(Object.keys(all).some((k) => k.endsWith(':downloads'))).toBe(false);
  });

  it('cancels with a second click and returns to idle', async () => {
    host.apply(state());
    choose(control('P1'));
    await flush();
    const { jobId } = starts()[0]!;
    await update(jobId, { state: 'active', total: 2, done: 1 });
    expect(control('P1').getAttribute('aria-label')).toBe('Downloading 1 of 2. Click to cancel');
    expect(control('P1').querySelector('.ih-count')!.textContent).toBe('1/2');
    control('P1').click();
    expect(sent).toContainEqual({ type: DOWNLOAD_CANCEL, jobId });
    await update(jobId, { state: 'cancelled', total: 2, done: 1 });
    expect(control('P1').getAttribute('data-state')).toBe('idle');
  });

  it('explains failures and lets the user try again', async () => {
    host.apply(state());
    choose(control('P1'));
    await flush();
    await update(starts()[0]!.jobId, { state: 'failed', error: 'expired', failed: 1 });
    expect(control('P1').getAttribute('data-state')).toBe('error');
    expect(control('P1').getAttribute('aria-label')).toBe(DOWNLOAD_MESSAGES.job.expired);
    choose(control('P1'));
    await flush();
    expect(starts()).toHaveLength(2);
  });

  it('explains a rate limit from Instagram without sending a job', async () => {
    fetchMock.mockImplementation(async () => new Response('', { status: 429 }));
    host.apply(state());
    choose(control('P1'));
    await flush();
    expect(control('P1').getAttribute('aria-label')).toBe(DOWNLOAD_MESSAGES.api['rate-limited']);
    expect(starts()).toHaveLength(0);
    // Paused: a second click makes no request.
    choose(control('P2'));
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('keeps its clicks away from Instagram', async () => {
    host.apply(state());
    const instagram = vi.fn();
    document.querySelector('[data-test="post-P1"]')!.addEventListener('click', instagram);
    control('P1').click();
    expect(instagram).not.toHaveBeenCalled();
    await flush();
  });

  it('can be limited to reels, and cleans up completely when turned off or paused', () => {
    host.apply(state({ [DOWNLOADS.inPosts]: false }));
    expect(document.querySelectorAll(CONTROL)).toHaveLength(0);
    host.apply(state());
    expect(document.querySelectorAll(CONTROL)).toHaveLength(2);
    host.apply(state({}, 'alice', true));
    expect(document.querySelectorAll(`${CONTROL}, [data-instahost-feature="downloads"]`)).toHaveLength(0);
    expect(getLiveScopeCount()).toBe(baselineScopes);
  });
});

describe('Audio button', () => {
  it('is off by default, and on reels saves only the sound as .m4a', async () => {
    host.stopAll();
    history.pushState(null, '', '/reels/R1/');
    document.body.innerHTML = reelsPage(reelItem('R1', { selfHref: '/reel/R1/' }));
    host = makeHost();
    host.apply(state());
    expect(document.querySelector('[data-kind="audio"]')).toBeNull();
    fetchMock.mockImplementation(async () => {
      const body = mediaInfoJson('R1', 'someone', { video: true }) as { items: Record<string, unknown>[] };
      body.items[0]!.video_dash_manifest =
        '<MPD><AdaptationSet contentType="audio"><Representation bandwidth="1"><BaseURL>https://scontent.cdninstagram.com/a.mp4</BaseURL></Representation></AdaptationSet></MPD>';
      return new Response(JSON.stringify(body), { status: 200 });
    });
    host.apply(state({ [DOWNLOADS.audio]: true }));
    const audio = document.querySelector<HTMLButtonElement>('[data-kind="audio"]')!;
    expect(audio.getAttribute('aria-label')).toBe('Download audio');
    expect(audio.previousElementSibling?.getAttribute('data-instahost-control')).toBe(CONTROL_NAME);
    expect(audio.getAttribute('aria-haspopup')).toBe('menu');
    audio.click();
    expect(menu().getElementById('menu-title')?.textContent).toBe('Save audio');
    expect(fetchMock).not.toHaveBeenCalled();
    menu().querySelector<HTMLButtonElement>('[data-id="local"]')!.click();
    await flush();
    expect(starts()[0]!.files).toEqual([{ url: 'https://scontent.cdninstagram.com/a.mp4', filename: 'InstaHost/someone_R1_audio.m4a' }]);
    await update(starts()[0]!.jobId, { state: 'complete', done: 1 });
    expect(audio.getAttribute('aria-label')).toBe('Audio saved');
    expect(await loadHistory('alice')).toEqual([]);
    history.pushState(null, '', '/');
  });

  it('saves the sound to the account’s Gallery when chosen (gallery.audio-download)', async () => {
    host.stopAll();
    history.pushState(null, '', '/reels/R1/');
    document.body.innerHTML = reelsPage(reelItem('R1', { selfHref: '/reel/R1/' }));
    host = makeHost();
    fetchMock.mockImplementation(async () => {
      const body = mediaInfoJson('R1', 'someone', { video: true }) as { items: Record<string, unknown>[] };
      body.items[0]!.video_dash_manifest =
        '<MPD><AdaptationSet contentType="audio"><Representation bandwidth="1"><BaseURL>https://scontent.cdninstagram.com/a.mp4</BaseURL></Representation></AdaptationSet></MPD>';
      return new Response(JSON.stringify(body), { status: 200 });
    });
    host.apply(state({ [DOWNLOADS.audio]: true }));
    choose(document.querySelector<HTMLButtonElement>('[data-kind="audio"]')!, 'gallery');
    await flush();
    expect(sent).toContainEqual({
      type: SAVE_TO_GALLERY, account: 'alice', collection: 'someone', files: [{ url: 'https://scontent.cdninstagram.com/a.mp4', filename: 'someone_R1_audio.m4a' }],
    });
    expect(starts()).toHaveLength(0);
    history.pushState(null, '', '/');
  });

  it('explains when a reel has no separate audio track', async () => {
    host.stopAll();
    history.pushState(null, '', '/reels/R1/');
    document.body.innerHTML = reelsPage(reelItem('R1', { selfHref: '/reel/R1/' }));
    host = makeHost();
    host.apply(state({ [DOWNLOADS.audio]: true }));
    choose(document.querySelector<HTMLButtonElement>('[data-kind="audio"]')!);
    await flush();
    expect(document.querySelector('[data-kind="audio"]')!.getAttribute('aria-label')).toBe(DOWNLOAD_MESSAGES.noAudio);
    expect(starts()).toHaveLength(0);
    history.pushState(null, '', '/');
  });
});

describe('Voice messages', () => {
  it('adds a named button beside a voice message playing a direct media file, and saves it', async () => {
    host.stopAll();
    history.pushState(null, '', '/direct/t/1/');
    document.body.innerHTML = `<main><div class="msg"><audio src="https://scontent.cdninstagram.com/v/voice.mp4?x=1"></audio></div>
      <div class="msg"><audio src="blob:https://www.instagram.com/x"></audio></div></main>`;
    host = makeHost();
    host.apply(state());
    const buttons = document.querySelectorAll<HTMLButtonElement>('[data-instahost-control="voice-download"]');
    expect(buttons).toHaveLength(1);
    expect(buttons[0]!.getAttribute('aria-label')).toBe('Download voice message');
    buttons[0]!.click();
    const start = starts()[0]!;
    expect(start.files[0]!.url).toBe('https://scontent.cdninstagram.com/v/voice.mp4?x=1');
    expect(start.files[0]!.filename).toMatch(/^InstaHost\/voice_message_\d{14}\.m4a$/);
    await update(start.jobId, { state: 'complete', done: 1 });
    expect(buttons[0]!.getAttribute('aria-label')).toBe('Voice message saved');
    host.apply(state({ [DOWNLOADS.voice]: false }));
    expect(document.querySelector('[data-instahost-control="voice-download"]')).toBeNull();
    history.pushState(null, '', '/');
  });
});

describe('history', () => {
  it('keeps one record per post, newest first, bounded', () => {
    let history = withRecord([], { shortcode: 'A', owner: null, files: 1, at: 1 });
    history = withRecord(history, { shortcode: 'B', owner: null, files: 1, at: 2 });
    history = withRecord(history, { shortcode: 'A', owner: null, files: 1, at: 3 });
    expect(history.map((r) => r.shortcode)).toEqual(['A', 'B']);
    for (let i = 0; i < HISTORY_LIMIT + 5; i++) history = withRecord(history, { shortcode: `X${i}`, owner: null, files: 1, at: i });
    expect(history).toHaveLength(HISTORY_LIMIT);
    expect(historyKey('alice')).toContain('alice');
  });
});

/** P3 (2026-12-09): placement reads every post's row before inserting, so a whole batch is placed correctly. */
describe('Placing buttons for a batch of posts', () => {
  it('gives each post that arrives in one batch exactly one button after Share and Copy clean link', async () => {
    host.stopAll();
    host = makeHost([DOWNLOADS.id, COPY_CLEAN_LINK.id]);
    host.apply(state());
    document.querySelector('.feed')!.insertAdjacentHTML('beforeend', feedPost('B1') + feedPost('B2') + feedPost('B3'));
    await flush();
    host.dom.flushNow();
    for (const id of ['P1', 'P2', 'B1', 'B2', 'B3']) {
      const share = document.querySelector(`[data-test="share-${id}"]`)!;
      expect(document.querySelectorAll(`[data-test="post-${id}"] [data-instahost-control="${CONTROL_NAME}"]`), id).toHaveLength(1);
      expect(share.nextElementSibling?.getAttribute('data-instahost-control'), id).toBe('copy-clean-link');
      expect(share.nextElementSibling?.nextElementSibling?.getAttribute('data-instahost-control'), id).toBe(CONTROL_NAME);
    }
  });
});
