import type { DomWatcher } from '../instagram/dom-watcher';
import type { NavigationWatcher } from '../instagram/navigation';
import type { Scope } from './scope';
import type { ExtensionState, SettingValues } from './settings/types';

export interface FeatureEnv {
  doc: Document;
  win: Window;
}

export interface FeatureContext extends FeatureEnv {
  /** Owns everything the feature creates; disposed when the feature stops. */
  scope: Scope;
  /** Effective values of this feature's settings (dependencies already applied). */
  values: SettingValues;
  /**
   * The confirmed Instagram account (lower-case username), or null when the
   * page has not shown which account is signed in. Store per-account data only
   * under accountDataKey(account, …), and none while this is null. The feature
   * is restarted when the account changes.
   */
  account: string | null;
  /**
   * The full state the host applied last: every setting's value, the
   * profile they belong to and the kill switch. For controls that show or
   * change other features' settings without restarting.
   */
  state(): ExtensionState;
  /** Called after each later apply, until the feature stops. */
  onState(listener: (state: ExtensionState) => void): void;
  dom: DomWatcher;
  nav: NavigationWatcher;
  /** Record a content-free warning in diagnostics. */
  warn(detail: string): void;
}

export interface FeatureModule {
  /** Must match a FeatureMeta id in the catalog. */
  id: string;
  /** Stylesheet injected while the feature runs. */
  styles?: string;
  /** Capability detection: return a plain-language reason when unsupported. */
  detect?(env: FeatureEnv): string | null;
  /** Initialize. Register every resource with `ctx.scope`. */
  start(ctx: FeatureContext): void;
  /**
   * Called whenever the host applies state and this feature does not run
   * (turned off, paused, unsupported, failed), and when InstaHost unloads.
   * Resets page-level state that outlives the feature's scope, such as the
   * settings of a page-world script. Not called when features stop for an
   * account change, because the next account's settings follow.
   */
  idle?(env: FeatureEnv): void;
}

export type FeatureStatus = 'stopped' | 'running' | 'failed' | 'unsupported';
