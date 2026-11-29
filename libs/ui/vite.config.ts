import {resolve} from 'node:path';
import {defineConfig} from 'vite-plus';
import {playwright} from 'vite-plus/test/browser-playwright';

export default defineConfig({
  // `@/` is `src/`, as in tsconfig.json: copied-in components import from it.
  resolve: {alias: {'@': resolve(import.meta.dirname, 'src')}},
  pack: {
    entry: ['src/index.ts'],
    format: ['esm'],
    platform: 'browser',
    dts: true,
    sourcemap: true,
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
