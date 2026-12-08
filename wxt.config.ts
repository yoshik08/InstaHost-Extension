import { defineConfig } from 'wxt';
import { MEDIA_HOST_PERMISSIONS } from './src/core/downloads/protocol';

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
