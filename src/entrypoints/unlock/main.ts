/**
 * The passcode form shown on instagram.com's lock screen (privacy.app-lock).
 * This is an extension page framed by the cover (src/features/app-lock-page.ts):
 * Instagram's scripts cannot read a cross-origin frame, so the passcode is
 * never typed into Instagram's page. The cover removes itself once unlocked.
 */
import '../../ui/tokens.css';
import '../../ui/base.css';
import './unlock.css';
import { installLockGate } from '../../ui/lock-gate';

const app = document.getElementById('app')!;
installLockGate({ content: app, what: 'InstaHost' });

// The cover focuses this frame when it loads; put the caret in the passcode box.
const focusInput = () => document.querySelector<HTMLInputElement>('.ih-lock-gate:not([hidden]) input')?.focus();
window.addEventListener('focus', focusInput);
