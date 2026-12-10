export type SettingValue = boolean | number;
export interface SettingChoice {
  value: number;
  label: string;
}

export type SettingValues = Readonly<Record<string, SettingValue>>;

export interface SettingDefinition {
  /** Stable id, `<featureId>.<option>`. Never rename: it is the storage key. */
  id: string;
  featureId: string;
  /** 'toggle': on/off. 'choice': one number from `choices`, shown as a select. */
  type: 'toggle' | 'choice';
  default: SettingValue;
  /** The allowed values of a 'choice' setting, in display order. */
  choices?: readonly SettingChoice[];
  label: string;
  /** Plain-language explanation shown in the dashboard and search results. */
  description: string;
  /** Id of a setting that must be on for this one to take effect. */
  requires?: string;
  keywords?: readonly string[];
  advanced?: boolean;
}

export type FeasibilityClass =
  | 'direct support'
  | 'browser equivalent'
  | 'partial support'
  | 'unavailable on Instagram Web'
  | 'incompatible with security and privacy';

export type VerificationLevel = 'none' | 'fixture-tested' | 'live-verified';

export type CategoryId =
  | 'privacy'
  | 'feed'
  | 'playback'
  | 'stories'
  | 'messages'
  | 'profiles'
  | 'downloads'
  | 'layout'
  | 'appearance';

export interface CategoryMeta {
  id: CategoryId;
  name: string;
  /** One plain sentence shown under the section heading. */
  summary: string;
}

/** A labelled run of options inside one feature card, in display order. */
export interface OptionGroup {
  label: string;
  settings: readonly string[];
}

export interface FeatureMeta {
  id: string;
  name: string;
  category: CategoryId;
  summary: string;
  feasibility: FeasibilityClass;
  verification: { chrome: VerificationLevel; firefox: VerificationLevel };
  /** Plain-language limitation shown beside the feature. */
  compatibilityNote?: string;
  /** Setting that turns the whole feature on or off. */
  masterSetting: string;
  /**
   * Runs whenever InstaHost runs, with no switch of its own; only the global
   * pause switch stops it. Used when the user made a feature permanent
   * (OLED dark, 2026-12-07). Its masterSetting is then not a real setting.
   */
  alwaysOn?: boolean;
  settings: readonly SettingDefinition[];
  keywords?: readonly string[];
}

export interface ExtensionState {
  killSwitch: boolean;
  /** Settings profile the values come from. */
  profileId: string;
  values: SettingValues;
  /**
   * Instagram account (lower-case username) the values were resolved for.
   * In the content script, null means no account is confirmed on the page;
   * features must not store per-account data then.
   */
  account: string | null;
}
