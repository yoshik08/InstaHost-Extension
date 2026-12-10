import { describe, expect, it } from 'vitest';
import { CATEGORIES, FEATURE_ORDER, FEATURES, OPTION_GROUPS } from '../src/features/catalog';

describe('dashboard layout data', () => {
  it('puts every feature in a known section, and every section has a feature', () => {
    const ids = new Set(CATEGORIES.map((c) => c.id));
    for (const feature of FEATURES) expect(ids.has(feature.category), feature.id).toBe(true);
    for (const category of CATEGORIES) {
      expect(FEATURES.some((f) => f.category === category.id), category.id).toBe(true);
      expect(category.summary.length).toBeGreaterThan(10);
    }
  });

  it('orders every feature exactly once', () => {
    expect(new Set(FEATURE_ORDER).size).toBe(FEATURE_ORDER.length);
    expect([...FEATURE_ORDER].sort()).toEqual(FEATURES.map((f) => f.id).sort());
  });

  it('groups only real options of the same feature, each at most once', () => {
    for (const [featureId, groups] of Object.entries(OPTION_GROUPS)) {
      const feature = FEATURES.find((f) => f.id === featureId);
      expect(feature, featureId).toBeDefined();
      const seen = new Set<string>();
      for (const group of groups) {
        expect(group.settings.length, group.label).toBeGreaterThan(0);
        for (const id of group.settings) {
          expect(seen.has(id), id).toBe(false);
          seen.add(id);
          expect(feature!.settings.some((s) => s.id === id && s.id !== feature!.masterSetting), id).toBe(true);
        }
      }
      // A grouped card leaves no option orphaned above the groups.
      const options = feature!.settings.filter((s) => s.id !== feature!.masterSetting).map((s) => s.id);
      expect(options.filter((id) => !seen.has(id)), featureId).toEqual([]);
    }
  });
});
