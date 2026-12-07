/**
 * Synthetic Instagram Web markup. Modeled on the structure the selectors rely
 * on (article, labelled action icons, timestamp permalink, Reels viewer items
 * with a video and an action column). Not captured from live Instagram:
 * see TESTING.md for the outstanding live comparison.
 */

export interface PostOptions {
  /** href of the timestamp permalink. */
  href?: string;
  /** Accessible labels for Like and Share; use non-English labels to test the fallback. */
  likeLabel?: string;
  shareLabel?: string;
}

export function feedPost(id: string, options: PostOptions = {}): string {
  const href = options.href ?? `/p/${id}/`;
  const like = options.likeLabel ?? 'Like';
  const share = options.shareLabel ?? 'Share Post';
  return `
  <article data-test="post-${id}">
    <div class="header">
      <a href="/someone/">someone</a>
      <a class="permalink" href="${href}"><time datetime="2026-12-01T10:00:00.000Z">6d</time></a>
      <div role="button"><svg aria-label="More options"></svg></div>
    </div>
    <div class="media"><img alt="Photo by someone" src="data:,"></div>
    <div><section>
      <div class="row" data-test="row-${id}">
        <span><div role="button" data-test="like-${id}"><svg aria-label="${like}"></svg></div></span>
        <span><div role="button"><svg aria-label="Comment"></svg></div></span>
        <div role="button" data-test="share-${id}"><svg aria-label="${share}"></svg></div>
      </div>
      <div><div role="button"><svg aria-label="Save"></svg></div></div>
    </section></div>
    <a href="${href.split('?')[0]}comments/">View all 12 comments</a>
  </article>`;
}

export interface ReelOptions {
  /** A permalink to the reel itself inside the item, if Instagram renders one. */
  selfHref?: string;
  likeLabel?: string;
}

export function reelItem(id: string, options: ReelOptions = {}): string {
  const like = options.likeLabel ?? 'Like';
  const self = options.selfHref ? `<a class="self" href="${options.selfHref}">Open</a>` : '';
  return `
  <div class="reel" data-test="reel-${id}">
    <div class="player"><video src="data:,"></video></div>
    <div class="column" data-test="column-${id}">
      <div><div role="button"><svg aria-label="${like}"></svg></div><span>1,204</span></div>
      <div><div role="button"><svg aria-label="Comment"></svg></div><span>88</span></div>
      <div data-test="share-${id}"><div role="button"><svg aria-label="Share"></svg></div></div>
      <div><div role="button"><svg aria-label="Save"></svg></div></div>
      <div><div role="button"><svg aria-label="More"></svg></div></div>
    </div>
    <a href="/reels/audio/1234567890/">Original audio</a>
    ${self}
  </div>`;
}

/** The account the page builders below show as signed in, unless told otherwise. */
export const FIXTURE_ACCOUNT = 'fixture.user';

/**
 * Instagram's navigation bar: the desktop sidebar, or the bottom bar of a
 * narrow window. The profile entry links to `/<username>/` and shows the
 * profile picture. `account: null` renders a bar without a profile entry.
 */
export function navBar(account: string | null = FIXTURE_ACCOUNT, layout: 'sidebar' | 'bottom' = 'sidebar'): string {
  const profile = account
    ? `<div><a href="/${account}/" role="link" data-test="nav-profile"><span><img alt="${account}'s profile picture" src="data:,"></span><span>Profile</span></a></div>`
    : '';
  if (layout === 'bottom') {
    return `<div class="bottom-bar" data-test="nav">
      <div><a href="/" role="link"><svg aria-label="Home"></svg></a></div>
      <div><a href="/explore/" role="link"><svg aria-label="Explore"></svg></a></div>
      <div><a href="/reels/" role="link"><svg aria-label="Reels"></svg></a></div>
      <div><div role="button"><svg aria-label="New post"></svg></div></div>
      ${profile}
    </div>`;
  }
  return `<div class="sidebar" data-test="nav"><div class="sidebar-links">
    <div><a href="/" role="link"><svg aria-label="Home"></svg><span>Home</span></a></div>
    <div><div role="button"><svg aria-label="Search"></svg><span>Search</span></div></div>
    <div><a href="/explore/" role="link"><svg aria-label="Explore"></svg><span>Explore</span></a></div>
    <div><a href="/reels/" role="link"><svg aria-label="Reels"></svg><span>Reels</span></a></div>
    <div><a href="/direct/inbox/" role="link"><svg aria-label="Messenger"></svg><span>Messages</span></a></div>
    <div><div role="button"><svg aria-label="Notifications"></svg><span>Notifications</span></div></div>
    <div><div role="button"><svg aria-label="New post"></svg><span>Create</span></div></div>
    ${profile}
  </div><div class="sidebar-more">
    <a href="https://www.threads.com/" role="link"><svg aria-label="Threads"></svg><span>Threads</span></a>
    <div role="button"><svg aria-label="Settings"></svg><span>More</span></div>
  </div></div>`;
}

