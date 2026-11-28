import {defineConfig} from '@playwright/test';

// End-to-end tests launch the built app (`pnpm build` first; turbo's
// `test:e2e` does it). Vitest skips these files: they end in `.e2e.ts`.
export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: '*.e2e.ts',
  timeout: 60_000,
  workers: 1,
  use: {trace: 'retain-on-failure'},
});
