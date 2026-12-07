/**
 * The content-script runtime with the real settings store (fake browser
 * storage) and synthetic pages. Covers PRD check 4 at fixture level: settings
 * stay isolated per Instagram account across account switches.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { ContentRuntime, type ContentRuntimeOptions } from '../src/core/content-runtime';
import type { FeatureContext, FeatureModule } from '../src/core/feature';
import { getLiveScopeCount } from '../src/core/scope';
import {
  DEFAULT_PROFILE_ID,
  forgetAccount,
  loadDirectory,
  loadState,
  recordAccountSeen,
  setKillSwitch,
  setSetting,
} from '../src/core/settings/store';
import { COPY_CLEAN_LINK, FEATURES } from '../src/features/catalog';
import { FEATURE_MODULES } from '../src/features/runtime';
import { feedPageAs, feedPost, FIXTURE_ACCOUNT, storyViewerPage } from './fixtures/instagram';

const CONTROL = '[data-instahost-control="copy-clean-link"]';
const controls = () => document.querySelectorAll(CONTROL).length;
const until = (assertion: () => void) => vi.waitFor(assertion, { timeout: 2000, interval: 10 });
const pause = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms));

let runtime: ContentRuntime | null;
let baselineScopes: number;

function startRuntime(options: Partial<ContentRuntimeOptions> = {}): ContentRuntime {
  runtime = new ContentRuntime({
    doc: document,
    win: window,
    modules: FEATURE_MODULES,
    catalog: FEATURES,
    domDelayMs: 0,
    accountGraceMs: 10_000,
    ...options,
  });
  runtime.start();
  return runtime;
}

/** A stand-in for Copy clean link that records what each start received. */
function probe(starts: Array<Pick<FeatureContext, 'account' | 'values'>>): FeatureModule {
  return {
    id: COPY_CLEAN_LINK.id,
    start(ctx) {
      starts.push({ account: ctx.account, values: ctx.values });
    },
  };
}

async function profileOf(account: string): Promise<string> {
  return (await loadState({ account })).profileId;
}

beforeEach(() => {
  fakeBrowser.reset();
  history.replaceState(null, '', '/');
  document.body.innerHTML = '';
  Object.defineProperty(window.navigator, 'clipboard', {
    configurable: true,
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
  });
  baselineScopes = getLiveScopeCount();
  runtime = null;
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  runtime?.stop();
});

