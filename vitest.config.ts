import { defineConfig } from 'vitest/config';
import { WxtVitest } from 'wxt/testing/vitest-plugin';

// Run through `npm test` (scripts/vitest.mjs), which fixes the Windows
// drive-letter casing that otherwise breaks Vitest. See TESTING.md.
export default defineConfig({
  plugins: [WxtVitest()],
  test: {
    environment: 'happy-dom',
    environmentOptions: {
      happyDOM: { url: 'https://www.instagram.com/' },
    },
    include: ['tests/**/*.test.ts'],
    restoreMocks: true,
  },
});
