import {readdirSync} from 'node:fs';
import {createRequire} from 'node:module';
import {dirname, resolve} from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import {defineConfig} from 'vite-plus';
import {playwright} from 'vite-plus/test/browser-playwright';

/** UI SDK's component docs, one per entry, like `select.md`. */
const UI_SDK = resolve(
  dirname(createRequire(import.meta.url).resolve('@ui-sdk/react/package.json')),
  'docs/components',
);

export default defineConfig({
  // `@/` is `src/`, as in tsconfig.json: copied-in components import from it.
  resolve: {alias: {'@': resolve(import.meta.dirname, 'src')}},
  // Bundled up front: found mid-run, a new entry reloads the page and fails
  // the test that imported it.
  optimizeDeps: {
    include: [
      ...readdirSync(UI_SDK).flatMap(file =>
        file.endsWith('.md') ? [`@ui-sdk/react/${file.slice(0, -3)}`] : [],
      ),
      '@ui-sdk/react/primitive',
      '@ui-sdk/core',
      'highlight.js/lib/languages/*',
      'lowlight',
      'lucide-react',
      'react-markdown',
      'remark-breaks',
      'remark-gfm',
      'vitest-browser-react',
    ],
  },
  pack: {
    entry: ['src/index.ts'],
    format: ['esm'],
    platform: 'browser',
    // A picture goes in as its data: a lib has no page to serve it from.
    loader: {'.svg': 'dataurl'},
    tsconfig: 'tsconfig.build.json',
    dts: true,
    sourcemap: true,
  },
  test: {
    projects: [
      // Plain functions, in Node.
      {extends: true, test: {name: 'unit', include: ['src/**/*.test.ts']}},
      // Components, in real Chromium, with their styles, so a test can
      // check what they look like.
      {
        extends: true,
        plugins: [tailwindcss()],
        test: {
          name: 'components',
          // Its own browser server port: turbo runs the web app's beside it,
          // and runs side by side each take their own.
          api: {
            port: Number(process.env['TUKOD_UI_TEST_PORT'] ?? 23316),
            strictPort: true,
          },
          include: ['src/**/*.test.tsx'],
          setupFiles: ['./src/test-setup.ts'],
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
