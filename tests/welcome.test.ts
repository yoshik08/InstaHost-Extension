// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { createWelcomeCard, WELCOME_STARTS } from '../src/entrypoints/options/welcome';
import { PRESETS } from '../src/core/settings/presets';
import { welcomeItem } from '../src/core/settings/quick';
import { loadState } from '../src/core/settings/store';
import { FEATURES_BY_ID } from '../src/features/catalog';

const flush = async () => {
  for (let i = 0; i < 8; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

async function mount() {
  const errors: string[] = [];
  const card = createWelcomeCard((m) => errors.push(m));
  document.body.append(card.element);
  card.update(await loadState({ account: null }), 'Default');
  await flush();
  return { card, errors, el: card.element };
}

beforeEach(() => {
  fakeBrowser.reset();
  document.body.innerHTML = '';
});

describe('first-run welcome', () => {
  it('stays hidden unless a fresh install marked it pending', async () => {
    expect((await mount()).el.hidden).toBe(true);
    document.body.innerHTML = '';
    await welcomeItem.setValue('done');
    expect((await mount()).el.hidden).toBe(true);
  });

  it('offers named starting points, Standard first and chosen', async () => {
    await welcomeItem.setValue('pending');
    const { el } = await mount();
    expect(el.hidden).toBe(false);
    const labels = [...el.querySelectorAll('label')].map((l) => l.querySelector('.ih-welcome-name')?.textContent);
    expect(labels).toEqual(WELCOME_STARTS.map((s) => s.name));
    expect(el.querySelector<HTMLInputElement>('input[value="standard"]')!.checked).toBe(true);
    expect(el.querySelector('.ih-btn-primary')!.textContent).toBe('Start with Standard');
  });

  it('applies the chosen preset to the profile, then never shows again', async () => {
    await welcomeItem.setValue('pending');
    const { el, errors } = await mount();
    const minimal = el.querySelector<HTMLInputElement>('input[value="minimal"]')!;
    minimal.checked = true;
    minimal.dispatchEvent(new Event('change'));
    expect(el.querySelector('.ih-btn-primary')!.textContent).toBe('Start with Minimal');
    expect(el.querySelector('.ih-welcome-status')!.textContent).toMatch(/settings change in “Default”/);
    el.querySelector<HTMLButtonElement>('.ih-btn-primary')!.click();
    await flush();
    const state = await loadState({ account: null });
    for (const [id, value] of Object.entries(PRESETS.find((p) => p.id === 'minimal')!.values)) expect(state.values[id], id).toBe(value);
    expect(state.values[FEATURES_BY_ID.get('downloads')!.masterSetting]).toBe(false);
    expect(await welcomeItem.getValue()).toBe('done');
    expect(el.hidden).toBe(true);
    expect(errors).toEqual([]);
  });

  it('Skip and Standard change no setting', async () => {
    await welcomeItem.setValue('pending');
    const before = (await loadState({ account: null })).values;
    const { el } = await mount();
    el.querySelector<HTMLButtonElement>('.ih-actions .ih-btn:not(.ih-btn-primary)')!.click();
    await flush();
    expect(await welcomeItem.getValue()).toBe('done');
    expect((await loadState({ account: null })).values).toEqual(before);
  });
});

describe('keyboard shortcuts card', () => {
  it('reports each declared command with the key the browser assigned, and unset ones as empty', async () => {
    const { describeShortcuts } = await import('../src/entrypoints/options/shortcuts');
    const items = describeShortcuts([
      { name: 'toggle-ghost', shortcut: 'Alt+Shift+G' },
      { name: 'toggle-pause', shortcut: '' },
    ]);
    expect(items.map((i) => [i.name, i.shortcut])).toEqual([
      ['toggle-pause', ''],
      ['toggle-ghost', 'Alt+Shift+G'],
      ['open-dashboard', ''],
    ]);
    expect(items.every((i) => i.description.length > 0)).toBe(true);
    expect(items.map((i) => i.suggested)).toEqual([true, true, false]);
  });
});
