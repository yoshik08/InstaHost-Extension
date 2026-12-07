export type SettingValue = boolean;
export type SettingValues = Readonly<Record<string, SettingValue>>;

export interface SettingDefinition {
  /** Stable id, `<featureId>.<option>`. Never rename: it is the storage key. */
  id: string;
  featureId: string;
  type: 'toggle';
  default: SettingValue;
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

export type CategoryId = 'links' | 'privacy' | 'appearance';

export interface CategoryMeta {
  id: CategoryId;
  name: string;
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
