import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { ContentRuntime } from '../src/core/content-runtime';
import { browserName, formatReport } from '../src/core/diagnostics-report';
import { FEATURES } from '../src/features/catalog';
import { FEATURE_MODULES } from '../src/features/runtime';
import { pageKind } from '../src/instagram/urls';
import { feedPage } from './fixtures/instagram';

beforeEach(() => {
  fakeBrowser.reset();
  window.history.replaceState(null, '', '/');
});

describe('diagnostic report', () => {
  it('names only the browser and its major version', () => {
    expect(browserName('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.8078.48 Safari/537.36')).toBe('Chrome 156');
    expect(browserName('Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:161.0) Gecko/20100101 Firefox/161.0')).toBe('Firefox 161');
    expect(browserName('Mozilla/5.0 … Chrome/150.0 Safari/537.36 Edg/150.0')).toBe('Edge 150');
    expect(browserName('something else')).toBe('Unknown browser');
  });

  it('describes the kind of page, never its address', () => {
    expect(pageKind('/')).toBe('home');
    expect(pageKind('/reels/')).toBe('reels');
    expect(pageKind('/reel/ABC/')).toBe('post');
    expect(pageKind('/p/ABC/')).toBe('post');
    expect(pageKind('/direct/t/123/')).toBe('messages');
    expect(pageKind('/stories/someone/1/')).toBe('stories');
    expect(pageKind('/someone/')).toBe('profile');
    expect(pageKind('/accounts/edit/')).toBe('settings');
    expect(pageKind('/explore/')).toBe('explore');
  });

  it('lists running, failed and unsupported features and recent warnings, per tab', () => {
    const text = formatReport({
      version: '0.1.0',
      browser: 'Chrome 156',
      createdAt: Date.UTC(2026, 11, 8, 12, 30),
      silent: 1,
      tabs: [
        {
          page: 'home',
          accountKnown: true,
          features: [
            { id: 'cleanFeed', status: 'running' },
            { id: 'videoControls', status: 'failed', detail: 'TypeError: x is not a function' },
            { id: 'storyTools', status: 'unsupported', detail: 'Picture-in-picture is not available' },
            { id: 'ghostMode', status: 'stopped' },
          ],
          entries: [
            { at: 1000, source: 'cleanFeed', event: 'started' },
            { at: 4000, source: 'downloads', event: 'warning', detail: 'media lookup failed (rate-limited)' },
          ],
        },
      ],
    });
    expect(text).toContain('InstaHost 0.1.0 · Chrome 156 · 2026-12-08 12:30 UTC');
    expect(text).toContain('Instagram tabs: 1 answered, 1 did not (reload them)');
    expect(text).toContain('Tab 1: home page, account confirmed');
    expect(text).toContain('Running (1): cleanFeed');
    expect(text).toContain('Failed: videoControls (TypeError: x is not a function)');
    expect(text).toContain('Unsupported: storyTools (Picture-in-picture is not available)');
    expect(text).toContain('+3s downloads warning: media lookup failed (rate-limited)');
    expect(text).not.toContain('started');
  });

  it('says what to do when no tab answered', () => {
    expect(formatReport({ version: '1', browser: 'Firefox 161', createdAt: 0, tabs: [], silent: 0 })).toMatch(/No Instagram tab answered/);
  });

  it('a tab’s report holds statuses and entries, but no account name or address', async () => {
    document.body.innerHTML = feedPage();
    window.history.replaceState(null, '', '/fixture.user/?secret=1');
    const runtime = new ContentRuntime({ doc: document, win: window, modules: FEATURE_MODULES, catalog: FEATURES });
    runtime.start();
    for (let i = 0; i < 20; i++) await new Promise((resolve) => setTimeout(resolve, 0));
    const report = runtime.diagnosticsReport();
    runtime.stop();
    expect(report.page).toBe('profile');
    expect(report.features.length).toBeGreaterThan(0);
    const text = JSON.stringify(report);
    expect(text).not.toContain('fixture.user');
    expect(text).not.toContain('secret');
  });
});
