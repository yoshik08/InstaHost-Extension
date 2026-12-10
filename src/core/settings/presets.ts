/**
 * Presets: named sets of settings applied to one settings profile in one
 * step. Applying a preset changes only the settings it names; "Reset to
 * defaults" clears every change. What a preset changes is shown before it
 * is applied (presetChanges).
 */
import { ALL_SETTINGS, FEATURES_BY_ID, CLEAN_FEED, DISTRACTIONS, GHOST_MODE, REEL_LIMITS, SIMPLIFY, VIDEO_CONTROLS } from '../../features/catalog';
import type { SettingValue, SettingValues } from './types';

export interface Preset {
  id: string;
  name: string;
  description: string;
  /** Settings to set; `reset` clears the profile back to defaults instead. */
  values: Readonly<Record<string, SettingValue>>;
  reset?: boolean;
}

export const PRESETS: readonly Preset[] = [
  {
    id: 'privacy',
    name: 'Private browsing',
    description: 'Ghost mode on with every option, including not saving searches.',
    values: {
      [GHOST_MODE.enabled]: true,
      [GHOST_MODE.storySeen]: true,
      [GHOST_MODE.dmRead]: true,
      [GHOST_MODE.typing]: true,
      [GHOST_MODE.recentSearch]: true,
    },
  },
  {
    id: 'focus',
    name: 'Focus',
    description: 'Fewer distractions with counts, autoplay, the stories tray and Explore hidden, no Reels in the sidebar, and a 30-minute daily Reels limit.',
    values: {
      [DISTRACTIONS.enabled]: true,
      [DISTRACTIONS.counts]: true,
      [DISTRACTIONS.autoplay]: true,
      [DISTRACTIONS.storiesTray]: true,
      [DISTRACTIONS.exploreGrid]: true,
      [SIMPLIFY.enabled]: true,
      [SIMPLIFY.reelsTab]: true,
      [REEL_LIMITS.enabled]: true,
      [REEL_LIMITS.weekdayMinutes]: 30,
      [VIDEO_CONTROLS.alwaysMute]: true,
    },
  },
  {
    id: 'clean',
    name: 'Clean feed only',
    description: 'Removes sponsored and suggested content, Meta AI and Threads links; everything else stays as it is.',
    values: {
      [CLEAN_FEED.enabled]: true,
      [CLEAN_FEED.sponsored]: true,
      [CLEAN_FEED.suggestedPosts]: true,
      [CLEAN_FEED.suggestedAccounts]: true,
      [CLEAN_FEED.metaAi]: true,
      [CLEAN_FEED.threads]: true,
    },
  },
  {
    id: 'minimal',
    name: 'Minimal',
    description: 'Only a cleaner, darker Instagram: the feed stays free of ads and suggestions, and InstaHost adds no buttons to the page.',
    values: {
      ...Object.fromEntries(
        ['copyCleanLink', 'ghostButton', 'instagramMenu', 'downloads', 'storyTools', 'chatTools', 'dmTemplates', 'profileTools', 'listFilter', 'videoSpeed', 'videoControls'].map(
          (id): [string, SettingValue] => [FEATURES_BY_ID.get(id)!.masterSetting, false],
        ),
      ),
      [CLEAN_FEED.enabled]: true,
    },
  },
  {
    id: 'defaults',
    name: 'Reset to defaults',
    description: 'Undo every change in this settings profile. Lists, history and other profiles are kept.',
    values: {},
    reset: true,
  },
];

/** The settings a preset would change, given the profile's current values. */
export function presetChanges(preset: Preset, current: SettingValues): string[] {
  if (preset.reset) return ALL_SETTINGS.filter((def) => current[def.id] !== def.default).map((def) => def.id);
  return Object.entries(preset.values)
    .filter(([id, value]) => current[id] !== value)
    .map(([id]) => id);
}
