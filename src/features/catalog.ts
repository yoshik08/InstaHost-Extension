/**
 * Feature metadata and settings definitions. No DOM or Instagram code here:
 * the popup, dashboard and content script all import this file.
 * Keep FEATURES.md in step with these entries.
 */
import type { CategoryMeta, FeatureMeta, SettingDefinition } from '../core/settings/types';

export const CATEGORIES: readonly CategoryMeta[] = [
  { id: 'links', name: 'Links and sharing' },
  { id: 'privacy', name: 'Privacy' },
  { id: 'appearance', name: 'Appearance' },
];

export const COPY_CLEAN_LINK = {
  id: 'copyCleanLink',
  enabled: 'copyCleanLink.enabled',
  inPosts: 'copyCleanLink.inPosts',
  inReels: 'copyCleanLink.inReels',
} as const;

export const OLED_THEME = {
  id: 'oledTheme',
  enabled: 'oledTheme.enabled',
  fullBlack: 'oledTheme.fullBlack',
  extensionPages: 'oledTheme.extensionPages',
} as const;

export const GHOST_MODE = {
  id: 'ghostMode',
  enabled: 'ghostMode.enabled',
  storySeen: 'ghostMode.storySeen',
  dmRead: 'ghostMode.dmRead',
  typing: 'ghostMode.typing',
} as const;