describe('account detection in the content script', () => {
  it('starts no feature until the page shows which account is signed in', async () => {
    document.body.innerHTML = '<div id="ig-root"></div>';
    const rt = startRuntime();
    await pause();
    expect(rt.waitingForAccount).toBe(true);
    expect(rt.host.runningCount).toBe(0);

    document.getElementById('ig-root')!.outerHTML = feedPageAs('alice', feedPost('AAA111'));
    await until(() => expect(controls()).toBe(1));
    expect(rt.account).toBe('alice');
    expect((await loadDirectory()).lastAccount).toBe('alice');
  });

  it('PRD check 4 (fixture): settings stay with the account they were made for', async () => {
    document.body.innerHTML = feedPageAs('alice', feedPost('AAA111'));
    const rt = startRuntime();
    await until(() => expect(controls()).toBe(1));

    // Alice turns the post buttons off.
    await setSetting(await profileOf('alice'), COPY_CLEAN_LINK.inPosts, false);
    await until(() => expect(controls()).toBe(0));

    // Instagram switches to Bob in place: Bob starts with his own defaults.
    document.body.innerHTML = feedPageAs('bob', feedPost('BBB222'));
    await until(() => expect(controls()).toBe(1));
    expect(rt.account).toBe('bob');
    expect(await profileOf('bob')).toBe('acct-bob');
    expect((await loadState({ account: 'alice' })).values[COPY_CLEAN_LINK.inPosts]).toBe(false);

    // A change for Bob does not reach Alice.
    await setSetting('acct-bob', COPY_CLEAN_LINK.inReels, false);
    expect((await loadState({ account: 'alice' })).values[COPY_CLEAN_LINK.inReels]).toBe(true);

    // Back to Alice: her change applies again.
    document.body.innerHTML = feedPageAs('alice', feedPost('AAA111'), feedPost('CCC333'));
    await until(() => expect(rt.account).toBe('alice'));
    await until(() => expect(rt.host.status(COPY_CLEAN_LINK.id)).toBe('running'));
    expect(controls()).toBe(0);

    // A reloaded page for Bob keeps Bob's settings.
    rt.stop();
    document.body.innerHTML = feedPageAs('bob', feedPost('BBB222'));
    startRuntime();
    await until(() => expect(controls()).toBe(1));
  });

  it('stops the previous account’s features before the next account’s settings load', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    document.body.innerHTML = feedPageAs('alice', feedPost('AAA111'));
    const rt = startRuntime({
      recordAccount: (username) =>
        username === 'bob' ? gate.then(() => recordAccountSeen(username)) : recordAccountSeen(username),
    });
    await until(() => expect(controls()).toBe(1));

    document.body.innerHTML = feedPageAs('bob', feedPost('BBB222'));
    rt.host.dom.flushNow();
    expect(rt.host.runningCount).toBe(0);
    expect(rt.waitingForAccount).toBe(true);
    await pause();
    expect(controls()).toBe(0);

    release();
    await until(() => expect(controls()).toBe(1));
    expect(rt.account).toBe('bob');
  });

  it('gives features the confirmed account and restarts them when it changes', async () => {
    const starts: Array<Pick<FeatureContext, 'account' | 'values'>> = [];
    document.body.innerHTML = feedPageAs('alice');
    const rt = startRuntime({ modules: [probe(starts)] });
    await until(() => expect(starts).toHaveLength(1));
    expect(starts[0]?.account).toBe('alice');

    document.body.innerHTML = feedPageAs('bob');
    await until(() => expect(starts).toHaveLength(2));
    expect(starts[1]?.account).toBe('bob');
    expect(rt.host.runningCount).toBe(1);
  });

  it('without a navigation bar, falls back to the last account’s settings with no confirmed account', async () => {
    await recordAccountSeen('alice');
    await recordAccountSeen('bob');
    await setSetting('acct-bob', COPY_CLEAN_LINK.inReels, false);
    const starts: Array<Pick<FeatureContext, 'account' | 'values'>> = [];
    document.body.innerHTML = storyViewerPage();
    const rt = startRuntime({ modules: [probe(starts)], accountGraceMs: 40 });
    await pause(10);
    expect(starts).toHaveLength(0);

    await until(() => expect(starts).toHaveLength(1));
    expect(starts[0]?.account).toBeNull();
    expect(starts[0]?.values[COPY_CLEAN_LINK.inReels]).toBe(false);
    expect(rt.account).toBeNull();

    // The navigation bar appears later: features restart for the confirmed account.
    document.body.innerHTML = feedPageAs('bob');
    await until(() => expect(starts).toHaveLength(2));
    expect(starts[1]?.account).toBe('bob');
  });

  it('registers an account again when it is forgotten while its page is open, without a restart', async () => {
    const starts: Array<Pick<FeatureContext, 'account' | 'values'>> = [];
    await recordAccountSeen('alice');
    await recordAccountSeen('bob');
    await setSetting('acct-bob', COPY_CLEAN_LINK.inReels, false);
    document.body.innerHTML = feedPageAs('bob');
    startRuntime({ modules: [probe(starts)] });
    await until(() => expect(starts).toHaveLength(1));

    await forgetAccount('bob');
    await until(async () => expect((await loadDirectory()).accounts.bob?.profileId).toBe('acct-bob'));
    await pause();
    // Never switched to the default profile in between.
    expect(starts).toHaveLength(1);
    expect(starts[0]?.values[COPY_CLEAN_LINK.inReels]).toBe(false);
  });

  it('does not retry a failing registration in a loop', async () => {
    const record = vi.fn(() => Promise.reject(new Error('QuotaExceededError')));
    const starts: Array<Pick<FeatureContext, 'account' | 'values'>> = [];
    document.body.innerHTML = feedPageAs('carol');
    startRuntime({ modules: [probe(starts)], recordAccount: record });
    await until(() => expect(starts).toHaveLength(1));
    await setSetting(DEFAULT_PROFILE_ID, COPY_CLEAN_LINK.inReels, false);
    await until(() => expect(starts).toHaveLength(2));
    await pause();
    expect(record).toHaveBeenCalledTimes(1);
  });

  it('records a failed registration without the username and uses the default profile', async () => {
    const starts: Array<Pick<FeatureContext, 'account' | 'values'>> = [];
    document.body.innerHTML = feedPageAs('carol');
    const rt = startRuntime({
      modules: [probe(starts)],
      recordAccount: () => Promise.reject(new Error('QuotaExceededError')),
    });
    await until(() => expect(starts).toHaveLength(1));
    expect(starts[0]?.account).toBe('carol');
    expect((await loadState({ account: 'carol' })).profileId).toBe(DEFAULT_PROFILE_ID);
    const entries = rt.host.diagnostics.entries().filter((e) => e.source === 'accounts');
    expect(entries).toHaveLength(1);
    expect(JSON.stringify(entries)).not.toContain('carol');
  });
});

