import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { FeatureHost } from '../src/core/feature-host';
import { getLiveScopeCount } from '../src/core/scope';
import { resolveValues } from '../src/core/settings/resolve';
import type { ExtensionState } from '../src/core/settings/types';
import { ALL_SETTINGS, FEATURES, FOLLOWER_ANALYSIS } from '../src/features/catalog';
import { BUTTON_NAME, DIALOG_HOST } from '../src/features/follower-analysis';
import { analyze, loadSnapshots, SNAPSHOT_LIMIT, addSnapshot, type Snapshot } from '../src/features/follower-analysis/snapshots';
import { MAX_USERS, PAGE_DELAY_MS, parseFriendPage, RATE_LIMIT_PAUSES, scanList, ScanError } from '../src/instagram/friendships';
import { FEATURE_MODULES } from '../src/features/runtime';
import { profileInfoJson, profilePage } from './fixtures/instagram';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const users = (from: number, n: number) => Array.from({ length: n }, (_, i) => ({ pk: String(from + i), username: `u${from + i}`, full_name: '' }));

describe('friendship pages', () => {
  it('parses users and the next cursor', () => {
    expect(parseFriendPage({ users: [{ pk: 1, username: 'A', full_name: 'Ay' }, { username: 'nopk' }], next_max_id: '50' })).toEqual({
      users: [{ pk: '1', username: 'a', fullName: 'Ay' }],
      next: '50',
    });
    expect(parseFriendPage({}).next).toBeNull();
  });

  it('reads every page with a pause between pages, sending the cursor', async () => {
    const fetch = vi.fn(async (url: string) => (url.includes('max_id=50') ? json({ users: users(50, 10) }) : json({ users: users(0, 50), next_max_id: '50' })));
    const sleeps: number[] = [];
    const result = await scanList({ fetch, userId: '9', kind: 'followers', signal: new AbortController().signal, sleep: async (ms) => void sleeps.push(ms), random: () => 0 });
    expect(result).toHaveLength(60);
    expect(fetch.mock.calls.map((c) => c[0])).toEqual(['/api/v1/friendships/9/followers/?count=50', '/api/v1/friendships/9/followers/?count=50&max_id=50']);
    expect(sleeps).toEqual([PAGE_DELAY_MS]);
  });

  it('pauses after a 429 and retries the same page, then stops after repeated limits', async () => {
    let calls = 0;
    const fetch = vi.fn(async () => (++calls === 1 ? json({}, 429) : json({ users: users(0, 3) })));
    const sleeps: number[] = [];
    const ok = await scanList({ fetch, userId: '9', kind: 'following', signal: new AbortController().signal, sleep: async (ms) => void sleeps.push(ms) });
    expect(ok).toHaveLength(3);
    expect(sleeps).toEqual([RATE_LIMIT_PAUSES[0]]);

    const always = vi.fn(async () => json({}, 429));
    await expect(scanList({ fetch: always, userId: '9', kind: 'following', signal: new AbortController().signal, sleep: async () => undefined })).rejects.toMatchObject({ code: 'rate-limited' });
    expect(always).toHaveBeenCalledTimes(RATE_LIMIT_PAUSES.length + 1);
  });

  it('stops on cancel and past the size cap, keeping what it read', async () => {
    const controller = new AbortController();
    const fetch = vi.fn(async () => json({ users: users(0, 50), next_max_id: 'x' }));
    const cancelled = scanList({ fetch, userId: '9', kind: 'followers', signal: controller.signal, sleep: async () => controller.abort() });
    await expect(cancelled).rejects.toMatchObject({ code: 'cancelled' });
    let page = 0;
    const big = vi.fn(async () => json({ users: users(page++ * 1000, 1000), next_max_id: 'x' }));
    const error = await scanList({ fetch: big, userId: '9', kind: 'followers', signal: new AbortController().signal, sleep: async () => undefined }).catch((e) => e);
    expect(error).toBeInstanceOf(ScanError);
    expect(error.code).toBe('too-large');
    expect(error.partial.length).toBeGreaterThan(MAX_USERS);
  });
});

describe('analysis', () => {
  it('finds non-followers, fans, and new and lost followers', () => {
    const previous: Snapshot = { at: 1, followers: [['1', 'a'], ['2', 'b']], following: [] };
    const current: Snapshot = { at: 2, followers: [['2', 'b'], ['3', 'c']], following: [['2', 'b'], ['4', 'd']] };
    expect(analyze(current, previous)).toEqual({
      notFollowingBack: [['4', 'd']],
      fans: [['3', 'c']],
      newFollowers: [['3', 'c']],
      lostFollowers: [['1', 'a']],
    });
    expect(analyze(current, null).newFollowers).toBeNull();
  });

  it('keeps the last snapshots per account', async () => {
    fakeBrowser.reset();
    for (let i = 0; i < SNAPSHOT_LIMIT + 2; i++) await addSnapshot('alice', { at: i, followers: [], following: [] });
    expect((await loadSnapshots('alice')).map((s) => s.at)).toEqual([4, 3, 2]);
    expect(await loadSnapshots('bob')).toEqual([]);
  });
});

