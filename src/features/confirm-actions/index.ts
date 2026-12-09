/**
 * Confirm actions (FEATURES.md: confirm.actions). Asks before an accidental
 * like, double-click like, follow, unfollow, story like or comment. The
 * question appears beside the button that was pressed, says which action it
 * confirms (RyukGram v1.3.0: "Confirm-action dialogs now show which action
 * you're confirming"), and confirming performs the original action once.
 *
 * A capture-phase listener on the document runs before Instagram's own
 * handlers, so an unconfirmed action never reaches Instagram.
 */
import type { FeatureContext, FeatureModule } from '../../core/feature';
import {
  ACCEPT_REQUEST_TEXTS,
  CONFIRM_SELECTORS,
  DECLINE_REQUEST_TEXTS,
  FOLLOW_TEXTS,
  POST_COMMENT_TEXTS,
  SELECTORS,
  UNFOLLOW_TEXTS,
  VOICE_CLIP_LABELS,
} from '../../instagram/selectors';
import { CONFIRM_ACTIONS } from '../catalog';

export const HOST_NAME = 'confirm-actions';

export type ConfirmKind =
  | 'like'
  | 'double-click-like'
  | 'story-like'
  | 'follow'
  | 'unfollow'
  | 'comment'
  | 'repost'
  | 'call'
  | 'accept-request'
  | 'voice';

export const QUESTIONS: Record<ConfirmKind, { question: string; action: string }> = {
  like: { question: 'Like this post?', action: 'Like' },
  'double-click-like': { question: 'Like this post?', action: 'Like' },
  'story-like': { question: 'Like this story?', action: 'Like' },
  follow: { question: 'Follow this account?', action: 'Follow' },
  unfollow: { question: 'Unfollow this account?', action: 'Unfollow' },
  comment: { question: 'Post this comment?', action: 'Post' },
  repost: { question: 'Repost this to your followers?', action: 'Repost' },
  call: { question: 'Start a call?', action: 'Call' },
  'accept-request': { question: 'Accept this follow request?', action: 'Accept' },
  voice: { question: 'Record a voice message?', action: 'Record' },
};

export type ConfirmFlags = Record<'likes' | 'storyLikes' | 'follows' | 'unfollows' | 'comments' | 'reposts' | 'calls' | 'requests' | 'voice', boolean>;

interface Pending {
  kind: ConfirmKind;
  /** The element the action is performed on when confirmed. */
  target: HTMLElement;
  /** Where the question is anchored. */
  anchor: Element;
}

const STYLES = /* css */ `
:host { all: initial; position: fixed; inset: 0; z-index: 2147483001; pointer-events: none;
  font: 400 15px/1.35 system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #f4f4f6; }
.ask { position: fixed; pointer-events: auto; display: grid; gap: 12px; min-width: 220px; max-width: 280px; padding: 14px;
  border-radius: 14px; background: #000; box-shadow: inset 0 0 0 1px #2a2a2e, 0 16px 40px rgba(0,0,0,.8);
  animation: rise 160ms cubic-bezier(0.16, 1, 0.3, 1); }
.ask[hidden] { display: none; }
@keyframes rise { from { opacity: 0; transform: translateY(4px); } }
p { margin: 0; font-weight: 600; }
.row { display: flex; justify-content: flex-end; gap: 8px; }
button { font-family: inherit; font-weight: 600; font-size: 14px; line-height: 1; height: 34px; padding: 0 14px; border-radius: 10px; cursor: pointer; }
.cancel { border: 0; background: transparent; color: #f4f4f6; box-shadow: inset 0 0 0 1px #2a2a2e; }
.cancel:hover { box-shadow: inset 0 0 0 1px #3a3a40; background: #121214; }
.confirm { border: 0; background: #f4f4f6; color: #000; }
.confirm:hover { background: #fff; }
button:focus-visible { outline: 2px solid #b3afff; outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) { .ask { animation: none; } }
`;

function textOf(element: Element): string {
  return element.textContent?.replace(/\s+/g, ' ').trim() ?? '';
}

