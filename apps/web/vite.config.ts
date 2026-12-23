import {fileURLToPath} from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import {defineConfig} from 'vite-plus';
import {playwright} from 'vite-plus/test/browser-playwright';

export default defineConfig({
  // Relative asset paths so Electron can load the build from disk.
  base: './',
  plugins: [react(), tailwindcss()],
  // `@/` is the app's own src, as bulletproof-react imports it.
  resolve: {alias: {'@': fileURLToPath(new URL('./src', import.meta.url))}},
  // Runs side by side keep their bundled deps apart.
  ...(process.env['TUKOD_WEB_VITE_CACHE'] && {
    cacheDir: process.env['TUKOD_WEB_VITE_CACHE'],
  }),
  // Bundled before the first test, so none reloads the page partway; and
  // bundled afresh each time, so a rebuilt @tukod/ui is never stale.
  optimizeDeps: {
    force: true,
    include: [
      '@tanstack/react-query',
      '@tanstack/react-router',
      '@trpc/client',
      '@trpc/server/observable',
      '@trpc/tanstack-react-query',
      '@tukod/tool-env',
      '@tukod/ui',
      'lucide-react',
      'motion/react',
      'react-dom/client',
      'vitest-browser-react',
      'zustand',
      'zustand/middleware',
    ],
  },
  server: {
    // Fixed port: the desktop app's dev mode loads this URL.
    port: 5173,
    strictPort: true,
  },
  test: {
    projects: [
      // Plain functions, in Node.
      {extends: true, test: {name: 'unit', include: ['src/**/*.test.ts']}},
      // Components, in real Chromium.
      {
        extends: true,
        test: {
          name: 'components',
          // Its own browser server port: turbo runs libs/ui's beside it.
          // Runs side by side each take their own.
          api: {
            port: Number(process.env['TUKOD_WEB_TEST_PORT'] ?? 23317),
            strictPort: true,
          },
          // Components next to their files; whole screens in tests/.
          include: ['src/**/*.test.tsx', 'tests/**/*.test.tsx'],
          setupFiles: ['src/testing/setup.ts'],
          browser: {
            enabled: true,
            provider: playwright(),
            headless: true,
            instances: [{browser: 'chromium'}],
          },
        },
      },
    ],
  },
});
