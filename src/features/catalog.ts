/**
 * Feature metadata and settings definitions. No DOM or Instagram code here:
 * the popup, dashboard and content script all import this file.
 * Keep FEATURES.md in step with these entries.
 */
import type { CategoryMeta, FeatureMeta, SettingDefinition } from '../core/settings/types';

export const CATEGORIES: readonly CategoryMeta[] = [{ id: 'links', name: 'Links and sharing' }];

export const COPY_CLEAN_LINK = {
  id: 'copyCleanLink',
  enabled: 'copyCleanLink.enabled',
  inPosts: 'copyCleanLink.inPosts',
  inReels: 'copyCleanLink.inReels',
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
];

export const ALL_SETTINGS: readonly SettingDefinition[] = FEATURES.flatMap((f) => f.settings);

export const SETTINGS_BY_ID: ReadonlyMap<string, SettingDefinition> = new Map(
  ALL_SETTINGS.map((s) => [s.id, s]),
);

export const FEATURES_BY_ID: ReadonlyMap<string, FeatureMeta> = new Map(
  FEATURES.map((f) => [f.id, f]),
);
