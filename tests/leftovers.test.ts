// @vitest-environment happy-dom
/**
 * Firefox injects the content script again into open tabs when the add-on is
 * reloaded or updated, and the old copy dies without cleaning up (live, Firefox
 * 162, 2026-12-11: two of every stylesheet, two Ghost buttons, no video
 * controls). The new copy clears what the old one left before it starts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { ContentRuntime } from '../src/core/content-runtime';
import { clearLeftovers } from '../src/core/leftovers';
import { LOCK_HOST, LOCKED_ATTR } from '../src/features/app-lock-page';
import { FEATURES } from '../src/features/catalog';
import { FEATURE_MODULES } from '../src/features/runtime';
import { feedPageAs, feedPost, FIXTURE_ACCOUNT } from './fixtures/instagram';

const CONTROL = '[data-instahost-control="copy-clean-link"]';

function start(): ContentRuntime {
  const runtime = new ContentRuntime({ doc: document, win: window, modules: FEATURE_MODULES, catalog: FEATURES, domDelayMs: 0, accountGraceMs: 10_000 });
  runtime.start();
  return runtime;
}

beforeEach(() => {
  fakeBrowser.reset();
  history.replaceState(null, '', '/');
  document.head.querySelectorAll('[data-instahost]').forEach((node) => node.remove());
  document.body.innerHTML = '';
  document.documentElement.removeAttribute(LOCKED_ATTR);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('leftovers of an earlier copy of the content script', () => {
  it('finds nothing on a fresh page and leaves it untouched', () => {
    document.body.innerHTML = feedPageAs(FIXTURE_ACCOUNT, feedPost('A'));
    const before = document.body.innerHTML;
    expect(clearLeftovers(document)).toEqual({ elements: 0, markers: 0 });
    expect(document.body.innerHTML).toBe(before);
  });

  it("removes InstaHost's own elements and strips its markers from Instagram's, keeping the App lock", () => {
    document.body.innerHTML = `<article id="post" data-instahost-hidden="" data-instahost-quiet=""><p>post</p>
      <button data-instahost="" data-instahost-control="download">D</button></article>
      <div data-instahost="ghost-button"></div><div data-instahost-reload-note=""></div>
      <div data-instahost="${LOCK_HOST}"></div>`;
    document.head.insertAdjacentHTML('beforeend', `<style data-instahost="clean-feed"></style><style data-instahost="app-lock-style"></style>`);
    document.documentElement.setAttribute(LOCKED_ATTR, '');
    document.documentElement.setAttribute('data-instahost-oled', '');

    const report = clearLeftovers(document);

    expect(report.elements).toBe(4);
    const post = document.getElementById('post')!;
    expect(post.isConnected).toBe(true);
    expect(post.getAttributeNames().filter((n) => n.startsWith('data-instahost'))).toEqual([]);
    expect(post.querySelector('p')).not.toBeNull();
    expect(document.querySelector('[data-instahost-control]')).toBeNull();
    expect(document.querySelector('[data-instahost="ghost-button"]')).toBeNull();
    expect(document.querySelector('[data-instahost-reload-note]')).toBeNull();
    expect(document.querySelector('style[data-instahost="clean-feed"]')).toBeNull();
    expect(document.documentElement.hasAttribute('data-instahost-oled')).toBe(false);
    // The App lock runs on its own and must never be lifted by this.
    expect(document.querySelector(`[data-instahost="${LOCK_HOST}"]`)).not.toBeNull();
    expect(document.querySelector('style[data-instahost="app-lock-style"]')).not.toBeNull();
    expect(document.documentElement.hasAttribute(LOCKED_ATTR)).toBe(true);
  });

  it('a second copy started over the first one’s leftovers shows each control and stylesheet once', async () => {
    document.body.innerHTML = feedPageAs(FIXTURE_ACCOUNT, feedPost('A'), feedPost('B'));
    const first = start();
    await vi.waitFor(() => expect(document.querySelectorAll(CONTROL)).toHaveLength(2), { timeout: 2000, interval: 10 });
    const styles = document.querySelectorAll('style[data-instahost]').length;
    expect(styles).toBeGreaterThan(0);

    // What Firefox leaves: the old copy's DOM, with the copy itself gone and its cleanup never run.
    const head = document.head.innerHTML;
    const body = document.body.innerHTML;
    first.stop();
    document.head.innerHTML = head;
    document.body.innerHTML = body;
    expect(document.querySelectorAll(CONTROL)).toHaveLength(2);

    clearLeftovers(document);
    const second = start();
    try {
      await vi.waitFor(() => expect(document.querySelectorAll(CONTROL)).toHaveLength(2), { timeout: 2000, interval: 10 });
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(document.querySelectorAll(CONTROL)).toHaveLength(2);
      expect(document.querySelectorAll('style[data-instahost]')).toHaveLength(styles);
      for (const id of ['A', 'B']) expect(document.querySelectorAll(`[data-test="post-${id}"] ${CONTROL}`)).toHaveLength(1);
    } finally {
      second.stop();
    }
  });
});
