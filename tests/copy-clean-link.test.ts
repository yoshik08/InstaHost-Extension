import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FeatureHost } from '../src/core/feature-host';
import { getLiveScopeCount } from '../src/core/scope';
import { resolveValues } from '../src/core/settings/resolve';
import type { ExtensionState } from '../src/core/settings/types';
import { ALL_SETTINGS, COPY_CLEAN_LINK, FEATURES } from '../src/features/catalog';
import { MESSAGES } from '../src/features/copy-clean-link';
import { FEATURE_MODULES } from '../src/features/runtime';
import {
  feedPage,
  feedPost,
  messagesPage,
  messagesThread,
  placeInViewport,
  reelItem,
  reelsPage,
} from './fixtures/instagram';
import { isReelsRoute } from '../src/instagram/media';

const CONTROL = '[data-instahost-control="copy-clean-link"]';

const state = (overrides: Record<string, boolean> = {}, killSwitch = false, account: string | null = null): ExtensionState => ({
  killSwitch,
  profileId: 'default',
  account,
  values: resolveValues(overrides, ALL_SETTINGS),
});

let host: FeatureHost;
let writeText: ReturnType<typeof vi.fn>;
let baselineScopes: number;

const q = <T extends Element = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const controls = () => Array.from(document.querySelectorAll<HTMLButtonElement>(CONTROL));
const liveRegion = () => q('[data-instahost-feature="copyCleanLink"][role="status"]');

async function settle(): Promise<void> {
  for (let i = 0; i < 3; i++) await new Promise((resolve) => setTimeout(resolve, 0));
  host.dom.flushNow();
  for (let i = 0; i < 5; i++) await Promise.resolve();
}

function render(html: string): void {
  document.body.innerHTML = html;
}

function start(next: ExtensionState = state()): void {
  host.apply(next);
}

beforeEach(() => {
  history.replaceState(null, '', '/');
  document.body.innerHTML = '';
  writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(window.navigator, 'clipboard', {
    configurable: true,
    value: { writeText },
  });
  baselineScopes = getLiveScopeCount();
  // Only Copy clean link: the other features (several on by default) are tested on their own.
  host = new FeatureHost(
    FEATURE_MODULES.filter((m) => m.id === COPY_CLEAN_LINK.id),
    FEATURES,
    { doc: document, win: window },
    { domDelayMs: 0 },
  );
});

afterEach(() => {
  host.stopAll();
  vi.useRealTimers();
});

describe('Copy clean link: feed posts', () => {
  it('adds one accessible button right after the Share control of each post', () => {
    render(feedPage(feedPost('AAA111'), feedPost('BBB222')));
    start();
    expect(controls()).toHaveLength(2);
    const share = q('[data-test="share-AAA111"]');
    const button = share.nextElementSibling as HTMLButtonElement;
    expect(button.matches(CONTROL)).toBe(true);
    expect(button.tagName).toBe('BUTTON');
    expect(button.type).toBe('button');
    expect(button.getAttribute('aria-label')).toBe('Copy clean link');
    expect(button.title).toBe('Copy clean link');
    expect(document.head.querySelector('style[data-instahost="copyCleanLink"]')).not.toBeNull();
  });

  it('copies the canonical link with tracking parameters removed', async () => {
    render(feedPage(feedPost('ABC123', { href: '/natgeo/p/ABC123/?utm_source=ig_web_copy_link&igsh=MWQ1' })));
    start();
    controls()[0]!.click();
    await settle();
    expect(writeText).toHaveBeenCalledWith('https://www.instagram.com/p/ABC123/');
    expect(controls()[0]!.getAttribute('data-state')).toBe('copied');
    expect(liveRegion().textContent).toBe(MESSAGES.copied);
  });

  it('returns to the idle state after a moment', async () => {
    render(feedPage(feedPost('ABC123')));
    start();
    vi.useFakeTimers();
    controls()[0]!.click();
    for (let i = 0; i < 5; i++) await Promise.resolve();
    expect(controls()[0]!.getAttribute('data-state')).toBe('copied');
    vi.advanceTimersByTime(2000);
    expect(controls()[0]!.getAttribute('data-state')).toBe('idle');
  });

  it("keeps the click and activation keys away from Instagram's handlers", async () => {
    render(feedPage(feedPost('ABC123')));
    start();
    const article = q('article');
    const instagramClick = vi.fn();
    const instagramKey = vi.fn();
    article.addEventListener('click', instagramClick);
    document.getElementById('ig-root')!.addEventListener('keydown', instagramKey);
    const button = controls()[0]!;
    button.click();
    button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    button.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    await settle();
    expect(instagramClick).not.toHaveBeenCalled();
    expect(instagramKey).not.toHaveBeenCalled();
    // Other keys still reach Instagram (e.g. its own shortcuts).
    button.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', bubbles: true }));
    expect(instagramKey).toHaveBeenCalledTimes(1);
  });

  it('adds buttons to posts rendered later (lazy loading)', async () => {
    render(feedPage(feedPost('AAA111')));
    start();
    q('.feed').insertAdjacentHTML('beforeend', feedPost('LATER22'));
    await settle();
    expect(controls()).toHaveLength(2);
    expect(q('[data-test="share-LATER22"]').nextElementSibling?.matches(CONTROL)).toBe(true);
  });

  it('never duplicates a button when Instagram re-renders parts of a post', async () => {
    render(feedPage(feedPost('AAA111')));
    start();
    // Like → Unlike swaps the icon node, and comments load in.
    const likeButton = q('[data-test="like-AAA111"]');
    likeButton.replaceChildren(document.createElementNS('http://www.w3.org/2000/svg', 'svg'));
    likeButton.firstElementChild!.setAttribute('aria-label', 'Unlike');
    q('article').insertAdjacentHTML('beforeend', '<div><span>new comment</span></div>');
    await settle();
    host.dom.flushNow();
    expect(controls()).toHaveLength(1);
  });

  it('copies the link the node shows now when Instagram recycles it', async () => {
    render(feedPage(feedPost('OLD1111')));
    start();
    const permalink = q<HTMLAnchorElement>('a.permalink');
    permalink.setAttribute('href', '/p/NEW2222/?igsh=zzz');
    controls()[0]!.click();
    await settle();
    expect(writeText).toHaveBeenCalledWith('https://www.instagram.com/p/NEW2222/');
  });

  it('falls back to a labelled bar at the end of posts with unrecognized labels', () => {
    render(feedPage(feedPost('FR11111', { likeLabel: 'J’aime', shareLabel: 'Partager' })));
    start();
    const button = controls()[0]!;
    expect(button.closest('.ih-control-bar')?.parentElement).toBe(q('article'));
    expect(button.textContent).toContain('Copy clean link');
  });
});

