import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import {defineConfig} from 'vite-plus';
import {playwright} from 'vite-plus/test/browser-playwright';

export default defineConfig({
  // Relative asset paths so Electron can load the build from disk.
  base: './',
  plugins: [react(), tailwindcss()],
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
          api: {port: 23317, strictPort: true},
          include: ['src/**/*.test.tsx'],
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
