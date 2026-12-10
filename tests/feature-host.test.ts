import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeatureContext, FeatureModule } from '../src/core/feature';
import { FeatureHost } from '../src/core/feature-host';
import { getLiveScopeCount } from '../src/core/scope';
import { resolveValues } from '../src/core/settings/resolve';
import type { ExtensionState, FeatureMeta, SettingDefinition } from '../src/core/settings/types';

function toggle(id: string, featureId: string, requires?: string): SettingDefinition {
  return { id, featureId, type: 'toggle', default: true, label: id, description: id, requires };
}

const CATALOG: FeatureMeta[] = [
  {
    id: 'alpha',
    name: 'Alpha',
    category: 'downloads',
    summary: '',
    feasibility: 'direct support',
    verification: { chrome: 'none', firefox: 'none' },
    masterSetting: 'alpha.enabled',
    settings: [toggle('alpha.enabled', 'alpha'), toggle('alpha.extra', 'alpha', 'alpha.enabled')],
  },
  {
    id: 'broken',
    name: 'Broken',
    category: 'downloads',
    summary: '',
    feasibility: 'direct support',
    verification: { chrome: 'none', firefox: 'none' },
    masterSetting: 'broken.enabled',
    settings: [toggle('broken.enabled', 'broken')],
  },
  {
    id: 'absent',
    name: 'Absent',
    category: 'downloads',
    summary: '',
    feasibility: 'direct support',
    verification: { chrome: 'none', firefox: 'none' },
    masterSetting: 'absent.enabled',
    settings: [toggle('absent.enabled', 'absent')],
  },
];

const ALL = CATALOG.flatMap((f) => f.settings);
const state = (overrides: Record<string, boolean> = {}, killSwitch = false, account: string | null = null): ExtensionState => ({
  killSwitch,
  profileId: 'default',
  account,
  values: resolveValues(overrides, ALL),
});

let alphaStarts: FeatureContext[];
let alphaClicks: number;
let brokenStarts: number;
let absentStarts: number;
let modules: FeatureModule[];
let host: FeatureHost;
let baselineScopes: number;

beforeEach(() => {
  document.body.innerHTML = '<main id="page"><button id="native">Like</button></main>';
  alphaStarts = [];
  alphaClicks = 0;
  brokenStarts = 0;
  absentStarts = 0;
  baselineScopes = getLiveScopeCount();
  modules = [
    {
      id: 'alpha',
      styles: '.alpha{}',
      start(ctx) {
        alphaStarts.push(ctx);
        const node = ctx.doc.createElement('div');
        node.setAttribute('data-instahost', 'alpha');
        ctx.doc.body.append(node);
        ctx.scope.own(node);
        ctx.scope.listen(ctx.doc, 'click', () => alphaClicks++);
        ctx.scope.timeout(() => undefined, 60_000);
        ctx.scope.add(ctx.dom.subscribe(() => undefined));
        ctx.scope.add(ctx.nav.subscribe(() => undefined));
      },
    },
    {
      id: 'broken',
      start(ctx) {
        brokenStarts++;
        const node = ctx.doc.createElement('div');
        node.setAttribute('data-instahost', 'broken');
        ctx.doc.body.append(node);
        ctx.scope.own(node);
        throw new Error('selector drift');
      },
    },
    {
      id: 'absent',
      detect: () => 'Not available on this page.',
      start() {
        absentStarts++;
      },
    },
  ];
  host = new FeatureHost(modules, CATALOG, { doc: document, win: window }, { domDelayMs: 0 });
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  host.stopAll();
});

