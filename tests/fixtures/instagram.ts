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

export function feedPage(...posts: string[]): string {
  return `<div id="ig-root"><nav><a href="/">Home</a><a href="/reels/">Reels</a></nav><main role="main"><div class="feed">${posts.join('')}</div></main></div>`;
}

export function reelsPage(...reels: string[]): string {
  return `<div id="ig-root"><nav><a href="/">Home</a></nav><main role="main"><div class="scroller">${reels.join('')}</div></main></div>`;
}

export function messagesPage(): string {
  return `<div id="ig-root"><nav><a href="/">Home</a></nav><main role="main"><section class="inbox"><div role="listitem">A conversation</div></section></main></div>`;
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
