import {describe, expect, it} from 'vite-plus/test';
import type {PatchFile, PatchLine} from './patch';
import {
  filesOf,
  itemColor,
  liveLine,
  listed,
  type OwnedFile,
  ownerOfLines,
  shortCommit,
  startOf,
  countsOfItem,
  totalOfItem,
  unchangedLine,
  wholeLine,
  withOwners,
} from './views';

const line = (
  kind: PatchLine['kind'],
  oldNumber: number | null,
  newNumber: number | null,
): PatchLine => ({
  kind,
  text: `${kind} ${oldNumber ?? newNumber}`,
  oldNumber,
  newNumber,
  noNewline: false,
});

/** A changed file: line 1 as it was, line 2 rewritten as 2 and 3, and line 4 added. */
function file(path: string): PatchFile {
  return {
    path,
    oldPath: null,
    status: 'modified',
    binary: null,
    mode: null,
    added: 3,
    removed: 1,
    hunks: [
      {
        header: '@@ -1,2 +1,4 @@',
        oldStart: 1,
        oldCount: 2,
        newStart: 1,
        newCount: 4,
        lines: [
          line('context', 1, 1),
          line('remove', 2, null),
          line('add', null, 2),
          line('add', null, 3),
          line('add', null, 4),
        ],
      },
    ],
    blobs: {before: null, after: null},
    fingerprint: path,
  };
}

/** The file with W1's line 2, W1's and W3's line 3, W3's removed line, and line 4 nobody's. */
const OWNED: OwnedFile[] = withOwners(
  [file('src/auth.ts'), file('pnpm-lock.yaml')],
  [
    {
      path: 'src/auth.ts',
      owners: [1, 3],
      added: [
        {from: 2, to: 2, owners: [1]},
        {from: 3, to: 3, owners: [1, 3]},
      ],
      deleted: [{from: 2, to: 2, owners: [3]}],
    },
  ],
);

describe('itemColor', () => {
  it('gives each work item its own colour, always the same, going round after seven', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8].map(itemColor)).toEqual([
      'blue',
      'pink',
      'amber',
      'purple',
      'teal',
      'orange',
      'indigo',
      'blue',
    ]);
  });

  it('never tints red or green, which say removed and added', () => {
    const colors = Array.from({length: 40}, (_, at) => itemColor(at + 1));

    expect(colors).not.toContain('red');
    expect(colors).not.toContain('green');
  });
});

describe('withOwners', () => {
  it('puts the work items that changed each file and each added or removed line on it', () => {
    const [auth] = OWNED;

    expect(auth!.owners).toEqual([1, 3]);
    expect(
      auth!.hunks[0]!.lines.map(l => [
        l.kind,
        l.oldNumber,
        l.newNumber,
        l.owners,
      ]),
    ).toEqual([
      ['context', 1, 1, undefined],
      ['remove', 2, null, [3]],
      ['add', null, 2, [1]],
      ['add', null, 3, [1, 3]],
      ['add', null, 4, undefined],
    ]);
  });

  it('leaves a file no work item changed as it is, with no owners', () => {
    expect(OWNED[1]).toEqual({...file('pnpm-lock.yaml'), owners: []});
  });
});

describe('filesOf', () => {
  it('keeps the files the work item changed', () => {
    expect(filesOf(OWNED, 3).map(f => f.path)).toEqual(['src/auth.ts']);
    expect(filesOf(OWNED, 2)).toEqual([]);
  });
});

describe('countsOfItem', () => {
  it('counts only its own lines in each file it changed, a shared line for both', () => {
    expect(countsOfItem(OWNED, 1)).toEqual([
      {path: 'src/auth.ts', added: 2, removed: 0},
    ]);
    expect(countsOfItem(OWNED, 3)).toEqual([
      {path: 'src/auth.ts', added: 1, removed: 1},
    ]);
    expect(countsOfItem(OWNED, 2)).toEqual([]);
  });
});

describe('totalOfItem', () => {
  it('counts the files it changed, and only its own lines in them', () => {
    expect(totalOfItem(OWNED, 1)).toEqual({files: 1, added: 2, removed: 0});
    expect(totalOfItem(OWNED, 3)).toEqual({files: 1, added: 1, removed: 1});
    expect(totalOfItem(OWNED, 2)).toEqual({files: 0, added: 0, removed: 0});
  });
});

