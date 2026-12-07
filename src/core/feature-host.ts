/**
 * Starts and stops features from the extension state. See ARCHITECTURE.md
 * ("Feature host and kill switch").
 */
import { DomWatcher } from '../instagram/dom-watcher';
import { NavigationWatcher } from '../instagram/navigation';
import { Diagnostics, describeError } from './diagnostics';
import type { FeatureEnv, FeatureModule, FeatureStatus } from './feature';
import { Scope } from './scope';
import { isSettingActive } from './settings/resolve';
import type { ExtensionState, FeatureMeta, SettingDefinition, SettingValues } from './settings/types';

interface RunningFeature {
  scope: Scope;
  snapshot: string;
}

export interface FeatureHostOptions {
  domDelayMs?: number;
  diagnostics?: Diagnostics;
}

export class FeatureHost {
  readonly dom: DomWatcher;
  readonly nav: NavigationWatcher;
  readonly diagnostics: Diagnostics;
  readonly #env: FeatureEnv;
  readonly #modules: readonly FeatureModule[];
  readonly #meta: ReadonlyMap<string, FeatureMeta>;
  readonly #definitions: ReadonlyMap<string, SettingDefinition>;
  readonly #running = new Map<string, RunningFeature>();
  readonly #status = new Map<string, FeatureStatus>();
  /** Settings snapshot a feature failed with; it is retried only when that changes. */
  readonly #failedWith = new Map<string, string>();

  constructor(
    modules: readonly FeatureModule[],
    catalog: readonly FeatureMeta[],
    env: FeatureEnv,
    options: FeatureHostOptions = {},
  ) {
    this.#env = env;
    this.#modules = modules;
    this.#meta = new Map(catalog.map((meta) => [meta.id, meta]));
    this.#definitions = new Map(catalog.flatMap((meta) => meta.settings).map((s) => [s.id, s]));
    this.diagnostics = options.diagnostics ?? new Diagnostics();
    this.dom = new DomWatcher(env.doc, {
      delayMs: options.domDelayMs,
      onError: (error) => this.diagnostics.record('dom-watcher', 'warning', describeError(error)),
    });
    this.nav = new NavigationWatcher(env.win, this.dom);
  }

  status(id: string): FeatureStatus {
    return this.#status.get(id) ?? 'stopped';
  }

  get runningCount(): number {
    return this.#running.size;
  }

  apply(state: ExtensionState): void {
    for (const module of this.#modules) {
      const meta = this.#meta.get(module.id);
      if (!meta) {
        this.#setStatus(module.id, 'unsupported', 'missing catalog entry');
        continue;
      }
      const values = this.#effectiveValues(meta, state.values);
      const wanted = !state.killSwitch && values[meta.masterSetting] === true;
      const running = this.#running.get(module.id);
      if (!wanted) {
        if (running) this.#stop(module.id);
        this.#failedWith.delete(module.id);
        if (this.status(module.id) !== 'unsupported') this.#status.set(module.id, 'stopped');
        this.#idle(module);
        continue;
      }
      // The account is part of the snapshot: a feature restarts when the account changes.
      const snapshot = JSON.stringify({ values, account: state.account });
      if (running?.snapshot === snapshot) continue;
      if (!running && this.#failedWith.get(module.id) === snapshot) {
        this.#idle(module);
        continue;
      }
      if (running) this.#stop(module.id);
      this.#start(module, values, state.account, snapshot);
      if (!this.#running.has(module.id)) this.#idle(module);
    }
  }

  /** Call every feature's idle hook. Used when InstaHost unloads, after stopAll(). */
  idleAll(): void {
    for (const module of this.#modules) {
      if (!this.#running.has(module.id)) this.#idle(module);
    }
  }

  #idle(module: FeatureModule): void {
    if (!module.idle) return;
    try {
      module.idle(this.#env);
    } catch (error) {
      this.diagnostics.record(module.id, 'warning', describeError(error));
    }
  }

  stopAll(): void {
    for (const id of Array.from(this.#running.keys())) {
      this.#stop(id);
      this.#status.set(id, 'stopped');
    }
  }

  #effectiveValues(meta: FeatureMeta, values: SettingValues): SettingValues {
    const effective: Record<string, boolean> = {};
    for (const setting of meta.settings) {
      effective[setting.id] = isSettingActive(setting.id, values, this.#definitions);
    }
    return effective;
  }

  #start(module: FeatureModule, values: SettingValues, account: string | null, snapshot: string): void {
    const { doc, win } = this.#env;
    const scope = new Scope();
    try {
      const reason = module.detect?.(this.#env) ?? null;
      if (reason) {
        scope.dispose();
        this.#setStatus(module.id, 'unsupported', reason);
        return;
      }
      if (module.styles) {
        const style = doc.createElement('style');
        style.setAttribute('data-instahost', module.id);
        style.textContent = module.styles;
        (doc.head ?? doc.documentElement).append(style);
        scope.own(style);
      }
      module.start({
        doc,
        win,
        scope,
        values,
        account,
        dom: this.dom,
        nav: this.nav,
        warn: (detail) => this.diagnostics.record(module.id, 'warning', detail),
      });
      this.#running.set(module.id, { scope, snapshot });
      this.#failedWith.delete(module.id);
      this.#setStatus(module.id, 'running');
    } catch (error) {
      scope.dispose();
      this.#failedWith.set(module.id, snapshot);
      this.#setStatus(module.id, 'failed', describeError(error));
    }
  }

  #stop(id: string): void {
    const running = this.#running.get(id);
    if (!running) return;
    this.#running.delete(id);
    running.scope.dispose();
    this.diagnostics.record(id, 'stopped');
  }

  #setStatus(id: string, status: FeatureStatus, detail?: string): void {
    this.#status.set(id, status);
    const event = status === 'running' ? 'started' : status;
    if (event !== 'stopped') this.diagnostics.record(id, event, detail);
  }
}