export function feedPageAs(account: string | null, ...posts: string[]): string {
  return `<div id="ig-root">${navBar(account)}<main role="main"><div class="feed">${posts.join('')}</div></main></div>`;
}

export function feedPage(...posts: string[]): string {
  return feedPageAs(FIXTURE_ACCOUNT, ...posts);
}

export function reelsPage(...reels: string[]): string {
  return `<div id="ig-root">${navBar()}<main role="main"><div class="scroller">${reels.join('')}</div></main></div>`;
}

export function messagesPage(): string {
  return `<div id="ig-root">${navBar()}<main role="main"><section class="inbox"><div role="listitem">A conversation</div></section></main></div>`;
}

/** The full-screen story viewer: no navigation bar. */
export function storyViewerPage(): string {
  return `<div id="ig-root"><section class="story-viewer" role="dialog"><a href="/someone/"><img alt="someone's profile picture" src="data:,"></a><video src="data:,"></video></section></div>`;
}

/** The signed-out login page: no navigation bar. */
export function loginPage(): string {
  return `<div id="ig-root"><main role="main"><form><input name="username" aria-label="Phone number, username, or email"><input name="password" type="password" aria-label="Password"><button type="submit">Log in</button></form></main></div>`;
}

/** Pretend `element` occupies the vertical center of the viewport (or not). */
export function placeInViewport(element: Element, centered: boolean, win: Window = window): void {
  const height = win.innerHeight || 768;
  const top = centered ? 0 : height * 2;
  const rect = {
    x: 0,
    y: top,
    top,
    bottom: top + height,
    left: 0,
    right: 400,
    width: 400,
    height,
    toJSON: () => ({}),
  } as DOMRect;
  element.getBoundingClientRect = () => rect;
}

/** A Messages thread: a video message, a shared post, and a composer whose heart is labelled "Like". */
export function messagesThread(): string {
  return `<div id="ig-root"><main role="main"><section class="thread">
    <div class="messages">
      <div class="message"><video src="data:,"></video></div>
      <div class="message"><a href="/p/SHARED11/">Shared post</a></div>
    </div>
    <div class="composer">
      <div role="button"><svg aria-label="Emoji"></svg></div>
      <div role="button"><svg aria-label="Voice Clip"></svg></div>
      <div role="button"><svg aria-label="Add Photo or Video"></svg></div>
      <div role="button"><svg aria-label="Like"></svg></div>
    </div>
  </section></main></div>`;
}

/**
 * Instagram-like color variables: light by default, dark under
 * `html.__fb-dark-mode`. Modeled on the variable names in
 * src/instagram/selectors.ts (THEME_VARIABLES), not captured from live
 * Instagram. Includes a light "background" in dark mode and a translucent one,
 * which the OLED theme must leave alone.
 */
export const THEME_FIXTURE_CSS = `
:root {
  --ig-primary-background: 255, 255, 255;
  --ig-secondary-background: 250, 250, 250;
  --ig-elevated-background: 255, 255, 255;
  --ig-primary-text: 0, 0, 0;
  --web-wash: #f0f2f5;
}
:root.__fb-dark-mode {
  --ig-primary-background: 0, 0, 0;
  --ig-secondary-background: 18, 18, 18;
  --ig-banner-background: 18, 18, 18;
  --ig-elevated-background: 38, 38, 38;
  --ig-primary-text: 245, 245, 245;
  --web-wash: #18191a;
  --card-background: #262626;
  --surface-background: #e4e6eb;
  --popover-background: rgba(38, 38, 38, 0.9);
}`;
