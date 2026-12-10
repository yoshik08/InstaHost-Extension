import { defineConfig } from 'wxt';
import { MEDIA_HOST_PERMISSIONS } from './src/core/downloads/protocol';
import { COMMAND_MANIFEST } from './src/core/commands';

const INSTAGRAM_ORIGIN = 'https://www.instagram.com/*';

// See ARCHITECTURE.md ("Permissions") before adding a permission.
export default defineConfig({
  srcDir: 'src',
  manifestVersion: 3,
  zip: {
    name: 'instahost',
  },
  manifest: ({ browser }) => ({
    name: 'InstaHost',
    description:
      'Customize Instagram Web in your own session. Open source, local only, no account or backend.',
    permissions: ['storage', 'downloads'],
    host_permissions: [INSTAGRAM_ORIGIN, ...MEDIA_HOST_PERMISSIONS],
    action: {
      default_title: 'InstaHost',
    },
    // The App lock's passcode form, framed on instagram.com's lock cover so the passcode is never typed into Instagram's page.
    web_accessible_resources: [{ resources: ['unlock.html'], matches: [INSTAGRAM_ORIGIN] }],
    // Keyboard shortcuts, changeable in the browser's extension shortcut settings (src/core/shortcuts.ts).
    commands: COMMAND_MANIFEST,
    ...(browser === 'firefox'
      ? {
          browser_specific_settings: {
            gecko: {
              id: 'instahost@instahost',
              strict_min_version: '140.0',
              data_collection_permissions: { required: ['none'] },
            },
          },
        }
      : {}),
  }),
});