/** Which confirmable action, if any, a click on this element would perform. */
export function classify(
  target: Element,
  path: string,
  on: Partial<ConfirmFlags>,
): Pending | null {
  const clickable = target.closest<HTMLElement>(CONFIRM_SELECTORS.clickable);
  if (!clickable || clickable.closest('[data-instahost]')) return null;
  // A like control holds the Like heart and no other labelled icon.
  if (clickable.querySelector(CONFIRM_SELECTORS.likeIcon) && clickable.querySelectorAll('svg[aria-label]').length === 1) {
    const story = path.startsWith('/stories/');
    if (story ? on.storyLikes : on.likes) return { kind: story ? 'story-like' : 'like', target: clickable, anchor: clickable };
    return null;
  }
  const labels = Array.from(clickable.querySelectorAll('svg[aria-label]'), (svg) => svg.getAttribute('aria-label') ?? '');
  if (labels.length === 1) {
    if (on.reposts && CONFIRM_SELECTORS.repostLabels.includes(labels[0]!)) return { kind: 'repost', target: clickable, anchor: clickable };
    if (on.calls && CONFIRM_SELECTORS.callLabels.includes(labels[0]!)) return { kind: 'call', target: clickable, anchor: clickable };
    if (on.voice && path.startsWith('/direct/') && VOICE_CLIP_LABELS.includes(labels[0]!)) return { kind: 'voice', target: clickable, anchor: clickable };
  }
  const text = textOf(clickable);
  // "Confirm" means accept only in a follow-request row, beside its "Delete" button.
  if (on.requests && ACCEPT_REQUEST_TEXTS.has(text)) {
    const row = clickable.parentElement?.parentElement;
    const buttons = row ? Array.from(row.querySelectorAll(CONFIRM_SELECTORS.clickable)) : [];
    if (buttons.some((b) => b !== clickable && DECLINE_REQUEST_TEXTS.has(textOf(b)))) return { kind: 'accept-request', target: clickable, anchor: clickable };
  }
  if (on.follows && FOLLOW_TEXTS.has(text)) return { kind: 'follow', target: clickable, anchor: clickable };
  if (on.unfollows && UNFOLLOW_TEXTS.has(text)) return { kind: 'unfollow', target: clickable, anchor: clickable };
  if (on.comments && POST_COMMENT_TEXTS.has(text) && clickable.closest('form')?.querySelector(CONFIRM_SELECTORS.commentField)) {
    return { kind: 'comment', target: clickable, anchor: clickable };
  }
  return null;
}

/** The Like button of the post that holds `element`, for a double-click on its photo. */
function likeButtonOf(element: Element): HTMLElement | null {
  const post = element.closest(SELECTORS.postContainer);
  const icon = post?.querySelector(CONFIRM_SELECTORS.likeIcon);
  return icon?.closest<HTMLElement>(CONFIRM_SELECTORS.clickable) ?? null;
}

