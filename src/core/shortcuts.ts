/**
 * Browser keyboard shortcuts (FEATURES.md: adv.keyboard-shortcuts; PRD
 * "Keyboard shortcuts"). Declared as manifest commands, so the browser lets
 * people see and change the keys (chrome://extensions/shortcuts, Firefox's
 * add-on shortcut settings). Run in the background script.
 *
 * Ghost mode is switched for the settings profile of the Instagram account
 * seen most recently, the same profile the popup shows first.
 */
import { GHOST_MODE } from '../features/catalog';
import { COMMANDS } from './commands';
import { loadDirectory, loadSnapshot, setKillSwitch, setSetting } from './settings/store';

export { COMMANDS, COMMAND_MANIFEST } from './commands';

export interface CommandEffects {
  openDashboard(): Promise<unknown> | void;
}

/** Run one command. Returns what changed, for tests and for a badge later. */
export async function runCommand(command: string, effects: CommandEffects): Promise<'paused' | 'resumed' | 'ghost-on' | 'ghost-off' | 'opened' | null> {
  if (command === COMMANDS.pause) {
    const { state } = await loadSnapshot();
    await setKillSwitch(!state.killSwitch);
    return state.killSwitch ? 'resumed' : 'paused';
  }
  if (command === COMMANDS.ghost) {
    const directory = await loadDirectory();
    const { state } = await loadSnapshot({ account: directory.lastAccount ?? null });
    const next = state.values[GHOST_MODE.enabled] !== true;
    await setSetting(state.profileId, GHOST_MODE.enabled, next);
    return next ? 'ghost-on' : 'ghost-off';
  }
  if (command === COMMANDS.dashboard) {
    await effects.openDashboard();
    return 'opened';
  }
  return null;
}
