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
  /** srcset of the post's photo, as Instagram serves it (several widths). */
  photoSrcset?: string;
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
    <div class="media"><img alt="Photo by someone" src="data:,"${options.photoSrcset ? ` srcset="${options.photoSrcset}"` : ''}></div>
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
  withCaptionOverlay?: boolean;
}

export function reelItem(id: string, options: ReelOptions = {}): string {
  const like = options.likeLabel ?? 'Like';
  const self = options.selfHref ? `<a class="self" href="${options.selfHref}">Open</a>` : '';
  return `
  <div class="reel" data-test="reel-${id}">
    <div class="player">${options.withCaptionOverlay ? videoBlock(id, true) : '<video src="data:,"></video>'}</div>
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

/** A post Instagram labels "Sponsored" under the author's name. */
export function sponsoredPost(id: string): string {
  return feedPost(id).replace('<a href="/someone/">someone</a>', '<a href="/brand/">brand</a><span>Sponsored</span>');
}

/** A post from an account you do not follow, labelled "Suggested for you". */
export function suggestedPost(id: string): string {
  return feedPost(id).replace('<div class="header">', '<div class="header"><span>Suggested for you</span>');
}

/** The "Suggested for you" list of people to follow, as Instagram inserts it between posts or in the side column. */
export function suggestedAccounts(): string {
  return `<div class="suggestions" data-test="suggestions"><div><span>Suggested for you</span><a href="/explore/people/">See all</a></div>
    <div><a href="/one/">one</a><button type="button">Follow</button></div>
    <div><a href="/two/">two</a><button type="button">Follow</button></div>
    <div><a href="/three/">three</a><button type="button">Follow</button></div></div>`;
}

/** Meta AI and Threads promotions. */
export function promotions(): string {
  return `<div data-test="promos"><div role="button" aria-label="Ask Meta AI"><svg aria-label="Meta AI"></svg></div>
    <a href="https://www.threads.com/" data-test="threads-promo">Threads</a></div>`;
}

/** A positioned player with modeled Instagram controls and an optional reel caption overlay. */
export function videoBlock(id: string, withReelCaption = false): string {
  const dimensions = withReelCaption ? ';width:360px;height:480px' : '';
  const muteInset = withReelCaption ? 16 : 12;
  const caption = withReelCaption ? `<div data-test="caption-${id}" style="position:absolute;left:12px;bottom:12px;width:180px">
    <p>A summer evening in the city</p>
    <a href="/reels/audio/1234567890/" aria-label="Original audio">Original audio</a>
  </div>` : '';
  return `<div class="video-wrap" data-test="video-${id}" style="position:relative${dimensions}"><video src="data:," data-test="video-el-${id}"></video>
    ${caption}
    <div role="button" class="tags" aria-label="Tags" style="position:absolute;left:12px;bottom:12px;width:28px;height:28px"><svg aria-label="Tags"></svg></div>
    <div role="button" class="audio" aria-label="Toggle audio" data-test="audio-${id}" style="position:absolute;right:${muteInset}px;bottom:12px;width:28px;height:28px"><svg aria-label="Audio is muted"></svg></div></div>`;
}

/** A profile header's Follow button and a "Following" menu's Unfollow button. */
export function followButtons(): string {
  return `<div class="profile"><button type="button" data-test="follow">Follow</button>
    <div role="dialog"><button type="button" data-test="unfollow">Unfollow</button></div></div>`;
}

/** A post's comment box. */
export function commentForm(): string {
  return `<form data-test="comment-form"><textarea aria-label="Add a comment…" data-test="comment-field"></textarea><div role="button" tabindex="0" data-test="comment-post">Post</div></form>`;
}

/**
 * A post with the counts Fewer distractions hides: a number beside the Like
 * icon, a "1,234 likes" line, and a caption holding a bare year that must stay.
 * `likedBy` renders "Liked by x and others" instead of the likes line.
 */
export function postWithCounts(id: string, likedBy = false): string {
  const line = likedBy
    ? `<section data-test="likes-${id}"><span>Liked by <a href="/friend/">friend</a> and <a href="/p/${id}/liked_by/">others</a></span></section>`
    : `<section data-test="likes-${id}"><a href="/p/${id}/liked_by/"><span>1,234</span> likes</a></section>`;
  return feedPost(id)
    .replace(
      `<span><div role="button" data-test="like-${id}">`,
      `<span><span data-test="like-count-${id}">12.5K</span><div role="button" data-test="like-${id}">`,
    )
    .replace('</section></div>', `</section></div>${line}<div class="caption"><span data-test="caption-year-${id}">2026</span></div>`);
}

/** The stories tray at the top of Home: a scroller of story buttons with a Next arrow. */
export function storiesTray(): string {
  return `<div class="stories" data-test="stories"><div role="button" aria-label="Next"><svg aria-label="Next"></svg></div>
    <ul><li><button type="button" aria-label="Story by one, not seen"><img alt="" src="data:,"></button></li>
    <li><button type="button" aria-label="Story by two, not seen"><img alt="" src="data:,"></button></li>
    <li><button type="button" aria-label="Story by three, seen"><img alt="" src="data:,"></button></li></ul></div>`;
}

/** A profile's story highlights, which the tray option must leave alone. */
export function profileHighlights(): string {
  return `<div class="highlights" data-test="highlights"><ul>
    <li><a href="/stories/highlights/111/">Trip</a></li><li><a href="/stories/highlights/222/">Food</a></li></ul></div>`;
}

/** The Explore page's grid of recommended posts. */
export function explorePage(): string {
  return `<div id="ig-root">${navBar()}<main role="main"><div class="explore-grid" data-test="explore-grid">
    <a href="/p/EXP1/"><img alt="" src="data:,"></a><a href="/p/EXP2/"><img alt="" src="data:,"></a></div></main></div>`;
}

/** A feed post holding a video. */
export function videoPost(id: string): string {
  return feedPost(id).replace(
    '<div class="media"><img alt="Photo by someone" src="data:,"></div>',
    `<div class="media"><video src="data:," data-test="video-${id}"></video></div>`,
  );
}

/**
 * A media-info answer as Instagram Web's API returns it (modeled, not
 * captured): image_versions2 candidates, video_versions, carousel_media.
 */
export function mediaInfoJson(code: string, owner: string, options: { video?: boolean; carousel?: number; mentions?: string[] } = {}): unknown {
  const image = (name: string) => ({
    image_versions2: {
      candidates: [
        { url: `https://scontent.cdninstagram.com/v/small-${name}.jpg`, width: 320, height: 400 },
        { url: `https://scontent.cdninstagram.com/v/${name}.jpg?stp=1`, width: 1440, height: 1800 },
        { url: `https://scontent.cdninstagram.com/v/mid-${name}.jpg`, width: 640, height: 800 },
      ],
    },
  });
  const video = (name: string) => ({
    ...image(`${name}-cover`),
    video_versions: [
      { url: `https://scontent.cdninstagram.com/o1/v/${name}-low.mp4`, width: 480, height: 854 },
      { url: `https://scontent.cdninstagram.com/o1/v/${name}.mp4?efg=1`, width: 1080, height: 1920 },
    ],
  });
  const base = { code, user: { username: owner }, reel_mentions: (options.mentions ?? []).map((username) => ({ user: { username } })) };
  if (options.carousel) {
    return {
      items: [
        {
          ...base,
          carousel_media: Array.from({ length: options.carousel }, (_, i) => (i % 2 === 1 ? video(`item${i}`) : image(`item${i}`))),
        },
      ],
    };
  }
  return { items: [{ ...base, ...(options.video ? video('clip') : image('big')) }] };
}

