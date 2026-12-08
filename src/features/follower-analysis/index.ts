/**
 * Follower analysis (FEATURES.md: analyzer.followers). On the signed-in
 * account's own profile page, a "Follower analysis" button opens an InstaHost
 * dialog. "Scan now" reads the account's own followers and following with
 * conservative pacing (src/instagram/friendships.ts), keeps the result as a
 * snapshot for this account (snapshots.ts) and shows who does not follow back,
 * who follows you that you do not follow, and new and lost followers since
 * the previous scan. Only reading: no follow or unfollow actions are made.
 */
import type { FeatureContext, FeatureModule } from '../../core/feature';
import { scanList, ScanError, sleep, type FriendUser } from '../../instagram/friendships';
import { MediaApi, pageFetch } from '../../instagram/media-api';
import { PROFILE } from '../../instagram/selectors';
import { INJECTED_CONTROL_STYLES } from '../../ui/control-styles';
import { createIcon } from '../../ui/icons';
import { FOLLOWER_ANALYSIS } from '../catalog';
import { profileFromPath } from '../profile-tools';
import { addSnapshot, analyze, loadSnapshots, toPairs, type Pair, type Snapshot } from './snapshots';

export const BUTTON_NAME = 'follower-analysis';
const BUTTON_SELECTOR = `[data-instahost-control="${BUTTON_NAME}"]`;
export const DIALOG_HOST = 'follower-analysis-dialog';
const SHOWN = 100;

export const SCAN_ERRORS: Record<ScanError['code'], string> = {
  cancelled: 'Scan cancelled.',
  'rate-limited': 'Instagram asked InstaHost to slow down several times, so the scan stopped. Try again later.',
  'too-large': 'This account has more than 10,000 followers or following, more than InstaHost reads.',
  'not-signed-in': 'Instagram did not allow the request. Check that you are signed in.',
  unexpected: 'Instagram answered in an unexpected way, so the scan stopped.',
  network: 'Instagram could not be reached, so the scan stopped.',
};

const DIALOG_STYLES = /* css */ `
:host { all: initial; position: fixed; inset: 0; z-index: 2147483002; display: grid; place-items: center;
  font: 400 14px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #f4f4f6; }
/* The host's own display would otherwise override [hidden] and leave an invisible layer over the page. */
:host([hidden]) { display: none !important; }
.backdrop { position: absolute; inset: 0; background: rgba(0,0,0,.6); }
.dialog { position: relative; display: grid; gap: 14px; width: min(520px, calc(100vw - 32px)); max-height: calc(100vh - 64px);
  overflow: auto; padding: 20px; border-radius: 16px; background: #000; box-shadow: inset 0 0 0 1px #2a2a2e, 0 16px 40px rgba(0,0,0,.8); }
h2 { margin: 0; font-size: 17px; font-weight: 600; }
h3 { margin: 0; font-size: 14px; font-weight: 600; }
p { margin: 0; }
.muted { color: #a1a1aa; }
.row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
button { font: inherit; font-weight: 600; height: 34px; padding: 0 14px; border-radius: 10px; cursor: pointer; border: 0;
  background: transparent; color: #f4f4f6; box-shadow: inset 0 0 0 1px #2a2a2e; }
button.primary { background: #f4f4f6; color: #000; box-shadow: none; }
button:hover { background: #121214; }
button.primary:hover { background: #fff; }
button:focus-visible, a:focus-visible, summary:focus-visible { outline: 2px solid #b3afff; outline-offset: 2px; }
button[disabled] { opacity: .5; cursor: default; }
details { border-top: 1px solid #2a2a2e; padding-top: 10px; }
summary { cursor: pointer; font-weight: 600; }
ul { margin: 8px 0 0; padding: 0; list-style: none; display: grid; gap: 4px; }
a { color: #f4f4f6; text-decoration: none; }
a:hover { text-decoration: underline; }
.close { position: absolute; top: 12px; right: 12px; width: 34px; padding: 0; }
`;

