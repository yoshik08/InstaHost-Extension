import type { SettingDefinition, SettingValue, SettingValues } from './types';

/** Merge stored values over defaults, ignoring unknown ids and wrong types. */
export function resolveValues(
  stored: Readonly<Record<string, unknown>> | null | undefined,
  definitions: readonly SettingDefinition[],
): SettingValues {
  const values: Record<string, SettingValue> = {};
  for (const def of definitions) {
    const raw = stored?.[def.id];
    values[def.id] = typeof raw === typeof def.default ? (raw as SettingValue) : def.default;
  }
  return values;
}

/** A setting is active when it is on and every setting it requires is active. */
export function isSettingActive(
  id: string,
  values: SettingValues,
  definitions: ReadonlyMap<string, SettingDefinition>,
): boolean {
  const seen = new Set<string>();
  let current: string | undefined = id;
  while (current !== undefined) {
    if (seen.has(current)) return false; // dependency cycle: treat as off
    seen.add(current);
    if (values[current] !== true) return false;
    current = definitions.get(current)?.requires;
  }
  return true;
}

/** The first setting in the dependency chain that is off, if any. */
export function blockingDependency(
  id: string,
  values: SettingValues,
  definitions: ReadonlyMap<string, SettingDefinition>,
): SettingDefinition | undefined {
  let requires = definitions.get(id)?.requires;
  const seen = new Set<string>([id]);
  while (requires !== undefined && !seen.has(requires)) {
    seen.add(requires);
    const def = definitions.get(requires);
    if (!def) return undefined;
    if (values[requires] !== true) return def;
    requires = def.requires;
  }
  return undefined;
}
