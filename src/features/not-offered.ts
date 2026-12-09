/**
 * RyukGram behaviors people may look for that InstaHost does not offer, with
 * the plain-language reason (CLAUDE.md: "Explain unavailable controls").
 * Shown in dashboard and popup search results and in the dashboard's
 * "Not offered" section. The full classification is in FEATURES.md and
 * COMPATIBILITY.md; keep both in step with this list.
 */
export type NotOfferedKind = 'privacy' | 'web';

export interface NotOffered {
  /** FEATURES.md inventory id. */
  id: string;
  name: string;
  kind: NotOfferedKind;
  reason: string;
  keywords: readonly string[];
}

export const NOT_OFFERED_KIND_TEXT: Record<NotOfferedKind, string> = {
  privacy: 'Not offered, to respect other people’s privacy and choices',
  web: 'Not possible on Instagram Web',
};

export const NOT_OFFERED: readonly NotOffered[] = [
  {
    id: 'live.anonymous',
    name: 'Watch lives anonymously',
    kind: 'web',
    reason: 'Watching a live on the web means joining it, and the broadcaster sees who joined. Holding that back would stop the video.',
    keywords: ['live', 'lives', 'anonymous live', 'watch live', 'broadcast'],
  },
  {
    id: 'dm.unsent-indicator',
    name: 'Show that someone unsent a message',
    kind: 'privacy',
    reason: 'Knowing that a message was unsent means keeping what the sender took back. InstaHost does not keep it.',
    keywords: ['unsent', 'unsend indicator', 'deleted message', 'removed message'],
  },
  {
    id: 'profile.local-spoofs',
    name: 'Fake follower counts or profile details',
    kind: 'privacy',
    reason: 'A convincing fake profile or follower count shown only to you works as a tool for misleading screenshots, so InstaHost does not make one.',
    keywords: ['fake followers', 'spoof', 'fake stats', 'fake username', 'fake bio', 'prank'],
  },
  {
    id: 'dm.view-once-limits',
    name: 'Replay or save view-once photos and videos',
    kind: 'privacy',
    reason: 'The sender chose that their photo or video can be seen once. InstaHost never opens, replays or saves it differently.',
    keywords: ['view once', 'disappearing', 'replay', 'save', 'unlimited replays', 'ephemeral', 'dm media'],
  },
  {
    id: 'dm.keep-deleted',
    name: 'Keep messages others unsend',
    kind: 'privacy',
    reason: 'Unsending is the sender taking a message back. InstaHost does not keep a log of unsent messages.',
    keywords: ['unsend', 'deleted messages', 'unsent', 'log', 'keep deleted'],
  },
  {
    id: 'dm.screenshot-disappearing',
    name: 'Screenshots without notifying the sender',
    kind: 'privacy',
    reason: 'It would defeat the notice a sender expects. Web pages also cannot detect or hide screenshots.',
    keywords: ['screenshot', 'notify', 'disappearing', 'screen record'],
  },
  {
    id: 'stories.poll-answers-early',
    name: 'See poll and quiz answers before answering',
    kind: 'privacy',
    reason: 'Instagram withholds the results until you answer, and other viewers’ answers belong to them.',
    keywords: ['poll', 'quiz', 'slider', 'answers', 'results', 'viewers answers'],
  },
  {
    id: 'stories.reveal-bypass',
    name: 'Remove the Reveal sticker blur',
    kind: 'privacy',
    reason: 'The owner chose to show the story only to people who reply. InstaHost keeps that choice.',
    keywords: ['reveal', 'blur', 'sticker', 'unblur'],
  },
  {
    id: 'reels.unlock-password',
    name: 'Open password-locked reels',
    kind: 'privacy',
    reason: 'The owner locked the reel behind a password; InstaHost respects content access restrictions.',
    keywords: ['password', 'locked', 'unlock'],
  },
  {
    id: 'analyzer.follow-actions',
    name: 'Batch unfollow or remove followers',
    kind: 'privacy',
    reason: 'Bulk actions on your account are automation Instagram does not allow. Follower analysis lists the accounts and links to each profile instead.',
    keywords: ['mass unfollow', 'batch unfollow', 'remove followers', 'unfollow all', 'bulk'],
  },
  {
    id: 'dm.call-recording',
    name: 'Record calls',
    kind: 'privacy',
    reason: 'It would record other people without their knowledge. Web calls also open in a separate window.',
    keywords: ['call recording', 'record call', 'audio call', 'video call'],
  },
  {
    id: 'ui.app-icons',
    name: 'App icons, liquid glass, haptics and keyboard themes',
    kind: 'web',
    reason: 'These are part of the phone app and the device. A web page cannot change them.',
    keywords: ['app icon', 'icons', 'liquid glass', 'haptics', 'vibration', 'keyboard', 'keyboard theme'],
  },
  {
    id: 'privacy.fake-location',
    name: 'Fake location or hide device identifiers',
    kind: 'web',
    reason: 'Browsers already decide whether a page may see your location, and they do not give pages device identifiers.',
    keywords: ['location', 'gps', 'spoof', 'device id', 'fingerprint'],
  },
  {
    id: 'instants.disable-creation',
    name: 'Instants',
    kind: 'web',
    reason: 'Instants exist only in the phone app.',
    keywords: ['instants', 'instant'],
  },
  {
    id: 'dl.long-press',
    name: 'Long-press and swipe gestures',
    kind: 'web',
    reason: 'Desktop browsers have no touch gestures here. InstaHost uses buttons and keyboard shortcuts instead, such as the download and story tools buttons.',
    keywords: ['long press', 'hold', 'swipe', 'gesture', 'double tap'],
  },
];
