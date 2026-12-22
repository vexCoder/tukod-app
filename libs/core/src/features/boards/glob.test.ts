import {describe, expect, it} from 'vite-plus/test';
import {globOf} from './glob';

describe('globOf', () => {
  const matches = (pattern: string, paths: string[]) =>
    paths.map(globOf(pattern));

  it('takes `**` as any folders, none included', () => {
    expect(
      matches('src/db/**', [
        'src/db/schema.ts',
        'src/db/migrations/0001.sql',
        'src/dbx/schema.ts',
        'lib/src/db/schema.ts',
      ]),
    ).toEqual([true, true, false, false]);
    expect(
      matches('src/**/*.ts', ['src/a.ts', 'src/x/y/a.ts', 'src/a.tsx']),
    ).toEqual([true, true, false]);
    expect(matches('**', ['a.ts', 'src/x/a.ts'])).toEqual([true, true]);
  });

  it('takes the folders of `**` whole, not part of a name', () => {
    expect(
      matches('**/schema.ts', [
        'schema.ts',
        'src/db/schema.ts',
        'src/db/old-schema.ts',
      ]),
    ).toEqual([true, true, false]);
    expect(matches('src/**/db.ts', ['src/x/db.ts', 'src/mydb.ts'])).toEqual([
      true,
      false,
    ]);
  });

  it('takes `*` as anything but a slash', () => {
    expect(matches('src/*.ts', ['src/a.ts', 'src/x/a.ts'])).toEqual([
      true,
      false,
    ]);
  });

  it("matches a pattern with no slash against a file's name, in any folder", () => {
    expect(
      matches('*.sql', [
        'schema.sql',
        'db/migrations/0001.sql',
        'schema.sql.bak',
        'db/sql',
      ]),
    ).toEqual([true, true, false, false]);
  });

  it('takes `?` as one character, but not a slash', () => {
    expect(matches('W?.md', ['W1.md', 'docs/W2.md', 'W10.md', 'W.md'])).toEqual(
      [true, true, false, false],
    );
    expect(matches('a?b', ['a/b', 'axb'])).toEqual([false, true]);
  });

  it('takes other signs as they are, and a leading ./ or / or backslashes or spaces around it as a plain path', () => {
    expect(matches('a+b.ts', ['a+b.ts', 'aab.ts'])).toEqual([true, false]);
    expect(matches('*.ts', ['ats'])).toEqual([false]);
    expect(matches('app/[id]/(x).ts', ['app/[id]/(x).ts'])).toEqual([true]);
    for (const pattern of [
      './src/db/**',
      '/src/db/**',
      'src\\db\\**',
      ' src/db/** ',
    ]) {
      expect(matches(pattern, ['src/db/a.ts', 'src/a.ts'])).toEqual([
        true,
        false,
      ]);
    }
  });
});
