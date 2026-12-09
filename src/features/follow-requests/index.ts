/**
 * Follow requests log (FEATURES.md: profile.follow-requests-log and
 * profile.declined-warning).
 *
 * - When a Follow button you press turns into "Requested", the account is
 *   logged as pending, for the confirmed Instagram account only.
 * - On the profile of an account with a pending request, the header button
 *   tells how it ended: "Following" (accepted) or "Follow" again (no longer
 *   pending: declined, withdrawn or expired; Instagram does not say which).
 * - With "Tell me when a request ended", that profile shows a short note with
 *   the date of the request and a Forget button.
 */
import type { FeatureContext, FeatureModule } from '../../core/feature';
import { FOLLOW_STATE as SELECT, PROFILE } from '../../instagram/selectors';
import { FOLLOW_REQUESTS } from '../catalog';
import { profileFromPath } from '../profile-tools';
import { forgetRequest, loadRequests, recordRequest, settleRequest, type FollowRequest } from './log';

export const NOTE_NAME = 'follow-request-note';
const CLICKABLE = 'button, [role="button"]';
const USERNAME = /^[a-z0-9._]{1,30}$/;

function textOf(element: Element): string {
  return element.textContent?.replace(/\s+/g, ' ').trim() ?? '';
}

/** The account a Follow button belongs to: the profile page's own, or the one row link beside it. */
export function accountForButton(button: Element, path: string): string | null {
  const header = button.closest(PROFILE.header);
  const own = profileFromPath(path);
  if (header && own) return own;
  let node: Element | null = button.parentElement;
  for (let depth = 0; node && depth < 6; depth++, node = node.parentElement) {
    const names = new Set(
      Array.from(node.querySelectorAll('a[href^="/"]'))
        .map((a) => /^\/([^/?#]+)\/?$/.exec(a.getAttribute('href') ?? '')?.[1]?.toLowerCase() ?? '')
        .filter((name) => USERNAME.test(name)),
    );
    if (names.size === 1) return [...names][0]!;
    if (names.size > 1) return null;
  }
  return null;
}

/** What the profile header's follow button says now: requested, following, follow, or unknown. */
export function headerFollowState(doc: Document): 'requested' | 'following' | 'follow' | null {
  const header = doc.querySelector(PROFILE.header);
  if (!header) return null;
  for (const control of Array.from(header.querySelectorAll(CLICKABLE))) {
    if (control.closest('[data-instahost]')) continue;
    const text = textOf(control);
    if (SELECT.requested.includes(text)) return 'requested';
    if (SELECT.following.includes(text)) return 'following';
    if (SELECT.follow.includes(text)) return 'follow';
  }
  return null;
}

const STYLES = `
[data-instahost-control="${NOTE_NAME}"] {
  box-sizing: border-box; display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; margin: 12px 16px; padding: 10px 14px;
  border-radius: 12px; box-shadow: inset 0 0 0 1px color-mix(in srgb, currentColor 25%, transparent);
  font: 400 13px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif; color: inherit;
}
[data-instahost-control="${NOTE_NAME}"] p { margin: 0; flex: 1 1 240px; }
[data-instahost-control="${NOTE_NAME}"] button {
  all: unset; box-sizing: border-box; height: 28px; padding: 0 12px; border-radius: 14px; cursor: pointer; font-weight: 600;
  box-shadow: inset 0 0 0 1px color-mix(in srgb, currentColor 30%, transparent);
}
[data-instahost-control="${NOTE_NAME}"] button:focus-visible { outline: 2px solid #b3afff; outline-offset: 2px; }
`;

function startFollowRequests(ctx: FeatureContext): void {
  const { doc, scope, values, dom, nav, account } = ctx;
  // Per-account data only with a confirmed account.
  if (!account) return;
  const warningOn = values[FOLLOW_REQUESTS.warning] === true;
  let requests: FollowRequest[] = [];
  let checked: string | null = null;
  const dateText = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

  const note = scope.own(doc.createElement('div'));
  note.setAttribute('data-instahost', '');
  note.setAttribute('data-instahost-control', NOTE_NAME);
  note.setAttribute('role', 'status');
  const noteText = doc.createElement('p');
  const forget = doc.createElement('button');
  forget.type = 'button';
  forget.textContent = 'Forget';
  note.append(noteText, forget);
  let noteFor: string | null = null;
  scope.listen(forget, 'click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    const target = noteFor;
    note.remove();
    if (!target) return;
    requests = requests.filter((r) => r.username !== target);
    void forgetRequest(account, target).catch(() => ctx.warn('follow requests: not forgotten'));
  });

  const showNote = (entry: FollowRequest) => {
    const header = doc.querySelector(PROFILE.header);
    if (!warningOn || !header) return;
    noteFor = entry.username;
    noteText.textContent = `You asked to follow @${entry.username} on ${dateText.format(new Date(entry.at))}. That request is no longer pending: it may have been declined or withdrawn.`;
    forget.setAttribute('aria-label', `Forget the request to @${entry.username}`);
    if (note.previousElementSibling !== header) header.after(note);
  };

  /** On a profile, settle a pending request from what its header says. */
  const checkProfile = () => {
    const user = profileFromPath(nav.url.pathname);
    if (!user || user === account) {
      note.remove();
      checked = null;
      return;
    }
    const entry = requests.find((r) => r.username === user);
    if (!entry) {
      note.remove();
      return;
    }
    if (entry.state === 'ended') {
      showNote(entry);
      return;
    }
    if (checked === user || entry.state !== 'pending') return;
    const state = headerFollowState(doc);
    if (!state || state === 'requested') return;
    checked = user;
    const next: FollowRequest['state'] = state === 'following' ? 'accepted' : 'ended';
    requests = requests.map((r) => (r.username === user ? { ...r, state: next, changedAt: Date.now() } : r));
    void settleRequest(account, user, next).catch(() => ctx.warn('follow requests: not updated'));
    if (next === 'ended') showNote({ ...entry, state: next });
  };

  // A Follow click: after Instagram has changed the button, log the request if it now says "Requested".
  scope.listen(
    doc,
    'click',
    (event) => {
      const control = (event.target as Element | null)?.closest?.(CLICKABLE);
      if (!control || control.closest('[data-instahost]') || !SELECT.follow.includes(textOf(control))) return;
      const user = accountForButton(control, nav.url.pathname);
      if (!user || user === account) return;
      scope.timeout(() => {
        const nowRequested =
          (control.isConnected && SELECT.requested.includes(textOf(control))) ||
          (profileFromPath(nav.url.pathname) === user && headerFollowState(doc) === 'requested');
        if (!nowRequested) return;
        requests = [{ username: user, at: Date.now(), state: 'pending' }, ...requests.filter((r) => r.username !== user)];
        checked = user;
        note.remove();
        void recordRequest(account, user).catch(() => ctx.warn('follow requests: not saved'));
      }, SELECT.settleMs);
    },
    { capture: true },
  );

  void loadRequests(account).then((list) => {
    if (scope.disposed) return;
    requests = list;
    checkProfile();
  });
  scope.add(nav.subscribe(() => {
    checked = null;
    checkProfile();
  }));
  scope.add(dom.subscribe(() => {
    if (profileFromPath(nav.url.pathname)) checkProfile();
  }));
}

export const followRequestsModule: FeatureModule = {
  id: FOLLOW_REQUESTS.id,
  styles: STYLES,
  start: startFollowRequests,
};