/** A web_profile_info answer (modeled). */
export function profileInfoJson(username: string): unknown {
  return {
    data: {
      user: {
        username,
        full_name: 'Some One',
        biography: 'Line one\nLine two',
        profile_pic_url_hd: 'https://scontent.cdninstagram.com/v/hd-fallback.jpg',
        hd_profile_pic_url_info: { url: 'https://scontent.cdninstagram.com/v/hd.jpg', width: 1080, height: 1080 },
        edge_followed_by: { count: 12534 },
        edge_follow: { count: 321 },
        edge_owner_to_timeline_media: { count: 1042 },
      },
    },
  };
}

/**
 * A profile page (modeled): the username heading, Follow and Message
 * buttons, counts whose titles hold the exact numbers, the name and bio.
 */
export function profilePage(username = 'someone'): string {
  return `<div id="ig-root">${navBar()}<main role="main"><div><header data-test="profile-header">
    <div><img alt="${username}'s profile picture" src="data:,"></div>
    <section>
      <div data-test="name-row"><a href="/${username}/"><h2 data-test="username">${username}</h2></a>
        <div><button type="button">Follow</button><button type="button">Message</button></div></div>
      <ul>
        <li><span><span title="1,042" data-test="posts-count"><span>1,042</span></span> posts</span></li>
        <li><a href="/${username}/followers/"><span title="12,534" data-test="followers-count"><span>12.5K</span></span> followers</a></li>
        <li><a href="/${username}/following/"><span title="321" data-test="following-count">321</span> following</a></li>
      </ul>
      <div><span>Some One</span><h1 dir="auto">Line one</h1></div>
    </section>
  </header><div class="grid"><a href="/p/G1/"><img alt="" src="data:,"></a></div></div></main></div>`;
}

