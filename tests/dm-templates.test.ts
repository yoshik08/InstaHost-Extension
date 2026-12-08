import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { FeatureHost } from '../src/core/feature-host';
import { getLiveScopeCount } from '../src/core/scope';
import { resolveValues } from '../src/core/settings/resolve';
import { loadList, normalizeList, parseListText, saveList, TEMPLATE_LIMIT } from '../src/core/settings/lists';
import type { ExtensionState } from '../src/core/settings/types';
import { ALL_SETTINGS, DM_TEMPLATES, FEATURES } from '../src/features/catalog';
import { CONTROL_NAME, findComposer } from '../src/features/dm-templates';
import { FEATURE_MODULES } from '../src/features/runtime';
import { navBar } from './fixtures/instagram';

const BUTTON = `[data-instahost-control="${CONTROL_NAME}"]`;
let host: FeatureHost;
let baselineScopes: number;
const state = (overrides: Record<string, boolean> = {}, profileId = 'default', killSwitch = false): ExtensionState => ({
  killSwitch,
  profileId,
  account: 'alice',
  values: resolveValues(overrides, ALL_SETTINGS),
});
const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0));
  host.dom.flushNow();
};
const thread = () => `<div id="ig-root">${navBar()}<main role="main"><section class="thread">
  <div class="messages"><div>Hello</div></div>
  <div class="composer-row" data-test="row"><div role="button"><svg aria-label="Emoji"></svg></div>
    <div class="holder"><div role="textbox" contenteditable="true" aria-label="Message" data-test="box"></div></div>
    <div role="button">Send</div></div></section></main></div>`;
const menuRoot = () => document.querySelector('[data-instahost="templates-menu"]')!.shadowRoot!;
const items = () => Array.from(menuRoot().querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
const box = () => document.querySelector<HTMLElement>('[data-test="box"]')!;

beforeEach(() => {
  fakeBrowser.reset();
  history.pushState(null, '', '/direct/t/123/');
  document.body.innerHTML = thread();
  baselineScopes = getLiveScopeCount();
  host = new FeatureHost(FEATURE_MODULES.filter((m) => m.id === DM_TEMPLATES.id), FEATURES, { doc: document, win: window }, { domDelayMs: 0 });
});

afterEach(() => {
  host.stopAll();
  history.pushState(null, '', '/');
});

describe('template lists', () => {
  it('keep case and commas, one per line, bounded', () => {
    expect(parseListText('dmTemplates', 'Thanks, talk soon!\n  Hi   there \nThanks, talk soon!')).toEqual(['Thanks, talk soon!', 'Hi there']);
    expect(normalizeList('dmTemplates', Array.from({ length: 80 }, (_, i) => `t${i}`))).toHaveLength(TEMPLATE_LIMIT);
    expect(normalizeList('dmTemplates', ['x'.repeat(501)])).toEqual([]);
  });
});

describe('Message templates', () => {
  it('puts one named button just before the message box, only in conversations', () => {
    host.apply(state());
    const button = document.querySelector(BUTTON)!;
    expect(button.getAttribute('aria-label')).toBe('Message templates');
    expect(button.nextElementSibling?.classList.contains('holder')).toBe(true);
    host.apply(state());
    expect(document.querySelectorAll(BUTTON)).toHaveLength(1);
    expect(findComposer(document)).toBe(box());
  });

  it('lists the profile’s templates and inserts the chosen one into the box without sending', async () => {
    await saveList('default', 'dmTemplates', ['Thanks, talk soon!', 'On my way']);
    host.apply(state());
    await flush();
    document.querySelector<HTMLButtonElement>(BUTTON)!.click();
    expect(items().map((b) => b.textContent)).toEqual(['Thanks, talk soon!', 'On my way', 'Save this message as a template']);
    items()[1]!.click();
    expect(box().textContent).toBe('On my way');
    expect(document.querySelector('[data-instahost="templates-menu"]')!.shadowRoot!.querySelector('.menu')!.hasAttribute('hidden')).toBe(true);
  });

  it('saves what was typed as a new template, for the active profile', async () => {
    host.apply(state());
    await flush();
    box().textContent = 'See you at 6';
    document.querySelector<HTMLButtonElement>(BUTTON)!.click();
    expect(items()[0]!.getAttribute('aria-disabled')).toBe('true'); // "No templates yet"
    items().at(-1)!.click();
    await flush();
    expect(await loadList('default', 'dmTemplates')).toEqual(['See you at 6']);
    expect(menuRoot().querySelector('[role="status"]')!.textContent).toBe('Template saved');
    expect(items().at(-1)!.getAttribute('aria-disabled')).toBe('true'); // already saved
  });

  it('opens with Alt+T inside the message box', async () => {
    host.apply(state());
    await flush();
    box().dispatchEvent(new KeyboardEvent('keydown', { key: 't', altKey: true, bubbles: true, cancelable: true }));
    expect(items().length).toBeGreaterThan(0);
  });

  it('follows the active profile and cleans up', async () => {
    await saveList('p-work', 'dmTemplates', ['Work reply']);
    host.apply(state());
    await flush();
    host.apply(state({}, 'p-work'));
    await flush();
    document.querySelector<HTMLButtonElement>(BUTTON)!.click();
    expect(items()[0]!.textContent).toBe('Work reply');
    host.apply(state({}, 'p-work', true));
    expect(document.querySelectorAll(`${BUTTON}, [data-instahost="templates-menu"]`)).toHaveLength(0);
    expect(getLiveScopeCount()).toBe(baselineScopes);
  });
});
