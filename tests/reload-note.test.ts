// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { showReloadNote } from '../src/ui/reload-note';

afterEach(() => {
  document.documentElement.querySelectorAll('[data-instahost-reload-note]').forEach((n) => n.remove());
  vi.useRealTimers();
});

describe('note after InstaHost was reloaded under a tab', () => {
  it('appears once, and goes away by itself', () => {
    vi.useFakeTimers();
    showReloadNote(document);
    showReloadNote(document);
    expect(document.querySelectorAll('[data-instahost-reload-note]')).toHaveLength(1);
    vi.advanceTimersByTime(15_000);
    expect(document.querySelector('[data-instahost-reload-note]')).toBeNull();
  });

  it('is not shown in a background tab', () => {
    const spy = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    showReloadNote(document);
    expect(document.querySelector('[data-instahost-reload-note]')).toBeNull();
    spy.mockRestore();
  });
});