describe('kill switch, cleanup and the popup', () => {
  it('the kill switch stops features and account observation; resuming picks up an account switch', async () => {
    document.body.innerHTML = feedPageAs('alice', feedPost('AAA111'));
    const rt = startRuntime();
    await until(() => expect(controls()).toBe(1));
    await setSetting(await profileOf('alice'), COPY_CLEAN_LINK.inPosts, false);
    await until(() => expect(controls()).toBe(0));

    await setKillSwitch(true);
    await until(() => expect(rt.accounts.running).toBe(false));
    expect(rt.host.runningCount).toBe(0);
    expect(rt.host.dom.observing).toBe(false);
    expect(rt.graceTimerPending).toBe(false);
    expect(document.querySelectorAll('[data-instahost]')).toHaveLength(0);

    // While paused, Instagram switches to Bob. Nothing observes the page meanwhile.
    document.body.innerHTML = feedPageAs('bob', feedPost('BBB222'));
    await pause();
    expect(rt.account).toBe('alice');

    await setKillSwitch(false);
    await until(() => expect(controls()).toBe(1));
    expect(rt.account).toBe('bob');
  });

  it('starting paused observes nothing until resumed', async () => {
    await setKillSwitch(true);
    document.body.innerHTML = feedPageAs('alice', feedPost('AAA111'));
    const rt = startRuntime();
    await pause();
    expect(rt.host.dom.observing).toBe(false);
    expect(rt.accounts.running).toBe(false);
    expect(rt.graceTimerPending).toBe(false);
    expect((await loadDirectory()).lastAccount).toBeNull();

    await setKillSwitch(false);
    await until(() => expect(controls()).toBe(1));
  });

  it('stop() releases features, observers, timers and the storage listener', async () => {
    document.body.innerHTML = '<div id="ig-root"></div>';
    const rt = startRuntime();
    await pause();
    expect(rt.graceTimerPending).toBe(true);
    document.body.innerHTML = feedPageAs('alice', feedPost('AAA111'));
    await until(() => expect(controls()).toBe(1));

    rt.stop();
    expect(controls()).toBe(0);
    expect(rt.host.dom.observing).toBe(false);
    expect(rt.graceTimerPending).toBe(false);
    expect(getLiveScopeCount()).toBe(baselineScopes);

    await setSetting(await profileOf('alice'), COPY_CLEAN_LINK.inReels, false);
    document.body.innerHTML = feedPageAs('bob', feedPost('BBB222'));
    await pause();
    expect(controls()).toBe(0);
    expect(rt.host.runningCount).toBe(0);
  });

  it('answers the popup with the account the tab shows, also while paused', async () => {
    document.body.innerHTML = feedPageAs(FIXTURE_ACCOUNT);
    const rt = startRuntime();
    await until(() => expect(rt.account).toBe(FIXTURE_ACCOUNT));
    expect(rt.describeAccount()).toEqual({ account: FIXTURE_ACCOUNT });

    await setKillSwitch(true);
    await until(() => expect(rt.accounts.running).toBe(false));
    document.body.innerHTML = feedPageAs('bob');
    expect(rt.describeAccount()).toEqual({ account: 'bob' });

    // No navigation bar: the last account this page confirmed.
    document.body.innerHTML = storyViewerPage();
    expect(rt.describeAccount()).toEqual({ account: FIXTURE_ACCOUNT });
  });
});
