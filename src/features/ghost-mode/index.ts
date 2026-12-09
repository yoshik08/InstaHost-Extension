/**
 * Ghost mode's isolated-world half: sends the active account's ghost settings
 * to the page-world shim (shim.ts) and counts what the shim held back, for
 * the popup. See FEATURES.md (privacy.ghost-mode).
 *
 * - Running: the shim gets this account's settings.
 * - Stopped (account change, restart): the shim is told settings are not
 *   known, so it holds recognized signals until the next settings arrive.
 * - Idle (off, paused, unsupported, or InstaHost unloading): the shim is told
 *   ghost mode is off and forwards everything.
 */
import type { FeatureContext, FeatureEnv, FeatureModule } from '../../core/feature';
import { GHOST_CATEGORIES, type GhostCategory } from '../../instagram/signals';
import { GHOST_MODE } from '../catalog';
import {
  BLOCKED_EVENT,
  CONFIG_EVENT,
  encodeConfig,
  GHOST_OFF,
  isGhostCategory,
  PING_EVENT,
  PONG_EVENT,
  type GhostConfig,
} from './protocol';
import { PAGE_STYLES, startGhostPage } from './page';

export interface GhostStatus {
  /** The shim is installed in this page. False on a tab opened before InstaHost was installed or updated. */
  shim: boolean;
  /** Settings in force, or null when ghost mode is not running on this page. */
  config: GhostConfig | null;
  /** Signals held back on this page since it loaded. */
  held: Record<GhostCategory, number>;
}

const held: Record<GhostCategory, number> = { storySeen: 0, dmRead: 0, typing: 0, recentSearch: 0 };
let active: GhostConfig | null = null;

function post(doc: Document, config: GhostConfig | null): void {
  doc.dispatchEvent(new CustomEvent(CONFIG_EVENT, { detail: encodeConfig(config) }));
}

/** Whether the page-world shim answers. Synchronous: event listeners run during dispatch. */
export function shimPresent(doc: Document): boolean {
  let answered = false;
  const onPong = () => {
    answered = true;
  };
  doc.addEventListener(PONG_EVENT, onPong);
  try {
    doc.dispatchEvent(new CustomEvent(PING_EVENT));
  } finally {
    doc.removeEventListener(PONG_EVENT, onPong);
  }
  return answered;
}

export function ghostStatus(doc: Document): GhostStatus {
  return { shim: shimPresent(doc), config: active, held: { ...held } };
}

/** For tests: forget counts and state between pages. */
export function resetGhostStatus(): void {
  active = null;
  for (const category of GHOST_CATEGORIES) held[category] = 0;
}

function detailOf(event: Event): unknown {
  const detail = (event as CustomEvent).detail;
  if (detail !== undefined && detail !== null) return detail;
  // Firefox: an event created by the page may expose its detail only through wrappedJSObject.
  return (event as Event & { wrappedJSObject?: CustomEvent }).wrappedJSObject?.detail;
}

function startGhostMode(ctx: FeatureContext): void {
  const { doc, scope, values } = ctx;
  const config: GhostConfig = {
    storySeen: values[GHOST_MODE.storySeen] === true,
    dmRead: values[GHOST_MODE.dmRead] === true,
    typing: values[GHOST_MODE.typing] === true,
    recentSearch: values[GHOST_MODE.recentSearch] === true,
  };
  scope.listen(doc, BLOCKED_EVENT, (event) => {
    const category = detailOf(event);
    if (isGhostCategory(category) && active?.[category]) held[category]++;
  });
  scope.add(() => {
    active = null;
    post(doc, null);
  });
  active = config;
  post(doc, config);
  // Exceptions, Mark as read and the local seen and read marks (page.ts).
  startGhostPage(ctx, config, (next) => {
    active = next;
    post(doc, next);
  });
}

export const ghostModeModule: FeatureModule = {
  id: GHOST_MODE.id,
  styles: PAGE_STYLES,
  start: startGhostMode,
  idle({ doc }: FeatureEnv) {
    active = null;
    post(doc, GHOST_OFF);
  },
};