describe('Follower analysis', () => {
  let host: FeatureHost;
  let baseline: number;
  const realFetch = globalThis.fetch;
  const state = (account: string | null = 'someone', killSwitch = false): ExtensionState => ({ killSwitch, profileId: 'default', account, values: resolveValues({}, ALL_SETTINGS) });
  const dialog = () => document.documentElement.querySelector(`[data-instahost="${DIALOG_HOST}"]`) as HTMLElement | null;
  const root = () => dialog()!.shadowRoot!;
  const settle = async () => {
    for (let i = 0; i < 10; i++) await vi.advanceTimersByTimeAsync(0);
  };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    fakeBrowser.reset();
    history.pushState(null, '', '/someone/');
    document.body.innerHTML = profilePage('someone');
    globalThis.fetch = vi.fn(async (url: string) => {
      if (url.includes('web_profile_info')) return json({ data: { user: { ...((profileInfoJson('someone') as { data: { user: object } }).data.user), id: '777' } } });
      if (url.includes('/followers/')) return json({ users: [{ pk: 1, username: 'fan' }, { pk: 2, username: 'mutual' }] });
      return json({ users: [{ pk: 2, username: 'mutual' }, { pk: 3, username: 'idol' }] });
    }) as never;
    baseline = getLiveScopeCount();
    host = new FeatureHost(FEATURE_MODULES.filter((m) => m.id === FOLLOWER_ANALYSIS.id), FEATURES, { doc: document, win: window }, { domDelayMs: 0 });
  });
  afterEach(() => {
    host.stopAll();
    vi.useRealTimers();
    globalThis.fetch = realFetch;
    history.pushState(null, '', '/');
  });

  it('adds no layer over the page until opened, and a hidden dialog is not displayed', async () => {
    host.apply(state('someone'));
    expect(dialog()).toBeNull();
    document.querySelector<HTMLButtonElement>(`[data-instahost-control="${BUTTON_NAME}"]`)!.click();
    await settle();
    const css = root().querySelector('style')!.textContent!;
    expect(css).toContain(':host([hidden]) { display: none !important; }');
  });

  it('shows its button only on the signed-in account’s own profile', () => {
    host.apply(state('someone'));
    expect(document.querySelector(`[data-instahost-control="${BUTTON_NAME}"]`)?.getAttribute('aria-label')).toBe('Follower analysis');
    host.apply(state('other'));
    expect(document.querySelector(`[data-instahost-control="${BUTTON_NAME}"]`)).toBeNull();
    host.apply(state(null));
    expect(document.querySelector(`[data-instahost-control="${BUTTON_NAME}"]`)).toBeNull();
  });

  it('reads nothing until Scan, then shows the comparison and keeps a snapshot', async () => {
    host.apply(state());
    document.querySelector<HTMLButtonElement>(`[data-instahost-control="${BUTTON_NAME}"]`)!.click();
    await settle();
    expect(globalThis.fetch).not.toHaveBeenCalled();
    expect(root().querySelector('[role="dialog"]')!.getAttribute('aria-modal')).toBe('true');
    Array.from(root().querySelectorAll('button')).find((b) => b.textContent === 'Scan now')!.click();
    await settle();
    await vi.advanceTimersByTimeAsync(10_000);
    await settle();
    expect(root().querySelector('[role="status"]')!.textContent).toBe('Scan complete.');
    const summaries = Array.from(root().querySelectorAll('summary'), (s) => s.textContent);
    expect(summaries).toEqual([
      'Not following you back: 1',
      'Following you, not followed back: 1',
      'New followers since the previous scan: after your next scan',
      'Lost followers since the previous scan: after your next scan',
    ]);
    expect(root().querySelector('a')!.getAttribute('href')).toBe('/idol/');
    expect((await loadSnapshots('someone'))[0]!.following).toEqual([['2', 'mutual'], ['3', 'idol']]);
    const urls = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0]);
    expect(urls.some((u: string) => u.includes('/friendships/777/followers/'))).toBe(true);
  });

  it('closes with Escape, returning focus, and cleans up when paused', async () => {
    host.apply(state());
    const button = document.querySelector<HTMLButtonElement>(`[data-instahost-control="${BUTTON_NAME}"]`)!;
    button.click();
    await settle();
    root().querySelector('[role="dialog"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(dialog()!.hidden).toBe(true);
    expect(document.activeElement).toBe(button);
    host.apply(state('someone', true));
    expect(dialog()).toBeNull();
    expect(getLiveScopeCount()).toBe(baseline);
  });
});
