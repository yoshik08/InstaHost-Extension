// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { loadState } from '../src/core/settings/store';
import { DISTRACTIONS, FEATURES_BY_ID, SETTINGS_BY_ID } from '../src/features/catalog';
import { createSettingRow } from '../src/ui/components';

const flush = async () => {
  for (let i = 0; i < 8; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

beforeEach(() => {
  fakeBrowser.reset();
  document.body.innerHTML = '';
});

describe('an option whose feature is off', () => {
  it('says what it needs and turns that on with one press', async () => {
    const row = createSettingRow(SETTINGS_BY_ID.get(DISTRACTIONS.counts)!, FEATURES_BY_ID.get(DISTRACTIONS.id)!, { showFeature: true });
    document.body.append(row.element);
    row.update(await loadState({ account: null }));
    const button = row.element.querySelector<HTMLButtonElement>('.ih-row-dep-enable')!;
    expect(button.hidden).toBe(false);
    expect(button.textContent).toBe('Turn on Fewer distractions');
    button.click();
    await flush();
    const state = await loadState({ account: null });
    expect(state.values[DISTRACTIONS.enabled]).toBe(true);
    row.update(state);
    expect(row.element.querySelector('.ih-row-dep')!.hasAttribute('hidden')).toBe(true);
  });

  it('inside its own card leaves the note to screen readers, with no hidden button', async () => {
    const row = createSettingRow(SETTINGS_BY_ID.get(DISTRACTIONS.counts)!, FEATURES_BY_ID.get(DISTRACTIONS.id)!, { quietMaster: true });
    row.update(await loadState({ account: null }));
    expect(row.element.querySelector('.ih-row-dep')!.classList.contains('ih-sr-only')).toBe(true);
    expect(row.element.querySelector<HTMLButtonElement>('.ih-row-dep-enable')!.hidden).toBe(true);
  });
});