function startConfirmActions(ctx: FeatureContext): void {
  const { doc, win, scope, values } = ctx;
  const on = {
    likes: values[CONFIRM_ACTIONS.likes] === true,
    storyLikes: values[CONFIRM_ACTIONS.storyLikes] === true,
    follows: values[CONFIRM_ACTIONS.follows] === true,
    unfollows: values[CONFIRM_ACTIONS.unfollows] === true,
    comments: values[CONFIRM_ACTIONS.comments] === true,
    reposts: values[CONFIRM_ACTIONS.reposts] === true,
    calls: values[CONFIRM_ACTIONS.calls] === true,
    requests: values[CONFIRM_ACTIONS.requests] === true,
    voice: values[CONFIRM_ACTIONS.voice] === true,
  };

  const host = doc.createElement('div');
  host.setAttribute('data-instahost', HOST_NAME);
  const root = host.attachShadow({ mode: 'open' });
  const style = doc.createElement('style');
  style.textContent = STYLES;
  const ask = doc.createElement('div');
  ask.className = 'ask';
  ask.setAttribute('role', 'alertdialog');
  ask.setAttribute('aria-labelledby', 'ask-q');
  ask.hidden = true;
  const question = doc.createElement('p');
  question.id = 'ask-q';
  const row = doc.createElement('div');
  row.className = 'row';
  const cancel = doc.createElement('button');
  cancel.type = 'button';
  cancel.className = 'cancel';
  cancel.textContent = 'Cancel';
  const confirm = doc.createElement('button');
  confirm.type = 'button';
  confirm.className = 'confirm';
  row.append(cancel, confirm);
  ask.append(question, row);
  root.append(style, ask);
  doc.documentElement.append(host);
  scope.own(host);

  /** Elements whose next click is the confirmed action and must pass. */
  const allowOnce = new WeakSet<Element>();
  let pending: Pending | null = null;

  const close = (refocus: boolean) => {
    const was = pending;
    pending = null;
    ask.hidden = true;
    if (refocus && was && was.anchor instanceof HTMLElement) was.anchor.focus({ preventScroll: true });
  };

  const open = (next: Pending) => {
    pending = next;
    const { question: q, action } = QUESTIONS[next.kind];
    question.textContent = q;
    confirm.textContent = action;
    ask.hidden = false;
    // Beside the pressed button: above it when there is room, otherwise below.
    const rect = next.anchor.getBoundingClientRect();
    const box = ask.getBoundingClientRect();
    const width = box.width || 240;
    const height = box.height || 100;
    const left = Math.min(Math.max(8, rect.left + rect.width / 2 - width / 2), win.innerWidth - width - 8);
    const top = rect.top - height - 8 >= 8 ? rect.top - height - 8 : Math.min(rect.bottom + 8, win.innerHeight - height - 8);
    ask.style.left = `${Math.round(left)}px`;
    ask.style.top = `${Math.round(top)}px`;
    // Focus the safe choice: a repeated Enter or Space must not perform the action this exists to stop.
    cancel.focus({ preventScroll: true });
  };

  const intercept = (event: Event, found: Pending) => {
    event.preventDefault();
    event.stopImmediatePropagation();
    open(found);
  };

  scope.listen(
    doc,
    'click',
    (event) => {
      const target = event.target as Element | null;
      if (!target || event.composedPath().includes(host)) return;
      const clickable = target.closest?.(CONFIRM_SELECTORS.clickable);
      if (clickable && allowOnce.has(clickable)) {
        allowOnce.delete(clickable);
        return;
      }
      if (pending) close(false);
      const found = classify(target, win.location.pathname, on);
      if (found) intercept(event, found);
    },
    { capture: true },
  );

  // Keyboard activation of Instagram's div buttons does not always produce a click.
  scope.listen(
    doc,
    'keydown',
    (event) => {
      const key = (event as KeyboardEvent).key;
      const target = event.target as HTMLElement | null;
      if (!target || event.composedPath().includes(host)) return;
      if (on.comments && key === 'Enter' && !(event as KeyboardEvent).shiftKey && target.matches?.(CONFIRM_SELECTORS.commentField)) {
        const field = target as HTMLTextAreaElement;
        const post = Array.from(field.closest('form')?.querySelectorAll<HTMLElement>(CONFIRM_SELECTORS.clickable) ?? []).find(
          (b) => POST_COMMENT_TEXTS.has(textOf(b)),
        );
        if (field.value.trim() && post) intercept(event, { kind: 'comment', target: post, anchor: field });
        return;
      }
      if (key !== 'Enter' && key !== ' ') return;
      if (target.closest(CONFIRM_SELECTORS.clickable) && allowOnce.has(target.closest(CONFIRM_SELECTORS.clickable)!)) return;
      const found = classify(target, win.location.pathname, on);
      if (found) intercept(event, found);
    },
    { capture: true },
  );

  // A double click on a post's photo likes it on Instagram Web.
  scope.listen(
    doc,
    'dblclick',
    (event) => {
      if (!on.likes) return;
      const target = event.target as Element | null;
      if (!target || target.closest(CONFIRM_SELECTORS.clickable) || !target.closest('img, video')) return;
      const like = likeButtonOf(target);
      if (like) intercept(event, { kind: 'double-click-like', target: like, anchor: target.closest('img, video')! });
    },
    { capture: true },
  );

  /* The question's own controls. */
  scope.listen(cancel, 'click', () => close(true));
  scope.listen(confirm, 'click', () => {
    const was = pending;
    close(false);
    if (!was) return;
    allowOnce.add(was.target);
    was.target.click();
  });
  scope.listen(root, 'keydown', (event) => {
    if ((event as KeyboardEvent).key === 'Escape') {
      event.preventDefault();
      close(true);
    }
  });
  for (const type of ['click', 'keydown', 'pointerdown', 'mousedown']) {
    scope.listen(host, type, (event) => event.stopPropagation());
  }
  // Scrolling or a click elsewhere leaves the action undone.
  scope.listen(
    doc,
    'pointerdown',
    (event) => {
      if (pending && !event.composedPath().includes(host)) close(false);
    },
    { capture: true },
  );
  scope.listen(win, 'scroll', () => pending && close(false), { capture: true, passive: true });
}

export const confirmActionsModule: FeatureModule = {
  id: CONFIRM_ACTIONS.id,
  start: startConfirmActions,
};
