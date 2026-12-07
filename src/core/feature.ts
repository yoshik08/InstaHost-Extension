import type { DomWatcher } from '../instagram/dom-watcher';
import type { NavigationWatcher } from '../instagram/navigation';
import type { Scope } from './scope';
import type { SettingValues } from './settings/types';

export interface FeatureEnv {
  doc: Document;
  win: Window;
}

export interface FeatureContext extends FeatureEnv {
  /** Owns everything the feature creates; disposed when the feature stops. */
  scope: Scope;
  /** Effective values of this feature's settings (dependencies already applied). */
  values: SettingValues;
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
}

export type FeatureStatus = 'stopped' | 'running' | 'failed' | 'unsupported';