export const FEATURES: readonly FeatureMeta[] = [
  {
    id: COPY_CLEAN_LINK.id,
    name: 'Copy clean link',
    category: 'links',
    summary:
      'Adds a button beside posts and reels that copies a short link without tracking parameters such as igsh and utm_source.',
    feasibility: 'browser equivalent',
    verification: { chrome: 'fixture-tested', firefox: 'fixture-tested' },
    compatibilityNote:
      "Instagram's own Copy link still adds tracking. Button placement uses English labels; other languages show the button at the end of each post and not in the Reels viewer.",
    masterSetting: COPY_CLEAN_LINK.enabled,
    keywords: ['share', 'url', 'clipboard', 'tracking', 'igsh', 'utm', 'privacy', 'permalink'],
    settings: [
      {
        id: COPY_CLEAN_LINK.enabled,
        featureId: COPY_CLEAN_LINK.id,
        type: 'toggle',
        default: true,
        label: 'Copy clean link',
        description:
          'Copy post and reel links as https://www.instagram.com/p/… with every tracking parameter removed.',
        keywords: ['share', 'url', 'clipboard', 'tracking', 'igsh', 'utm'],
      },
      {
        id: COPY_CLEAN_LINK.inPosts,
        featureId: COPY_CLEAN_LINK.id,
        type: 'toggle',
        default: true,
        label: 'Show beside feed posts',
        description: 'Place the button after the Share icon of posts in your feed and on post pages.',
        requires: COPY_CLEAN_LINK.enabled,
        keywords: ['feed', 'post', 'button'],
      },
      {
        id: COPY_CLEAN_LINK.inReels,
        featureId: COPY_CLEAN_LINK.id,
        type: 'toggle',
        default: true,
        label: 'Show beside reels',
        description: 'Place the button in the action column of reels in the Reels viewer.',
        requires: COPY_CLEAN_LINK.enabled,
        keywords: ['reels', 'video', 'button'],
      },
    ],
  },
  {
    id: GHOST_MODE.id,
    name: 'Ghost mode',
    category: 'privacy',
    summary:
      'Stops this browser from telling others that you viewed their story, read their messages or are typing, wherever InstaHost recognizes the signal.',
    feasibility: 'partial support',
    verification: { chrome: 'fixture-tested', firefox: 'fixture-tested' },
    compatibilityNote:
      'Not yet verified on Instagram: before relying on it, check with a second account that your view or read status really stays hidden. Instagram may also report activity in ways InstaHost cannot see, such as from a background worker. Reload open Instagram tabs after installing or updating InstaHost.',
    masterSetting: GHOST_MODE.enabled,
    keywords: ['ghost', 'anonymous', 'incognito', 'invisible', 'stealth', 'seen', 'privacy', 'hide', 'viewer list'],
    settings: [
      {
        id: GHOST_MODE.enabled,
        featureId: GHOST_MODE.id,
        type: 'toggle',
        default: false,
        label: 'Ghost mode',
        description:
          'Hold back story views, read receipts and typing signals (choose which in its options). Viewing and messaging keep working.',
        keywords: ['ghost', 'anonymous', 'incognito', 'stealth'],
      },
      {
        id: GHOST_MODE.storySeen,
        featureId: GHOST_MODE.id,
        type: 'toggle',
        default: true,
        label: 'Hide story views',
        description: 'Do not send the signal that adds you to a story’s viewer list.',
        requires: GHOST_MODE.enabled,
        keywords: ['story', 'stories', 'seen', 'viewer', 'views', 'anonymous story'],
      },
      {
        id: GHOST_MODE.dmRead,
        featureId: GHOST_MODE.id,
        type: 'toggle',
        default: true,
        label: 'Hide read receipts',
        description:
          'Do not send the signal that tells others you read their messages. Chats may stay unread in your own inbox too.',
        requires: GHOST_MODE.enabled,
        keywords: ['read receipts', 'seen', 'messages', 'dm', 'direct', 'chat', 'unread'],
      },
      {
        id: GHOST_MODE.typing,
        featureId: GHOST_MODE.id,
        type: 'toggle',
        default: true,
        label: 'Hide typing',
        description: 'Do not send the signal that shows others you are typing a message.',
        requires: GHOST_MODE.enabled,
        keywords: ['typing', 'indicator', 'messages', 'dm', 'chat'],
      },
    ],
  },
  {
    id: OLED_THEME.id,
    name: 'OLED dark',
    category: 'appearance',
    summary:
      'Turns the dark grey of Instagram’s dark mode into pure black, which looks deeper on OLED screens and can use less power there.',
    feasibility: 'partial support',
    verification: { chrome: 'fixture-tested', firefox: 'fixture-tested' },
    compatibilityNote:
      'Works on top of Instagram’s own dark mode, so turn that on first in Instagram’s More menu (Switch appearance). InstaHost cannot force dark mode or change your device keyboard.',
    masterSetting: OLED_THEME.enabled,
    keywords: ['amoled', 'black', 'dark mode', 'night', 'theme', 'appearance', 'battery', 'colors'],
    settings: [
      {
        id: OLED_THEME.enabled,
        featureId: OLED_THEME.id,
        type: 'toggle',
        default: false,
        label: 'OLED dark',
        description: 'While Instagram is in dark mode, replace its dark grey backgrounds with pure black.',
        keywords: ['amoled', 'black', 'dark mode', 'theme'],
      },
      {
        id: OLED_THEME.fullBlack,
        featureId: OLED_THEME.id,
        type: 'toggle',
        default: false,
        label: 'Full OLED: black menus and dialogs',
        description:
          'Menus and dialogs normally stay a shade lighter than the page so their edges remain visible. Turn this on to make them black too.',
        requires: OLED_THEME.enabled,
        keywords: ['amoled', 'menu', 'dialog', 'popup', 'pure black'],
      },
      {
        id: OLED_THEME.extensionPages,
        featureId: OLED_THEME.id,
        type: 'toggle',
        default: true,
        label: 'Use it in InstaHost too',
        description: 'Show the InstaHost popup and dashboard in pure black when your device is set to dark mode.',
        requires: OLED_THEME.enabled,
        keywords: ['popup', 'dashboard', 'settings page', 'extension'],
      },
    ],
  },
];

export const ALL_SETTINGS: readonly SettingDefinition[] = FEATURES.flatMap((f) => f.settings);

export const SETTINGS_BY_ID: ReadonlyMap<string, SettingDefinition> = new Map(
  ALL_SETTINGS.map((s) => [s.id, s]),
);

export const FEATURES_BY_ID: ReadonlyMap<string, FeatureMeta> = new Map(
  FEATURES.map((f) => [f.id, f]),
);