describe('FeatureHost', () => {
  it('starts enabled features and injects their styles', () => {
    host.apply(state());
    expect(host.status('alpha')).toBe('running');
    expect(document.querySelector('[data-instahost="alpha"]')).not.toBeNull();
    expect(document.head.querySelector('style[data-instahost="alpha"]')?.textContent).toBe('.alpha{}');
    expect(host.dom.observing).toBe(true);
    expect(host.nav.active).toBe(true);
  });

  it('isolates a failing feature: cleans up after it and keeps others running', () => {
    host.apply(state());
    expect(host.status('broken')).toBe('failed');
    expect(document.querySelector('[data-instahost="broken"]')).toBeNull();
    expect(host.status('alpha')).toBe('running');
    expect(host.diagnostics.entries().some((e) => e.source === 'broken' && e.event === 'failed')).toBe(true);
    // The failure detail is the error message only.
    expect(host.diagnostics.entries().find((e) => e.event === 'failed')?.detail).toBe('Error: selector drift');
  });

  it('does not retry a failed feature until its settings change', () => {
    host.apply(state());
    host.apply(state({ 'alpha.extra': false }));
    expect(brokenStarts).toBe(1);
    host.apply(state({ 'broken.enabled': false }));
    host.apply(state({ 'broken.enabled': true }));
    expect(brokenStarts).toBe(2);
  });

  it('reports unsupported features without starting them', () => {
    host.apply(state());
    expect(host.status('absent')).toBe('unsupported');
    expect(absentStarts).toBe(0);
  });

  it('global kill switch removes everything and releases listeners, observers and timers', () => {
    host.apply(state());
    expect(getLiveScopeCount()).toBe(baselineScopes + 1);

    host.apply(state({}, true));

    expect(host.status('alpha')).toBe('stopped');
    expect(host.runningCount).toBe(0);
    expect(document.querySelectorAll('[data-instahost]').length).toBe(0);
    expect(host.dom.observing).toBe(false);
    expect(host.dom.subscriberCount).toBe(0);
    expect(host.nav.active).toBe(false);
    expect(getLiveScopeCount()).toBe(baselineScopes);

    document.getElementById('native')?.click();
    expect(alphaClicks).toBe(0);
  });

  it('resumes after the kill switch is turned off', () => {
    host.apply(state());
    host.apply(state({}, true));
    host.apply(state());
    expect(host.status('alpha')).toBe('running');
    expect(document.querySelectorAll('div[data-instahost="alpha"]').length).toBe(1);
  });

  it('restarts a feature when one of its settings changes, with dependencies applied', () => {
    host.apply(state());
    expect(alphaStarts).toHaveLength(1);
    host.apply(state()); // unchanged: no restart
    expect(alphaStarts).toHaveLength(1);
    host.apply(state({ 'alpha.extra': false }));
    expect(alphaStarts).toHaveLength(2);
    expect(alphaStarts[1]?.values['alpha.extra']).toBe(false);
    expect(document.querySelectorAll('div[data-instahost="alpha"]').length).toBe(1);
  });

  it('stops a feature when its master setting turns off', () => {
    host.apply(state());
    host.apply(state({ 'alpha.enabled': false }));
    expect(host.status('alpha')).toBe('stopped');
    expect(document.querySelector('[data-instahost="alpha"]')).toBeNull();
  });

  it('calls a feature’s idle hook whenever it does not run, but not when features stop for an account change', () => {
    const idle = vi.fn();
    const starts = vi.fn();
    const withIdle = new FeatureHost(
      [{ id: 'alpha', start: starts, idle }, { id: 'broken', start: () => { throw new Error('x'); }, idle }],
      CATALOG,
      { doc: document, win: window },
      { domDelayMs: 0 },
    );
    withIdle.apply(state());
    expect(starts).toHaveBeenCalledTimes(1);
    expect(idle).toHaveBeenCalledTimes(1); // the failed feature
    idle.mockClear();
    withIdle.apply(state({ 'alpha.enabled': false }));
    expect(idle).toHaveBeenCalledTimes(2); // alpha turned off, broken still failed
    idle.mockClear();
    withIdle.apply(state({}, true));
    expect(idle).toHaveBeenCalledTimes(2); // paused
    idle.mockClear();
    withIdle.apply(state());
    withIdle.stopAll();
    expect(idle).toHaveBeenCalledTimes(1); // only during apply, for the failed feature
    withIdle.idleAll();
    expect(idle).toHaveBeenCalledTimes(3);
  });

  it('an idle hook that throws is recorded and does not stop other features', () => {
    const host2 = new FeatureHost(
      [{ id: 'alpha', start: () => undefined, idle: () => { throw new Error('idle broke'); } }],
      CATALOG,
      { doc: document, win: window },
      { domDelayMs: 0 },
    );
    expect(() => host2.apply(state({ 'alpha.enabled': false }))).not.toThrow();
    expect(host2.diagnostics.entries().some((e) => e.detail === 'Error: idle broke')).toBe(true);
  });

  it('stopAll releases every feature', () => {
    host.apply(state());
    host.stopAll();
    expect(host.runningCount).toBe(0);
    expect(getLiveScopeCount()).toBe(baselineScopes);
    expect(document.querySelectorAll('[data-instahost]').length).toBe(0);
  });
});
