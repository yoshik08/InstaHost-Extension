import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getLiveScopeCount, Scope } from '../src/core/scope';
import { ImageViewer, MAX_ZOOM, VIEWER_HOST } from '../src/ui/image-viewer';

let scope: Scope;
let opener: HTMLButtonElement;
const host = () => document.documentElement.querySelector<HTMLElement>(`[data-instahost="${VIEWER_HOST}"]`);
const root = () => host()!.shadowRoot!;
const dialog = () => root().querySelector<HTMLElement>('[role="dialog"]')!;
const named = (label: string) => root().querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
const key = (k: string, shiftKey = false) => dialog().dispatchEvent(new KeyboardEvent('keydown', { key: k, shiftKey, bubbles: true, cancelable: true }));
const IMAGE = { url: 'https://scontent.cdninstagram.com/v/pic.jpg', label: "@someone's profile picture" };

beforeEach(() => {
  document.body.innerHTML = '<button id="opener">Open</button>';
  opener = document.querySelector('#opener')!;
  scope = new Scope();
});
afterEach(() => scope.dispose());

describe('image viewer', () => {
  it('opens as a named modal dialog with focus on Close, and closes back to the opener', () => {
    const viewer = new ImageViewer(document, scope);
    expect(host()!.hidden).toBe(true);
    viewer.open(IMAGE, opener);
    expect(host()!.hidden).toBe(false);
    expect(dialog().getAttribute('aria-modal')).toBe('true');
    expect(root().querySelector('h2')!.textContent).toBe(IMAGE.label);
    expect(root().querySelector('img')!.alt).toBe(IMAGE.label);
    expect(root().activeElement).toBe(named('Close'));
    named('Close').click();
    expect(viewer.isOpen).toBe(false);
    expect(root().querySelector('img')!.hasAttribute('src')).toBe(false);
    expect(document.activeElement).toBe(opener);
  });

  it('zooms with buttons, keys and a click on the image, within limits, and fits again', () => {
    const viewer = new ImageViewer(document, scope);
    viewer.open(IMAGE, opener);
    expect(named('Zoom out').disabled).toBe(true);
    expect(named('Fit to window').disabled).toBe(true);
    named('Zoom in').click();
    expect(viewer.zoom).toBe(1.5);
    expect(root().querySelector('.level')!.textContent).toBe('150%');
    key('+');
    expect(viewer.zoom).toBe(2.25);
    key('-');
    expect(viewer.zoom).toBe(1.5);
    key('0');
    expect(viewer.zoom).toBe(1);
    root().querySelector('img')!.click();
    expect(viewer.zoom).toBe(2);
    root().querySelector('img')!.click();
    expect(viewer.zoom).toBe(1);
    for (let i = 0; i < 10; i++) key('+');
    expect(viewer.zoom).toBe(MAX_ZOOM);
    expect(named('Zoom in').disabled).toBe(true);
  });

  it('keeps focus inside when a pressed button disables itself', () => {
    const viewer = new ImageViewer(document, scope);
    viewer.open(IMAGE, opener);
    named('Zoom in').click();
    named('Fit to window').focus();
    named('Fit to window').click();
    expect(viewer.zoom).toBe(1);
    expect(root().activeElement).toBe(dialog());
  });

  it('pans with the arrow keys only when zoomed, within bounds', () => {
    const viewer = new ImageViewer(document, scope);
    viewer.open(IMAGE, opener);
    key('ArrowLeft');
    expect(viewer.offset).toEqual({ x: 0, y: 0 });
    viewer.zoomTo(2);
    key('ArrowLeft');
    key('ArrowUp');
    expect(viewer.offset).toEqual({ x: 60, y: 60 });
    for (let i = 0; i < 20; i++) key('ArrowRight');
    expect(viewer.offset.x).toBeGreaterThanOrEqual(-200);
    key('0');
    expect(viewer.offset).toEqual({ x: 0, y: 0 });
  });

  it('traps Tab among its enabled buttons, and Escape closes', () => {
    const viewer = new ImageViewer(document, scope);
    viewer.open(IMAGE, opener);
    viewer.zoomTo(2);
    named('Close').focus();
    key('Tab');
    expect(root().activeElement).toBe(named('Zoom out'));
    key('Tab', true);
    key('Tab', true);
    expect(root().activeElement).toBe(named('Fit to window'));
    key('Escape');
    expect(viewer.isOpen).toBe(false);
  });

  it('closes on a backdrop click, keeps keys from Instagram, explains a broken image, and cleans up', () => {
    const viewer = new ImageViewer(document, scope);
    let pageKeys = 0;
    document.addEventListener('keydown', () => pageKeys++);
    viewer.open(IMAGE, opener);
    key('+');
    expect(pageKeys).toBe(0);
    root().querySelector('img')!.dispatchEvent(new Event('error'));
    expect(root().querySelector('.error')!.textContent).toBe("Couldn't load the picture.");
    root().querySelector<HTMLElement>('.backdrop')!.click();
    expect(viewer.isOpen).toBe(false);
    viewer.open(IMAGE, opener);
    expect(root().querySelector('.error')).toBeNull();
    const before = getLiveScopeCount();
    scope.dispose();
    expect(host()).toBeNull();
    expect(getLiveScopeCount()).toBeLessThan(before);
  });
});
