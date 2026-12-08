import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FeatureHost } from '../src/core/feature-host';
import { getLiveScopeCount } from '../src/core/scope';
import { resolveValues } from '../src/core/settings/resolve';
import type { ExtensionState } from '../src/core/settings/types';
import { ALL_SETTINGS, CONFIRM_ACTIONS, FEATURES } from '../src/features/catalog';
import { HOST_NAME } from '../src/features/confirm-actions';
import { FEATURE_MODULES } from '../src/features/runtime';
import { commentForm, feedPage, feedPost, followButtons } from './fixtures/instagram';

let host: FeatureHost;
let baselineScopes: number;
const state = (overrides: Record<string, boolean> = {}, killSwitch = false): ExtensionState => ({
  killSwitch,
  profileId: 'default',
  account: 'fixture.user',
  values: resolveValues({ [CONFIRM_ACTIONS.enabled]: true, ...overrides }, ALL_SETTINGS),
});
const q = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const shadow = () => document.documentElement.querySelector(`[data-instahost="${HOST_NAME}"]`)!.shadowRoot!;
const ask = () => shadow().querySelector<HTMLElement>('.ask')!;
const confirmButton = () => shadow().querySelector<HTMLButtonElement>('.confirm')!;
const cancelButton = () => shadow().querySelector<HTMLButtonElement>('.cancel')!;
type Listener = ReturnType<typeof vi.fn<(event: Event) => void>>;
let instagram: { like: Listener; follow: Listener; unfollow: Listener; post: Listener };

beforeEach(() => {
  history.replaceState(null, '', '/');
  document.body.innerHTML = feedPage(feedPost('AAA111')) + followButtons() + commentForm();
  instagram = {
    like: vi.fn<(event: Event) => void>(),
    follow: vi.fn<(event: Event) => void>(),
    unfollow: vi.fn<(event: Event) => void>(),
    post: vi.fn<(event: Event) => void>(),
  };
  q('[data-test="like-AAA111"]').addEventListener('click', instagram.like);
  q('[data-test="follow"]').addEventListener('click', instagram.follow);
  q('[data-test="unfollow"]').addEventListener('click', instagram.unfollow);
  q('[data-test="comment-post"]').addEventListener('click', instagram.post);
  baselineScopes = getLiveScopeCount();
  host = new FeatureHost(
    FEATURE_MODULES.filter((m) => m.id === CONFIRM_ACTIONS.id),
    FEATURES,
    { doc: document, win: window },
    { domDelayMs: 0 },
  );
});

afterEach(() => host.stopAll());