describe('Copy clean link: Reels viewer', () => {
  it('adds a button to each reel and copies the reel shown in the page URL', async () => {
    history.replaceState(null, '', '/reels/REEL0001/');
    render(reelsPage(reelItem('REEL0001'), reelItem('REEL0002')));
    placeInViewport(q('[data-test="reel-REEL0001"]'), true);
    placeInViewport(q('[data-test="reel-REEL0002"]'), false);
    start();
    expect(controls()).toHaveLength(2);
    expect(q('[data-test="share-REEL0001"]').nextElementSibling?.matches(CONTROL)).toBe(true);

    q(`[data-test="reel-REEL0001"] ${CONTROL}`).click();
    await settle();
    expect(writeText).toHaveBeenCalledWith('https://www.instagram.com/reel/REEL0001/');
  });

  it('refuses to guess for a reel that is not the current one', async () => {
    history.replaceState(null, '', '/reels/REEL0001/');
    render(reelsPage(reelItem('REEL0001'), reelItem('REEL0002')));
    placeInViewport(q('[data-test="reel-REEL0001"]'), true);
    placeInViewport(q('[data-test="reel-REEL0002"]'), false);
    start();
    const button = q(`[data-test="reel-REEL0002"] ${CONTROL}`);
    button.click();
    await settle();
    expect(writeText).not.toHaveBeenCalled();
    expect(button.getAttribute('data-state')).toBe('error');
    expect(liveRegion().textContent).toBe(MESSAGES.notFound);
  });

  it("uses a reel's own permalink when it has one, and ignores audio links", async () => {
    history.replaceState(null, '', '/reels/REEL0001/');
    render(reelsPage(reelItem('REEL0001'), reelItem('REEL0002', { selfHref: '/reel/REEL0002/?igsh=x' })));
    placeInViewport(q('[data-test="reel-REEL0002"]'), false);
    start();
    q(`[data-test="reel-REEL0002"] ${CONTROL}`).click();
    await settle();
    expect(writeText).toHaveBeenCalledWith('https://www.instagram.com/reel/REEL0002/');
  });

  it('adds nothing to a Messages thread whose composer heart is labelled Like', async () => {
    history.replaceState(null, '', '/direct/t/1234567890/');
    render(messagesThread());
    start();
    expect(controls()).toHaveLength(0);
    q('.messages').insertAdjacentHTML('beforeend', '<div class="message"><video src="data:,"></video></div>');
    await settle();
    expect(controls()).toHaveLength(0);
  });

  it('recognizes Reels viewer routes only', () => {
    expect(isReelsRoute('/reels/')).toBe(true);
    expect(isReelsRoute('/reels/ABC/')).toBe(true);
    expect(isReelsRoute('/reel/ABC/')).toBe(true);
    expect(isReelsRoute('/direct/inbox/')).toBe(false);
    expect(isReelsRoute('/natgeo/reels/')).toBe(false);
    expect(isReelsRoute('/reelsfoo/')).toBe(false);
  });

  it('adds no button to reels whose labels it cannot recognize', () => {
    history.replaceState(null, '', '/reels/REEL0001/');
    render(reelsPage(reelItem('REEL0001', { likeLabel: 'Gefällt mir' })));
    start();
    expect(controls()).toHaveLength(0);
  });
});

