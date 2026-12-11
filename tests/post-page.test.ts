// @vitest-environment happy-dom
/**
 * A post on its own page (/p/<code>/) and in the post dialog has no <article>
 * (live, Firefox 162 and the same markup in Chrome, 2026-12-11), so Downloads
 * and Copy clean link found nothing there. Markup modeled on the live page:
 * comments with their own hearts and time links come before the post's action
 * block in the document.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { ContentRuntime } from '../src/core/content-runtime';
import { FEATURES } from '../src/features/catalog';
import { FEATURE_MODULES } from '../src/features/runtime';
import { findActionRow, findUnits, postBlockFor, resolveMediaRef, unitForControl } from '../src/instagram/media';
import { FIXTURE_ACCOUNT, navBar } from './fixtures/instagram';

const comment = (n: number) => `<div class="comment"><a href="/someone${n}/">someone${n}</a><span>nice ${n}</span>
  <a href="/p/POSTPAGE/c/${n}/"><time datetime="2026-12-11T10:00:00.000Z">1h</time></a>
  <div role="button"><svg aria-label="Like"></svg></div></div>`;

const postBody = () => `<div class="post"><div class="media"><img alt="Photo by someone" src="data:,"></div>
  <div class="side"><div class="header"><a href="/someone/">someone</a><div role="button"><svg aria-label="More options"></svg></div></div>
  <div class="comments">${comment(1)}${comment(2)}${comment(3)}</div>
  <div class="block" data-test="block"><section><div class="row" data-test="row">
    <span><div role="button"><svg aria-label="Like"></svg></div></span><span>2,293</span>
    <span><div role="button"><svg aria-label="Comment"></svg></div></span>
    <div role="button"><svg aria-label="Repost"></svg></div>
    <div role="button"><svg aria-label="Share"></svg></div></div>
    <div><div role="button"><svg aria-label="Save"></svg></div></div></section>
    <div><a href="/liked_by/">Liked by someone</a></div>
    <a href="/p/POSTPAGE/"><time datetime="2026-12-11T09:00:00.000Z">58 minutes ago</time></a></div></div></div>`;

const postPage = () => `<div id="ig-root">${navBar(FIXTURE_ACCOUNT)}<main role="main">${postBody()}</main></div>`;

beforeEach(() => {
  fakeBrowser.reset();
  document.head.querySelectorAll('[data-instahost]').forEach((node) => node.remove());
  document.body.innerHTML = '';
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('a post on its own page, without <article>', () => {
  it('is found as the block around its own action row, not around the comments', () => {
    history.replaceState(null, '', '/p/POSTPAGE/');
    document.body.innerHTML = postPage();
    const units = findUnits([document.body], { includeReels: false, includePostPages: true });
    expect(units).toHaveLength(1);
    const block = document.querySelector('[data-test="block"]')!;
    expect(units[0]).toEqual({ element: block, surface: 'post' });
    expect(findActionRow(block)?.row).toBe(document.querySelector('[data-test="row"]'));
    expect(resolveMediaRef(units[0]!, window)?.shortcode).toBe('POSTPAGE');
  });

  it('maps a control in that row back to the post', () => {
    history.replaceState(null, '', '/p/POSTPAGE/');
    document.body.innerHTML = postPage();
    const control = document.createElement('button');
    document.querySelector('[data-test="row"]')!.append(control);
    expect(unitForControl(control)?.element).toBe(document.querySelector('[data-test="block"]'));
  });

  it('is found in the post dialog over another page', () => {
    history.replaceState(null, '', '/someone/');
    document.body.innerHTML = `<div id="ig-root">${navBar(FIXTURE_ACCOUNT)}<main role="main"></main><div role="dialog">${postBody()}</div></div>`;
    expect(findUnits([document.body], { includeReels: false, includePostPages: true })).toHaveLength(1);
  });

  it('is left out where it is not asked for, on the feed and in the Reels viewer', () => {
    history.replaceState(null, '', '/p/POSTPAGE/');
    document.body.innerHTML = postPage();
    expect(findUnits([document.body], { includeReels: false })).toHaveLength(0);
    history.replaceState(null, '', '/');
    expect(findUnits([document.body], { includeReels: false, includePostPages: true })).toHaveLength(0);
    history.replaceState(null, '', '/reel/POSTPAGE/');
    expect(postBlockFor(document.querySelector('svg[aria-label="Share"]')!)).toBeNull();
  });

  it('gets one Download and one Copy clean link button in its action row', async () => {
    history.replaceState(null, '', '/p/POSTPAGE/');
    document.body.innerHTML = postPage();
    const runtime = new ContentRuntime({ doc: document, win: window, modules: FEATURE_MODULES, catalog: FEATURES, domDelayMs: 0, accountGraceMs: 10_000 });
    runtime.start();
    try {
      const row = document.querySelector('[data-test="row"]')!;
      await vi.waitFor(() => {
        expect(row.querySelectorAll('[data-instahost-control="download"]')).toHaveLength(1);
        expect(row.querySelectorAll('[data-instahost-control="copy-clean-link"]')).toHaveLength(1);
      }, { timeout: 2000, interval: 10 });
      // Nothing in the comments.
      expect(document.querySelector('.comments [data-instahost-control]')).toBeNull();
    } finally {
      runtime.stop();
    }
  });
});
