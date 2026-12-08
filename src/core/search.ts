/**
 * Typo-tolerant search used by the popup and the dashboard.
 * Every query word must match some word of an item, exactly, as a prefix, as a
 * substring, or within a small edit distance that grows with word length.
 */
import { FEATURES } from '../features/catalog';
import { NOT_OFFERED, type NotOffered } from '../features/not-offered';
import type { FeatureMeta, SettingDefinition } from './settings/types';

export interface WeightedText {
  text: string;
  weight: number;
}

export interface SearchHit<T> {
  item: T;
  score: number;
}

export function normalize(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function tokenize(text: string): string[] {
  const normalized = normalize(text);
  return normalized ? normalized.split(' ') : [];
}

function allowedTypos(length: number): number {
  if (length <= 3) return 0;
  if (length <= 6) return 1;
  return 2;
}

/** Optimal string alignment distance, stopping early once it exceeds `max`. */
export function editDistance(a: string, b: string, max = Number.POSITIVE_INFINITY): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const rows = a.length + 1;
  const cols = b.length + 1;
  const d: number[][] = Array.from({ length: rows }, () => new Array<number>(cols).fill(0));
  for (let i = 0; i < rows; i++) d[i]![0] = i;
  for (let j = 0; j < cols; j++) d[0]![j] = j;
  for (let i = 1; i < rows; i++) {
    let rowMin = Number.POSITIVE_INFINITY;
    for (let j = 1; j < cols; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let value = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        value = Math.min(value, d[i - 2]![j - 2]! + 1);
      }
      d[i]![j] = value;
      if (value < rowMin) rowMin = value;
    }
    if (rowMin > max) return max + 1;
  }
  return d[rows - 1]![cols - 1]!;
}

function wordScore(query: string, word: string): number {
  if (word === query) return 1;
  if (word.startsWith(query)) return 0.9;
  if (query.length >= 3 && word.includes(query)) return 0.6;
  const max = allowedTypos(query.length);
  if (max === 0) return 0;
  const whole = editDistance(query, word, max);
  const prefix = word.length > query.length ? editDistance(query, word.slice(0, query.length), max) : whole;
  const distance = Math.min(whole, prefix);
  return distance <= max ? 0.5 - 0.1 * distance : 0;
}

export function fuzzySearch<T>(
  query: string,
  items: readonly T[],
  fields: (item: T) => readonly WeightedText[],
): SearchHit<T>[] {
  const queryWords = tokenize(query);
  if (queryWords.length === 0) return [];
  const hits: SearchHit<T>[] = [];
  for (const item of items) {
    const words = fields(item).flatMap((field) =>
      tokenize(field.text).map((word) => ({ word, weight: field.weight })),
    );
    let total = 0;
    let matchedAll = true;
    for (const q of queryWords) {
      let best = 0;
      for (const { word, weight } of words) {
        const score = wordScore(q, word) * weight;
        if (score > best) best = score;
      }
      if (best === 0) {
        matchedAll = false;
        break;
      }
      total += best;
    }
    if (matchedAll) hits.push({ item, score: total });
  }
  return hits.sort((a, b) => b.score - a.score);
}

export interface SettingSearchItem {
  setting: SettingDefinition;
  feature: FeatureMeta;
}

export function searchSettings(
  query: string,
  features: readonly FeatureMeta[] = FEATURES,
): SearchHit<SettingSearchItem>[] {
  const items = features.flatMap((feature) =>
    feature.settings.map((setting) => ({ setting, feature })),
  );
  return fuzzySearch(query, items, ({ setting, feature }) => [
    { text: setting.label, weight: 3 },
    { text: feature.name, weight: 2 },
    { text: (setting.keywords ?? []).join(' '), weight: 2 },
    { text: (feature.keywords ?? []).join(' '), weight: 1.5 },
    { text: setting.description, weight: 1 },
  ]);
}

/** Behaviors InstaHost does not offer, so a search for them gets an answer instead of nothing. */
export function searchNotOffered(query: string, items: readonly NotOffered[] = NOT_OFFERED): SearchHit<NotOffered>[] {
  return fuzzySearch(query, items, (item) => [
    { text: item.name, weight: 3 },
    { text: item.keywords.join(' '), weight: 2 },
    { text: item.reason, weight: 0.5 },
  ]);
}
