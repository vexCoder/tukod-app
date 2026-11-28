import {fileURLToPath} from 'node:url';

// This file sits one folder below the package root both as source (src/) and
// once bundled (dist/index.mjs), so the same relative path works for both.
export const sqliteMigrations = fileURLToPath(
  new URL('../migrations/sqlite', import.meta.url),
);