describe('Copy clean link: settings', () => {
  it('shows only reel buttons when post buttons are turned off', () => {
    history.replaceState(null, '', '/reels/REEL0001/');
    render(feedPage(feedPost('AAA111')) + reelsPage(reelItem('REEL0001')));
    start(state({ [COPY_CLEAN_LINK.inPosts]: false }));
    expect(controls()).toHaveLength(1);
    expect(controls()[0]!.closest('article')).toBeNull();
  });

  it('shows only post buttons when reel buttons are turned off', () => {
    render(feedPage(feedPost('AAA111')) + reelsPage(reelItem('REEL0001')));
    start(state({ [COPY_CLEAN_LINK.inReels]: false }));
    expect(controls()).toHaveLength(1);
    expect(controls()[0]!.closest('article')).not.toBeNull();
  });

  it('removes post buttons live when the option is turned off, without a reload', () => {
    render(feedPage(feedPost('AAA111'), feedPost('BBB222')));
    start();
    expect(controls()).toHaveLength(2);
    start(state({ [COPY_CLEAN_LINK.inPosts]: false }));
    expect(controls()).toHaveLength(0);
    start();
    expect(controls()).toHaveLength(2);
  });

  it('turning the feature off removes every trace of it', () => {
    render(feedPage(feedPost('AAA111')));
    start();
    start(state({ [COPY_CLEAN_LINK.enabled]: false }));
    expect(document.querySelectorAll('[data-instahost]')).toHaveLength(0);
    expect(host.dom.observing).toBe(false);
    expect(getLiveScopeCount()).toBe(baselineScopes);
  });
});

describe('Copy clean link: kill switch and isolation', () => {
  it('global kill switch removes buttons, styles and observers, and Instagram keeps working', async () => {
    render(feedPage(feedPost('AAA111')));
    start();
    const share = q('[data-test="share-AAA111"]');
    const instagramShare = vi.fn();
    share.addEventListener('click', instagramShare);

    start(state({}, true));

    expect(document.querySelectorAll('[data-instahost]')).toHaveLength(0);
    expect(host.dom.observing).toBe(false);
    expect(getLiveScopeCount()).toBe(baselineScopes);
    share.click();
    expect(instagramShare).toHaveBeenCalledTimes(1);

    // New posts while paused get nothing.
    q('.feed').insertAdjacentHTML('beforeend', feedPost('LATER22'));
    await settle();
    expect(controls()).toHaveLength(0);

    start(state());
    expect(controls()).toHaveLength(2);
  });

  it('a pending copy finishing after the kill switch does nothing', async () => {
    let finish: () => void = () => undefined;
    writeText.mockImplementation(() => new Promise<void>((resolve) => (finish = resolve)));
    render(feedPage(feedPost('AAA111')));
    start();
    controls()[0]!.click();
    start(state({}, true));
    finish();
    await settle();
    expect(document.querySelectorAll('[data-instahost]')).toHaveLength(0);
  });

  it('keeps one button per post and one observer across feed → reels → messages → feed', async () => {
    render(feedPage(feedPost('AAA111')));
    start();
    for (let round = 0; round < 3; round++) {
      history.pushState(null, '', '/reels/REEL0001/');
      q('#ig-root').outerHTML = reelsPage(reelItem('REEL0001'), reelItem('REEL0002'));
      await settle();
      expect(controls()).toHaveLength(2);

      history.pushState(null, '', '/direct/inbox/');
      q('#ig-root').outerHTML = messagesPage();
      await settle();
      expect(controls()).toHaveLength(0);

      history.pushState(null, '', '/');
      q('#ig-root').outerHTML = feedPage(feedPost('AAA111'), feedPost('BBB222'));
      await settle();
      expect(controls()).toHaveLength(2);
    }
    expect(host.dom.subscriberCount).toBe(1);
    expect(document.querySelectorAll('[data-instahost-feature="copyCleanLink"][role="status"]')).toHaveLength(1);
    expect(document.head.querySelectorAll('style[data-instahost]')).toHaveLength(1);
  });
});

describe('Copy clean link: clipboard failures', () => {
  it('falls back to a temporary text area when the Clipboard API is refused', async () => {
    writeText.mockRejectedValue(new DOMException('Denied', 'NotAllowedError'));
    const execCommand = vi.fn(() => true);
    Object.defineProperty(document, 'execCommand', { configurable: true, value: execCommand });
    render(feedPage(feedPost('ABC123')));
    start();
    controls()[0]!.click();
    await settle();
    expect(execCommand).toHaveBeenCalledWith('copy');
    expect(controls()[0]!.getAttribute('data-state')).toBe('copied');
    expect(document.querySelector('textarea')).toBeNull();
  });

  it('shows an error state when copying is impossible', async () => {
    writeText.mockRejectedValue(new DOMException('Denied', 'NotAllowedError'));
    Object.defineProperty(document, 'execCommand', { configurable: true, value: vi.fn(() => false) });
    render(feedPage(feedPost('ABC123')));
    start();
    controls()[0]!.click();
    await settle();
    expect(controls()[0]!.getAttribute('data-state')).toBe('error');
    expect(controls()[0]!.title).toBe(MESSAGES.copyFailed);
    expect(liveRegion().textContent).toBe(MESSAGES.copyFailed);
  });
});
