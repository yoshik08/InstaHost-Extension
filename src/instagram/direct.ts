/**
 * Addresses and names in Messages and the story viewer: thread ids from
 * /direct/t/<id>/, story owners from /stories/<username>/, the other person
 * in a chat, and the owner of a stories-tray item. Paths are not localized;
 * the tray label ("Story by …") is English. Modeled, not captured.
 */
import { GHOST_PAGE, RESERVED_ROOT_PATHS } from './selectors';

const USERNAME = /^[a-z0-9._]{1,30}$/;

/** The story owner of /stories/<username>/…, never highlights. */
export function storyOwner(path: string): string | null {
  const match = /^\/stories\/([^/]+)\//.exec(path);
  if (!match) return null;
  const name = decodeURIComponent(match[1]!).toLowerCase();
  return name !== 'highlights' && USERNAME.test(name) ? name : null;
}

/** The thread id of /direct/t/<id>/. */
export function threadId(path: string): string | null {
  const match = /^\/direct\/t\/([^/]+)\/?/.exec(path);
  return match && /^[A-Za-z0-9_-]{1,64}$/.test(match[1]!) ? match[1]! : null;
}

/**
 * The other person in a one-to-one chat: the first profile link in the
 * conversation that is not your own and not inside a list. Instagram shows the
 * inbox (and its Notes) beside the conversation, and the messages themselves
 * are a list; the conversation's header is neither.
 */
export function threadPeer(doc: Document, own: string | null = null): string | null {
  for (const link of Array.from(doc.querySelectorAll<HTMLAnchorElement>(GHOST_PAGE.threadProfileLink))) {
    if (link.closest(`[data-instahost], ${GHOST_PAGE.notPeerContainer}`)) continue;
    const href = link.getAttribute('href') ?? '';
    const match = /^\/([^/?#]+)\/?$/.exec(href);
    if (!match) continue;
    const name = match[1]!.toLowerCase();
    if (USERNAME.test(name) && !RESERVED_ROOT_PATHS.has(name) && name !== own) return name;
  }
  return null;
}

/** Owner of a stories-tray item, from its link or its "Story by …" label. */
export function trayOwner(item: Element): string | null {
  const href = item.getAttribute('href');
  if (href) return storyOwner(href.endsWith('/') ? href : `${href}/`);
  const label = /^Story by ([A-Za-z0-9._]{1,30})/.exec(item.getAttribute('aria-label') ?? '');
  return label ? label[1]!.toLowerCase() : null;
}