describe('Confirm actions', () => {
  it('is off by default', () => {
    host.apply({ ...state(), values: resolveValues({}, ALL_SETTINGS) });
    q('[data-test="like-AAA111"]').click();
    expect(instagram.like).toHaveBeenCalledTimes(1);
  });

  it('holds a like until confirmed, says what it confirms, then likes exactly once', () => {
    host.apply(state());
    q('[data-test="like-AAA111"]').click();
    expect(instagram.like).not.toHaveBeenCalled();
    expect(ask().hidden).toBe(false);
    expect(shadow().querySelector('p')!.textContent).toBe('Like this post?');
    expect(confirmButton().textContent).toBe('Like');
    // Focus starts on the safe choice, so a repeated Enter cannot confirm by accident.
    expect(shadow().activeElement).toBe(cancelButton());
    confirmButton().click();
    expect(instagram.like).toHaveBeenCalledTimes(1);
    expect(ask().hidden).toBe(true);
    // The next click asks again.
    q('[data-test="like-AAA111"]').click();
    expect(instagram.like).toHaveBeenCalledTimes(1);
  });

  it('a second Enter by keyboard lands on Cancel, never on the action', () => {
    host.apply(state());
    const unfollow = q('[data-test="unfollow"]');
    unfollow.focus();
    unfollow.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(ask().hidden).toBe(false);
    (shadow().activeElement as HTMLButtonElement).click(); // what Enter on the focused button does
    expect(instagram.unfollow).not.toHaveBeenCalled();
    expect(ask().hidden).toBe(true);
  });

  it('Cancel and Escape leave the action undone and return focus', () => {
    host.apply(state());
    q('[data-test="follow"]').click();
    expect(shadow().querySelector('p')!.textContent).toBe('Follow this account?');
    cancelButton().click();
    expect(instagram.follow).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(q('[data-test="follow"]'));
    q('[data-test="unfollow"]').click();
    confirmButton().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }));
    expect(ask().hidden).toBe(true);
    expect(instagram.unfollow).not.toHaveBeenCalled();
  });

  it('confirms follows and unfollows', () => {
    host.apply(state());
    q('[data-test="unfollow"]').click();
    expect(shadow().querySelector('p')!.textContent).toBe('Unfollow this account?');
    confirmButton().click();
    expect(instagram.unfollow).toHaveBeenCalledTimes(1);
  });

  it('asks before a story like in the story viewer, as its own option', () => {
    history.replaceState(null, '', '/stories/someone/123/');
    host.apply(state({ [CONFIRM_ACTIONS.likes]: false }));
    q('[data-test="like-AAA111"]').click();
    expect(shadow().querySelector('p')!.textContent).toBe('Like this story?');
    confirmButton().click();
    expect(instagram.like).toHaveBeenCalledTimes(1);
  });

  it('catches a double click on a post’s photo and likes through the post’s Like button', () => {
    host.apply(state());
    const instagramDouble = vi.fn<(event: Event) => void>();
    document.addEventListener('dblclick', instagramDouble);
    q('[data-test="post-AAA111"] img').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(instagramDouble).not.toHaveBeenCalled();
    confirmButton().click();
    expect(instagram.like).toHaveBeenCalledTimes(1);
    document.removeEventListener('dblclick', instagramDouble);
  });

  it('confirms comments by button and by Enter, only when that option is on', () => {
    host.apply(state());
    q('[data-test="comment-post"]').click();
    expect(instagram.post).toHaveBeenCalledTimes(1); // comments are off by default
    host.apply(state({ [CONFIRM_ACTIONS.comments]: true }));
    q<HTMLTextAreaElement>('[data-test="comment-field"]').value = 'nice';
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    q('[data-test="comment-field"]').dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(true);
    expect(shadow().querySelector('p')!.textContent).toBe('Post this comment?');
    confirmButton().click();
    expect(instagram.post).toHaveBeenCalledTimes(2);
  });

  it('confirms reposts and calls, each once after confirming', () => {
    document.body.insertAdjacentHTML(
      'beforeend',
      `<div role="button" data-test="repost"><svg aria-label="Repost"></svg></div>
       <div role="button" data-test="call"><svg aria-label="Video call"></svg></div>`,
    );
    const repost = vi.fn();
    const call = vi.fn();
    q('[data-test="repost"]').addEventListener('click', repost);
    q('[data-test="call"]').addEventListener('click', call);
    host.apply(state());
    q('[data-test="repost"]').click();
    expect(repost).not.toHaveBeenCalled();
    expect(shadow().querySelector('p')!.textContent).toBe('Repost this to your followers?');
    confirmButton().click();
    expect(repost).toHaveBeenCalledTimes(1);
    q('[data-test="call"]').click();
    expect(shadow().querySelector('p')!.textContent).toBe('Start a call?');
    cancelButton().click();
    expect(call).not.toHaveBeenCalled();
  });

  it('confirms accepting a follow request only in a request row, as an opt-in option', () => {
    document.body.insertAdjacentHTML(
      'beforeend',
      `<div class="request"><a href="/asker/">asker</a><div><button type="button" data-test="accept">Confirm</button></div><div><button type="button">Delete</button></div></div>
       <div role="dialog"><div><button type="button" data-test="other-confirm">Confirm</button></div></div>`,
    );
    const accept = vi.fn();
    const other = vi.fn();
    q('[data-test="accept"]').addEventListener('click', accept);
    q('[data-test="other-confirm"]').addEventListener('click', other);
    host.apply(state());
    q('[data-test="accept"]').click();
    expect(accept).toHaveBeenCalledTimes(1); // off by default
    host.apply(state({ [CONFIRM_ACTIONS.requests]: true }));
    q('[data-test="accept"]').click();
    expect(shadow().querySelector('p')!.textContent).toBe('Accept this follow request?');
    confirmButton().click();
    expect(accept).toHaveBeenCalledTimes(2);
    q('[data-test="other-confirm"]').click();
    expect(other).toHaveBeenCalledTimes(1);
  });

  it('asks only about the chosen actions', () => {
    host.apply(state({ [CONFIRM_ACTIONS.follows]: false }));
    q('[data-test="follow"]').click();
    expect(instagram.follow).toHaveBeenCalledTimes(1);
  });

  it('turning it off or pausing removes the question and every listener', () => {
    host.apply(state());
    q('[data-test="like-AAA111"]').click();
    host.apply(state({ [CONFIRM_ACTIONS.enabled]: false }));
    expect(document.documentElement.querySelector(`[data-instahost="${HOST_NAME}"]`)).toBeNull();
    q('[data-test="like-AAA111"]').click();
    expect(instagram.like).toHaveBeenCalledTimes(1);
    host.apply(state());
    host.apply(state({}, true));
    q('[data-test="like-AAA111"]').click();
    expect(instagram.like).toHaveBeenCalledTimes(2);
    expect(getLiveScopeCount()).toBe(baselineScopes);
  });
});
