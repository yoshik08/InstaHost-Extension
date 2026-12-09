/**
 * Keyboard shortcut ids and their manifest entries (src/core/shortcuts.ts runs them).
 * No imports: wxt.config.ts reads this file while building.
 */
export const COMMANDS = {
  pause: 'toggle-pause',
  ghost: 'toggle-ghost',
  dashboard: 'open-dashboard',
} as const;

/** Manifest entries. Suggested keys only: the browser may refuse one already in use and leave it unset. */
export const COMMAND_MANIFEST = {
  [COMMANDS.pause]: { suggested_key: { default: 'Alt+Shift+P' }, description: 'Pause or resume InstaHost on every Instagram tab' },
  [COMMANDS.ghost]: { suggested_key: { default: 'Alt+Shift+G' }, description: 'Turn Ghost mode on or off' },
  [COMMANDS.dashboard]: { description: 'Open InstaHost settings' },
} as const;