/** CDN-style srcset for a synthetic photo: 320, 640 and 1080 pixels wide. */
export function photoSrcset(name: string): string {
  return [320, 640, 1080].map((w) => `https://scontent.cdninstagram.com/v/t51/${name}_${w}.jpg?stp=x&oh=SIG ${w}w`).join(', ');
}

/**
 * A carousel post (modeled): a list of slides, each a photo (srcset) or a
 * video, with the one at `shown` in view and the others moved out of it.
 */
export function carouselPost(id: string, slides: ReadonlyArray<'photo' | 'video'>, shown = 0): string {
  const items = slides
    .map((kind, i) => {
      const style = `position:absolute;left:${(i - shown) * 100}%;top:0;width:100%;height:100%`;
      return kind === 'photo'
        ? `<li style="${style}"><img alt="Photo ${i + 1} by someone" data-test="slide-${id}-${i}" srcset="${photoSrcset(`${id}_${i}`)}" src="data:,"></li>`
        : `<li style="${style}"><video data-test="slide-${id}-${i}" src="blob:https://www.instagram.com/x"></video></li>`;
    })
    .join('');
  return feedPost(id).replace(
    /<div class="media">[\s\S]*?<\/div>/,
    `<div class="media" style="position:relative;overflow:hidden;width:400px;height:400px"><ul style="list-style:none;margin:0;padding:0">${items}</ul></div>`,
  );
}

/**
 * Messages as live Instagram drew it on 2026-12-09 (structure only, names
 * invented): the inbox column is role=navigation; the Notes tray is the block
 * right before the row with the "Messages" heading; inbox rows are
 * div[role=button] without links; the open chat's header holds its title in an
 * h2 and a group with Audio Call, Video Call and Conversation information.
 */
export function liveMessagesPage(options: { open?: { title: string; peer: string } | null; rows?: ReadonlyArray<{ title: string; preview: string }> } = {}): string {
  const rows = options.rows ?? [
    { title: 'Ava Stone', preview: 'See you soon · 2h' },
    { title: 'Ben Moss', preview: 'Sent an attachment · 5h' },
  ];
  const open = options.open === undefined ? { title: 'Ava Stone', peer: 'ava.stone' } : options.open;
  const thread = open
    ? `<div class="thread"><div class="thread-header"><div class="who"><a href="/${open.peer}/"><img alt="" src="data:,"></a><h2>${open.title}</h2></div>
        <div class="buttons" data-test="header-buttons">
          <div role="button"><svg aria-label="Audio Call"></svg></div>
          <div role="button"><svg aria-label="Video Call"></svg></div>
          <div role="button"><svg aria-label="Conversation information"></svg></div></div></div>
        <div class="messages"><div role="presentation">hello</div></div>
        <div role="textbox" contenteditable="true"></div><div role="button"><svg aria-label="Voice clip"></svg></div></div>`
    : '<div class="empty">Your messages</div>';
  return `<div id="ig-root">${navBar()}<main role="main"><div class="direct">
    <div role="navigation" class="inbox">
      <div class="inbox-head"><span>${FIXTURE_ACCOUNT}</span></div>
      <div data-test="notes-tray"><div><div role="button"><img alt="" src="data:,"><span>Your note bubble</span></div><div role="button"><img alt="" src="data:,"><span>pal</span></div></div></div>
      <div class="list-head"><h1>Messages</h1><a href="/direct/requests/">Requests</a></div>
      <div class="rows">${rows
        .map((r, i) => `<div><div role="button" tabindex="0" data-test="live-row-${i}"><img alt="" height="56" width="56" src="data:,"><div><span>${r.title}</span><span>${r.preview}</span></div></div></div>`)
        .join('')}</div>
    </div>${thread}</div></main></div>`;
}
