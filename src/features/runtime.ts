/**
 * Content-script feature modules. Each id must match an entry in catalog.ts.
 */
import type { FeatureModule } from '../core/feature';
import { copyCleanLinkModule } from './copy-clean-link';
import { ghostModeModule } from './ghost-mode';
import { oledThemeModule } from './oled-theme';

export const FEATURE_MODULES: readonly FeatureModule[] = [copyCleanLinkModule, ghostModeModule, oledThemeModule];