describe('ownerOfLines', () => {
  const auth = OWNED[0]!;
  type At = [side: 'old' | 'new', line: number];
  const owner = (picked: number | null, from: At, to: At = from) =>
    ownerOfLines(
      auth,
      {
        from: {side: from[0], line: from[1]},
        to: {side: to[0], line: to[1]},
        numbers: {from: from[1], to: to[1]},
      },
      picked,
    );

  it('is the work item picked when it changed the line, else the last that did', () => {
    expect(owner(1, ['new', 3])).toBe(1);
    expect(owner(null, ['new', 3])).toBe(3);
    expect(owner(2, ['new', 3])).toBe(3);
  });

  it('tells a removed line from the one now at its number', () => {
    expect(owner(null, ['old', 2])).toBe(3);
    expect(owner(null, ['new', 2])).toBe(1);
  });

  it('is the one picked when it changed any of several lines, else the last of the last changed one', () => {
    // Removed by W3, then W1's line, W1 and W3's, and nobody's.
    expect(owner(1, ['old', 2], ['new', 4])).toBe(1);
    expect(owner(null, ['old', 2], ['new', 4])).toBe(3);
    expect(owner(null, ['old', 2], ['new', 2])).toBe(1);
  });

  it('is nobody for lines none of them changed, or that aren’t there', () => {
    expect(owner(1, ['new', 1])).toBeNull();
    expect(owner(null, ['new', 4])).toBeNull();
    expect(owner(null, ['old', 9])).toBeNull();
  });
});

describe('listed', () => {
  it('lists names as a sentence does', () => {
    expect(listed([])).toBe('');
    expect(listed(['Build'])).toBe('Build');
    expect(listed(['Build', 'Reviewer'])).toBe('Build and Reviewer');
    expect(listed(['Build', 'Reviewer', 'Docs'])).toBe(
      'Build, Reviewer and Docs',
    );
  });
});

describe('liveLine', () => {
  it('says who is working on the work item, and that these are its changes so far', () => {
    expect(liveLine(['Build'], 3)).toBe(
      'Build is working on W3. These are its changes so far.',
    );
    expect(liveLine(['Build', 'Reviewer'], 3)).toBe(
      'Build and Reviewer are working on W3. These are its changes so far.',
    );
  });
});

const SHA = '3f9c2a1e8b7d6c5f4a3b2c1d0e9f8a7b6c5d4e3f';

describe('shortCommit', () => {
  it('takes a commit’s first seven characters', () => {
    expect(shortCommit(SHA)).toBe('3f9c2a1');
  });
});

describe('startOf', () => {
  it('says the branch and the short commit, as `dev @ 3f9c2a1`', () => {
    expect(startOf({branch: 'dev', commit: SHA})).toBe('dev @ 3f9c2a1');
  });

  it('says only the short commit without a branch', () => {
    expect(startOf({branch: null, commit: SHA})).toBe('3f9c2a1');
  });
});

describe('wholeLine', () => {
  it('says the whole task is against the branch and commit it started at', () => {
    expect(wholeLine('TUK-12', {branch: 'dev', commit: SHA})).toBe(
      "TUK-12's folder, against dev @ 3f9c2a1, where it started",
    );
  });

  it('says only the commit when the task has no branch it was made from', () => {
    expect(wholeLine('TUK-12', {branch: null, commit: SHA})).toBe(
      "TUK-12's folder, against 3f9c2a1, where it started",
    );
  });

  it('says only where it started when there is nothing to diff', () => {
    expect(wholeLine('TUK-12', null)).toBe(
      "TUK-12's folder, against where it started",
    );
  });
});

describe('unchangedLine', () => {
  it('says the folder is still at the branch and commit it started at', () => {
    expect(unchangedLine('TUK-12', {branch: 'dev', commit: SHA})).toBe(
      "TUK-12's folder is still at dev @ 3f9c2a1, where it started. Changes show here as its work items are done.",
    );
  });

  it('says only the commit without a branch, and when changes will show without either', () => {
    expect(unchangedLine('TUK-12', {branch: null, commit: SHA})).toBe(
      "TUK-12's folder is still at 3f9c2a1, where it started. Changes show here as its work items are done.",
    );
    expect(unchangedLine('TUK-12', null)).toBe(
      "Changes show here once TUK-12's work items are being done.",
    );
  });
});