function startFollowerAnalysis(ctx: FeatureContext): void {
  const { doc, scope, dom, nav, account } = ctx;
  if (!account) return;
  const api = new MediaApi({ fetch: pageFetch() });
  const fetch = pageFetch();
  let scanning: AbortController | null = null;
  let progress = '';

  // --- Dialog -----------------------------------------------------------
  const host = doc.createElement('div');
  host.setAttribute('data-instahost', DIALOG_HOST);
  host.hidden = true;
  const root = host.attachShadow({ mode: 'open' });
  const style = doc.createElement('style');
  style.textContent = DIALOG_STYLES;
  const backdrop = doc.createElement('div');
  backdrop.className = 'backdrop';
  const dialog = doc.createElement('div');
  dialog.className = 'dialog';
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-labelledby', 'fa-title');
  root.append(style, backdrop, dialog);
  scope.own(host);
  let opener: HTMLElement | null = null;

  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string) => {
    const node = doc.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  };

  const list = (title: string, pairs: Pair[] | null, empty: string): HTMLElement => {
    const details = el('details');
    const summary = el('summary', pairs === null ? `${title}: after your next scan` : `${title}: ${pairs.length}`);
    details.append(summary);
    if (pairs === null) return details;
    if (pairs.length === 0) {
      details.append(el('p', empty, 'muted'));
      return details;
    }
    const ul = el('ul');
    for (const [, username] of pairs.slice(0, SHOWN)) {
      const li = el('li');
      const a = el('a', `@${username}`);
      a.href = `/${encodeURIComponent(username)}/`;
      li.append(a);
      ul.append(li);
    }
    details.append(ul);
    if (pairs.length > SHOWN) details.append(el('p', `And ${pairs.length - SHOWN} more.`, 'muted'));
    return details;
  };

  const render = (snapshots: Snapshot[], message = '') => {
    const close = el('button', '×', 'close');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close');
    close.addEventListener('click', () => closeDialog());
    const title = el('h2', 'Follower analysis');
    title.id = 'fa-title';
    const intro = el(
      'p',
      'Reads your own followers and following, slowly, the way Instagram’s own lists do, and compares them. Results stay in this browser for this account only. InstaHost never follows or unfollows anyone.',
      'muted',
    );
    const status = el('p', scanning ? progress : message);
    status.setAttribute('role', 'status');
    const actions = el('div', undefined, 'row');
    if (scanning) {
      const cancel = el('button', 'Cancel scan');
      cancel.type = 'button';
      cancel.addEventListener('click', () => scanning?.abort());
      actions.append(cancel);
    } else {
      const start = el('button', snapshots.length ? 'Scan again' : 'Scan now', 'primary');
      start.type = 'button';
      start.addEventListener('click', () => void scan());
      actions.append(start);
    }
    const parts: HTMLElement[] = [close, title, intro, actions, status];
    const latest = snapshots[0];
    if (latest) {
      const result = analyze(latest, snapshots[1] ?? null);
      parts.push(
        el('p', `Last scan ${new Date(latest.at).toLocaleString()}: ${latest.followers.length} followers, ${latest.following.length} following.`, 'muted'),
        list('Not following you back', result.notFollowingBack, 'Everyone you follow follows you back.'),
        list('Following you, not followed back', result.fans, 'You follow everyone who follows you.'),
        list('New followers since the previous scan', result.newFollowers, 'No new followers.'),
        list('Lost followers since the previous scan', result.lostFollowers, 'No one stopped following you.'),
      );
    }
    const focusedLabel = (root.activeElement as HTMLElement | null)?.textContent;
    dialog.replaceChildren(...parts);
    // Keep focus on the action button across re-renders.
    const again = Array.from(dialog.querySelectorAll('button')).find((b) => b.textContent === focusedLabel);
    (again ?? actions.querySelector('button'))?.focus();
  };

  const openDialog = async (from: HTMLElement) => {
    opener = from;
    if (!host.isConnected) doc.documentElement.append(host);
    host.hidden = false;
    render(await loadSnapshots(account));
  };
  const closeDialog = () => {
    host.hidden = true;
    opener?.focus();
  };
  backdrop.addEventListener('click', closeDialog);
  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      closeDialog();
    }
  });

  const scan = async () => {
    if (scanning) return;
    const controller = new AbortController();
    scanning = controller;
    scope.add(() => controller.abort());
    progress = 'Finding your account…';
    render(await loadSnapshots(account));
    const show = (text: string) => {
      progress = text;
      const status = dialog.querySelector('[role="status"]');
      if (status) status.textContent = text;
    };
    try {
      const info = await api.profileInfo(account);
      if (!info.id) throw new ScanError('unexpected');
      const read = (kind: 'followers' | 'following'): Promise<FriendUser[]> =>
        scanList({
          fetch,
          userId: info.id!,
          kind,
          signal: controller.signal,
          sleep,
          onProgress: (count) => show(`Reading ${kind}… ${count}`),
        });
      const followers = await read('followers');
      const following = await read('following');
      const snapshots = await addSnapshot(account, { at: Date.now(), followers: toPairs(followers), following: toPairs(following) });
      scanning = null;
      if (!scope.disposed) render(snapshots, 'Scan complete.');
    } catch (error) {
      scanning = null;
      if (scope.disposed) return;
      const code = error instanceof ScanError ? error.code : 'unexpected';
      if (code !== 'cancelled') ctx.warn(`follower analysis: ${code}`);
      render(await loadSnapshots(account), SCAN_ERRORS[code]);
    }
  };

  // --- Button on the own profile ------------------------------------------
  const ensureButton = () => {
    if (profileFromPath(nav.url.pathname) !== account) return;
    const header = doc.querySelector(PROFILE.header);
    if (!header || header.querySelector(BUTTON_SELECTOR)) return;
    const button = doc.createElement('button');
    button.type = 'button';
    button.className = 'ih-control';
    button.setAttribute('data-instahost', '');
    button.setAttribute('data-instahost-control', BUTTON_NAME);
    button.setAttribute('aria-haspopup', 'dialog');
    button.setAttribute('aria-label', 'Follower analysis');
    button.title = 'Follower analysis (InstaHost)';
    button.append(createIcon(doc, 'search'));
    header.append(button);
  };
  scope.add(() => {
    for (const button of Array.from(doc.querySelectorAll(BUTTON_SELECTOR))) button.remove();
  });
  scope.listen(
    doc,
    'click',
    (event) => {
      const button = (event.target as Element | null)?.closest?.<HTMLElement>(BUTTON_SELECTOR);
      if (!button) return;
      event.preventDefault();
      event.stopPropagation();
      void openDialog(button);
    },
    { capture: true },
  );
  scope.add(dom.subscribe(ensureButton));
  scope.add(
    nav.subscribe(() => {
      for (const button of Array.from(doc.querySelectorAll(BUTTON_SELECTOR))) button.remove();
      ensureButton();
    }),
  );
  ensureButton();
}

export const followerAnalysisModule: FeatureModule = {
  id: FOLLOWER_ANALYSIS.id,
  styles: `${INJECTED_CONTROL_STYLES}\n${BUTTON_SELECTOR} svg[data-icon='search'] { display: block; }`,
  start: startFollowerAnalysis,
};
