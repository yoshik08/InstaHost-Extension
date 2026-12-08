import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { FeatureHost } from '../src/core/feature-host';
import { resolveValues } from '../src/core/settings/resolve';
import { saveList } from '../src/core/settings/lists';
import { ALL_SETTINGS, CONTENT_FILTERS, FEATURES } from '../src/features/catalog';
import { FOLD_ATTR } from '../src/features/content-filters';
import { FEATURE_MODULES } from '../src/features/runtime';
import { queryWithin } from '../src/instagram/query';
import { feedPage, storiesTray } from './fixtures/instagram';

describe('queryWithin', () => {
  it('includes the root itself when it matches', () => {
    document.body.innerHTML = '<div id="r" class="x"><span class="x"></span></div>';
    const root = document.querySelector('#r')!;
    expect(queryWithin(root, '.x').map((e) => e.tagName)).toEqual(['DIV', 'SPAN']);
    expect(queryWithin(document, '.x')).toHaveLength(2);
  });
});

describe('an element Instagram renders again on its own', () => {
  let host: FeatureHost;
  beforeEach(() => {
    fakeBrowser.reset();
    history.pushState(null, '', '/');
    document.body.innerHTML = feedPage(storiesTray());
    host = new FeatureHost(FEATURE_MODULES.filter((m) => m.id === CONTENT_FILTERS.id), FEATURES, { doc: document, win: window }, { domDelayMs: 0 });
  });
  afterEach(() => host.stopAll());

  it('a story button added on its own (no wrapper) is still hidden for a hidden account', async () => {
    await saveList('default', 'hiddenAccounts', ['four']);
    host.apply({ killSwitch: false, profileId: 'default', account: 'alice', values: resolveValues({}, ALL_SETTINGS) });
    for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0));
    host.dom.flushNow();
    // Instagram adds the new circle straight into the list, as a bare button.
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-label', 'Story by four, not seen');
    document.querySelector('[data-test="stories"] ul')!.append(button);
    await new Promise((resolve) => setTimeout(resolve, 0));
    host.dom.flushNow();
    expect(button.hasAttribute(FOLD_ATTR)).toBe(true);
  });
});
