/**
 * The content script's runtime: follows the signed-in account, loads the
 * settings profile linked to it and runs features with those settings. See
 * ARCHITECTURE.md ("Content script lifecycle").
 *
 * - Features wait until the account is known, so they never start with
 *   another account's settings. If the page shows no account within the grace
 *   period, features start with the most recently seen account's settings and
 *   `account: null`, which forbids per-account data.
 * - When the account changes, every feature stops at once and restarts after
 *   the new account's profile is loaded.
 * - The kill switch stops features and account detection, so nothing observes
 *   the page while InstaHost is paused.
 */
import { AccountWatcher, detectAccount } from '../instagram/account';
import { describeError } from './diagnostics';
import { selectorHealth } from '../instagram/selector-health';
import type { FeatureModule } from './feature';
import { FeatureHost, type FeatureHostOptions } from './feature-host';
import type { TabDiagnostics, TabStatus } from './messages';
import { pageKind } from '../instagram/urls';
import { recordAccountSeen, watchState, type StateSnapshot, type StateWatch } from './settings/store';
import type { FeatureMeta } from './settings/types';

/** How long to wait for the navigation bar before falling back. */
export const ACCOUNT_GRACE_MS = 5000;

export interface ContentRuntimeOptions extends FeatureHostOptions {
  doc: Document;
  win: Window;
  modules: readonly FeatureModule[];
  catalog: readonly FeatureMeta[];
  accountGraceMs?: number;
  /** Registers a detected account. Replaced in tests. */
  recordAccount?: (username: string) => Promise<unknown>;
}

export class ContentRuntime {
  readonly host: FeatureHost;
  readonly accounts: AccountWatcher;
  readonly #doc: Document;
  readonly #graceMs: number;
  readonly #recordAccount: (username: string) => Promise<unknown>;
  /** Account whose settings apply: undefined while unknown, null after the grace period. */
  #account: string | null | undefined = undefined;
  /** Detected account that is being registered. */
  #pending: string | null = null;
  /** Account whose last registration failed; it runs with the default profile and is not retried in a loop. */
  #failedRegistration: string | null = null;
  #reRegistering = false;
  #watch: StateWatch | null = null;
  #grace: ReturnType<typeof setTimeout> | undefined;
  #stopped = false;

  constructor(options: ContentRuntimeOptions) {
    this.#doc = options.doc;
    this.#graceMs = options.accountGraceMs ?? ACCOUNT_GRACE_MS;
    this.#recordAccount = options.recordAccount ?? recordAccountSeen;
    this.host = new FeatureHost(options.modules, options.catalog, { doc: options.doc, win: options.win }, options);
    this.accounts = new AccountWatcher(options.doc, this.host.dom, (account) => this.#onAccount(account));
  }

  /** The confirmed account features run for; null when unknown or after the fallback. */
  get account(): string | null {
    return this.#account ?? null;
  }

  /** True until the account is known or the grace period ends. Features do not run meanwhile. */
  get waitingForAccount(): boolean {
    return this.#account === undefined;
  }

  get graceTimerPending(): boolean {
    return this.#grace !== undefined;
  }

  start(): void {
    if (this.#watch || this.#stopped) return;
    this.#watch = watchState((snapshot) => this.#onState(snapshot), {
      immediate: true,
      target: () => ({ account: this.#account ?? null }),
      onError: (error) => this.host.diagnostics.record('settings', 'warning', describeError(error)),
    });
  }

  stop(): void {
    this.#stopped = true;
    this.#watch?.stop();
    this.#watch = null;
    this.#stopAccountWatch();
    this.host.stopAll();
    // InstaHost is unloading: tell page-level helpers that nothing applies any more.
    this.host.idleAll();
  }

  /** For the dashboard's diagnostic report: statuses and recent entries, no names, addresses or page content. */
  diagnosticsReport(): TabDiagnostics {
    return {
      features: this.host.statuses(),
      entries: this.host.diagnostics.entries().map((e) => ({ ...e })),
      accountKnown: (this.#account ?? null) !== null,
      page: pageKind((this.#doc.defaultView?.location.pathname ?? '')),
      selectors: selectorHealth(this.#doc),
    };
  }

  /** For the popup: the account this tab shows, checked now. */
  describeAccount(): Pick<TabStatus, 'account'> {
    return { account: detectAccount(this.#doc) ?? this.#account ?? this.#pending ?? null };
  }

  #onState({ state, directory }: StateSnapshot): void {
    if (this.#stopped) return;
    if (state.killSwitch) {
      this.#stopAccountWatch();
      this.host.apply(state);
      return;
    }
    this.#startAccountWatch();
    if (this.#account === undefined) return;
    // Loaded for an account that is no longer current; the load for the current one is pending.
    if (state.account !== this.#account) return;
    if (this.#account !== null && !(this.#account in directory.accounts)) {
      // Forgotten in the dashboard while this page shows it: register it again and keep running
      // with the current settings until the new link is loaded.
      if (this.#failedRegistration !== this.#account) {
        this.#reRegister(this.#account);
        return;
      }
    }
    this.host.apply(state);
  }

  #reRegister(account: string): void {
    if (this.#reRegistering) return;
    this.#reRegistering = true;
    this.#recordAccount(account)
      .then(
        () => undefined,
        (error: unknown) => {
          this.#failedRegistration = account;
          this.host.diagnostics.record('accounts', 'warning', describeError(error));
        },
      )
      .finally(() => {
        this.#reRegistering = false;
        if (!this.#stopped) this.#watch?.refresh();
      });
  }

  #onAccount(username: string): void {
    if (this.#stopped || username === this.#pending || username === this.#account) return;
    this.#clearGrace();
    if (this.#account !== undefined) {
      // Release everything that belongs to the previous account before anything else happens.
      this.host.stopAll();
      this.#account = undefined;
    }
    this.#pending = username;
    const settle = () => {
      if (this.#stopped || this.#pending !== username) return;
      this.#pending = null;
      this.#account = username;
      this.#watch?.refresh();
    };
    this.#recordAccount(username).then(
      () => {
        if (this.#failedRegistration === username) this.#failedRegistration = null;
        settle();
      },
      (error: unknown) => {
        // Without a record the account uses the default profile; see profileForAccount.
        this.#failedRegistration = username;
        this.host.diagnostics.record('accounts', 'warning', describeError(error));
        settle();
      },
    );
  }

  #startAccountWatch(): void {
    if (this.accounts.running) return;
    this.accounts.start();
    if (this.#account === undefined && this.#pending === null && this.#grace === undefined) {
      this.#grace = setTimeout(() => {
        this.#grace = undefined;
        if (this.#stopped || this.#account !== undefined || this.#pending !== null) return;
        this.#account = null;
        this.#watch?.refresh();
      }, this.#graceMs);
    }
  }

  #stopAccountWatch(): void {
    this.accounts.stop();
    this.#clearGrace();
  }

  #clearGrace(): void {
    if (this.#grace !== undefined) clearTimeout(this.#grace);
    this.#grace = undefined;
  }
}
