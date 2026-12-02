import {describe, expect, it} from 'vite-plus/test';
import {changedFiles} from './changed-files';

const PATCH = [
  'diff --git a/src/auth.ts b/src/auth.ts',
  'index 1111111..2222222 100644',
  '--- a/src/auth.ts',
  '+++ b/src/auth.ts',
  '@@ -1,2 +1,2 @@',
  '-const x = 1;',
  '+const x = 2;',
  ' diff --git is only words here',
  'diff --git a/logo.png b/logo.png',
  'Binary files a/logo.png and b/logo.png differ',
  'diff --git a/old.ts b/new.ts',
  'similarity index 100%',
  'rename from old.ts',
  'rename to new.ts',
  '',
].join('\n');

describe('changedFiles', () => {
  it('counts each file the diff changes, binary and renamed ones too', () => {
    expect(changedFiles(PATCH)).toBe(3);
  });

  it('is none for an empty diff', () => {
    expect(changedFiles('')).toBe(0);
  });
});
