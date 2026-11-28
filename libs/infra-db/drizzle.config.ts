import {defineConfig} from 'drizzle-kit';

// `pnpm db:generate` compares the SQLite schema with the last migration and
// writes the next one into migrations/sqlite/. The app applies them on open.
export default defineConfig({
  dialect: 'sqlite',
  schema: './src/adapters/sqlite/schema.ts',
  out: './migrations/sqlite',
});
