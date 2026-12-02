import {describe, expect, it} from 'vite-plus/test';
import {foldedOf, isGenerated, remembered, shownAs} from './folds';

/** A text file changing `added` and `removed` lines, in one hunk. */
function text(path: string, added: number, removed = 0) {
  return {
    path,
    added,
    removed,
    binary: null,
    hunks: [
      {
        header: '@@ -1 +1 @@',
        oldStart: 1,
        oldCount: 1,
        newStart: 1,
        newCount: 1,
        lines: [],
      },
    ],
    fingerprint: 'v1',
  };
}

describe('isGenerated', () => {
  it('knows lockfiles and *.gen.* files, wherever they are', () => {
    expect(
      [
        'pnpm-lock.yaml',
        'package-lock.json',
        'yarn.lock',
        'bun.lockb',
        'bun.lock',
        'Cargo.lock',
        'apps/api/Gemfile.lock',
        'poetry.lock',
        'composer.lock',
        'go.sum',
        'flake.lock',
        'packages.lock.json',
        'gradle.lockfile',
        'npm-shrinkwrap.json',
        'apps/web/src/routeTree.gen.ts',
        'proto/user.gen.go',
      ].filter(path => !isGenerated(path)),
    ).toEqual([]);
  });

  it('leaves written files alone, ones named like a lock too', () => {
    expect(
      [
        'src/lock.ts',
        'src/locks.ts',
        'docs/unlock.md',
        'src/general.ts',
        'src/gen/index.ts',
        'package.json',
      ].filter(isGenerated),
    ).toEqual([]);
  });
});

describe('foldedOf', () => {
  it('folds a file changing more than 400 lines', () => {
    expect(foldedOf(text('src/big.ts', 300, 101))).toEqual({
      lines: 401,
      generated: false,
    });
    expect(foldedOf(text('src/small.ts', 300, 100))).toBeNull();
  });

  it('folds a generated file however small it is', () => {
    expect(foldedOf(text('pnpm-lock.yaml', 12, 3))).toEqual({
      lines: 15,
      generated: true,
    });
    expect(foldedOf(text('pnpm-lock.yaml', 1300, 312))).toEqual({
      lines: 1612,
      generated: true,
    });
  });

  it('folds nothing that has no lines: a binary file, or a mode change', () => {
    expect(
      foldedOf({
        ...text('bun.lockb', 0),
        binary: {oldSize: null, newSize: null},
        hunks: [],
      }),
    ).toBeNull();
    expect(foldedOf({...text('yarn.lock', 0), hunks: []})).toBeNull();
  });
});

describe('shownAs', () => {
  it('shows a file open, folded when it is big or generated, until the person does something', () => {
    expect(shownAs(text('src/a.ts', 2), undefined)).toEqual({
      open: true,
      folded: null,
    });
    expect(shownAs(text('yarn.lock', 2), undefined)).toEqual({
      open: true,
      folded: {lines: 2, generated: true},
    });
    expect(shownAs(text('src/a.ts', 2), undefined, false).open).toBe(false);
  });

  it('keeps what the person did while the file is the version they did it to', () => {
    expect(
      shownAs(text('yarn.lock', 2), {
        fingerprint: 'v1',
        collapsed: true,
        unfolded: true,
      }),
    ).toEqual({open: false, folded: null});
    expect(
      shownAs(text('src/a.ts', 2), {fingerprint: 'v1', collapsed: false}, false)
        .open,
    ).toBe(true);
  });

  it('forgets it once the file changes again', () => {
    expect(
      shownAs(text('yarn.lock', 2), {
        fingerprint: 'v0',
        collapsed: true,
        unfolded: true,
      }),
    ).toEqual({open: true, folded: {lines: 2, generated: true}});
  });
});

describe('remembered', () => {
  it('adds what the person does to what they did, while the file is the same version', () => {
    expect(
      remembered({fingerprint: 'v1', unfolded: true}, 'v1', {collapsed: true}),
    ).toEqual({fingerprint: 'v1', unfolded: true, collapsed: true});
    expect(
      remembered({fingerprint: 'v1', collapsed: true}, 'v1', {
        collapsed: false,
      }),
    ).toEqual({fingerprint: 'v1', collapsed: false});
  });

  it('starts afresh once the file changed, or the first time', () => {
    expect(
      remembered({fingerprint: 'v1', unfolded: true}, 'v2', {collapsed: true}),
    ).toEqual({fingerprint: 'v2', collapsed: true});
    expect(remembered(undefined, 'v1', {unfolded: true})).toEqual({
      fingerprint: 'v1',
      unfolded: true,
    });
  });
});
