/**
 * Content-script feature modules. Each id must match an entry in catalog.ts.
 */
import type { FeatureModule } from '../core/feature';
import { accentColorModule } from './accent-color';
import { chatBackgroundsModule } from './chat-backgrounds';
import { chatToolsModule } from './chat-tools';
import { followRequestsModule } from './follow-requests';
import { listFilterModule } from './list-filter';
import { notificationHistoryModule } from './notification-history';
import { cleanFeedModule } from './clean-feed';
import { confirmActionsModule } from './confirm-actions';
import { contentFiltersModule } from './content-filters';
import { copyCleanLinkModule } from './copy-clean-link';
import { directLinksModule } from './direct-links';
import { distractionsModule } from './distractions';
import { dmTemplatesModule } from './dm-templates';
import { downloadsModule } from './downloads';
import { exactDatesModule } from './exact-dates';
import { followerAnalysisModule } from './follower-analysis';
import { ghostButtonModule } from './ghost-button';
import { ghostModeModule } from './ghost-mode';
import { instagramFontModule } from './instagram-font';
import { instagramMenuModule } from './instagram-menu';
import { oledThemeModule } from './oled-theme';
import { photoViewerModule } from './photo-viewer';
import { profileToolsModule } from './profile-tools';
import { reelAutoScrollModule } from './reel-autoscroll';
import { reelLimitsModule } from './reel-limits';
import { simplifyModule } from './simplify';
import { startPageModule } from './start-page';
import { storyToolsModule } from './story-tools';
import { videoControlsModule } from './video-controls';
import { videoSpeedModule } from './video-speed';
import { watchlistModule } from './watchlist';

export const FEATURE_MODULES: readonly FeatureModule[] = [
  copyCleanLinkModule,
  directLinksModule,
  ghostModeModule,
  ghostButtonModule,
  instagramMenuModule,
  cleanFeedModule,
  contentFiltersModule,
  distractionsModule,
  simplifyModule,
  startPageModule,
  exactDatesModule,
  instagramFontModule,
  accentColorModule,
  videoSpeedModule,
  videoControlsModule,
  reelLimitsModule,
  reelAutoScrollModule,
  downloadsModule,
  photoViewerModule,
  profileToolsModule,
  followerAnalysisModule,
  followRequestsModule,
  listFilterModule,
  notificationHistoryModule,
  watchlistModule,
  storyToolsModule,
  dmTemplatesModule,
  chatBackgroundsModule,
  chatToolsModule,
  confirmActionsModule,
  oledThemeModule,
];
