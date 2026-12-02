import {describe, expect, it} from 'vite-plus/test';
import type {PatchFile} from './patch';
import {
  liveLine,
  listed,
  looseFiles,
  ownersOf,
  planOrder,
  shortCommit,
  startOf,
  unchangedLine,
  wholeLine,
  workingNames,
} from './views';

/** A file changed, by where it is now and, if renamed, where it was. */
function file(path: string, oldPath: string | null = null): PatchFile {
  return {
    path,
    oldPath,
    status: oldPath === null ? 'modified' : 'renamed',
    binary: null,
    mode: null,
    added: 1,
    removed: 0,
    hunks: [],
    fingerprint: path,
  };
}

describe('planOrder', () => {
  const milestones = [
    {id: 'm-auth', number: 1},
    {id: 'm-ui', number: 2},
  ];

  it('orders work items by their milestone, then their number, the ones in none last', () => {
    const items = [
      {number: 1, milestoneId: 'm-ui'},
      {number: 2, milestoneId: null},
      {number: 3, milestoneId: 'm-auth'},
      {number: 4, milestoneId: 'm-ui'},
      {number: 5, milestoneId: 'm-auth'},
    ];

    expect(planOrder(items, milestones).map(i => i.number)).toEqual([
      3, 5, 1, 4, 2,
    ]);
    expect(items.map(i => i.number)).toEqual([1, 2, 3, 4, 5]);
  });

  it('orders them by number alone when there are no milestones', () => {
    expect(
      planOrder(
        [
          {number: 3, milestoneId: null},
          {number: 1, milestoneId: null},
          {number: 2, milestoneId: null},
        ],
        [],
      ).map(i => i.number),
    ).toEqual([1, 2, 3]);
  });
});

describe('ownersOf', () => {
  const items = new Map([
    [1, [file('src/auth.ts'), file('src/index.ts')]],
    [3, [file('src/index.ts')]],
    [2, [file('src/lib/menu.ts', 'src/menu.ts')]],
  ]);

  it('names the work items whose own changes touch the file, in the order given', () => {
    expect(ownersOf(file('src/index.ts'), items)).toEqual([1, 3]);
    expect(ownersOf(file('src/auth.ts'), items)).toEqual([1]);
    expect(ownersOf(file('README.md'), items)).toEqual([]);
  });

  it('knows a file by where it was before a rename, either side', () => {
    expect(ownersOf(file('src/lib/menu.ts', 'src/menu.ts'), items)).toEqual([
      2,
    ]);
    expect(ownersOf(file('src/menu.ts'), items)).toEqual([2]);
    expect(ownersOf(file('src/lib/menu.ts'), items)).toEqual([2]);
  });

  it('knows a file renamed in the whole task by where a work item changed it before', () => {
    const edited = new Map([[4, [file('src/old-name.ts')]]]);

    expect(
      ownersOf(file('src/new-name.ts', 'src/old-name.ts'), edited),
    ).toEqual([4]);
  });
});

describe('looseFiles', () => {
  it('keeps the whole task’s files that no work item’s own changes touch', () => {
    const whole = [
      file('src/auth.ts'),
      file('pnpm-lock.yaml'),
      file('src/index.ts'),
      file('README.md'),
    ];
    const items = new Map([
      [1, [file('src/auth.ts')]],
      [2, [file('src/index.ts')]],
    ]);

    expect(looseFiles(whole, items).map(f => f.path)).toEqual([
      'pnpm-lock.yaml',
      'README.md',
    ]);
    expect(looseFiles(whole, new Map()).map(f => f.path)).toEqual(
      whole.map(f => f.path),
    );
  });
});

describe('workingNames', () => {
  const agents = [
    {id: 'a-build', name: 'Build'},
    {id: 'a-review', name: 'Reviewer'},
  ];

  it('names the agents of the work item’s working sessions, once each, oldest first', () => {
    expect(
      workingNames(
        {
          sessions: [
            {status: 'idle', agentId: 'a-build'},
            {status: 'working', agentId: 'a-review'},
            {status: 'working', agentId: 'a-build'},
            {status: 'working', agentId: 'a-review'},
          ],
        },
        agents,
      ),
    ).toEqual(['Reviewer', 'Build']);
  });

  it('names none while none works, and an agent it can’t find as such', () => {
    expect(
      workingNames(
        {sessions: [{status: 'waiting', agentId: 'a-build'}]},
        agents,
      ),
    ).toEqual([]);
    expect(
      workingNames({sessions: [{status: 'working', agentId: 'gone'}]}, agents),
    ).toEqual(['An agent']);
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
      'Build and Reviewer are working on W3. These are their changes so far.',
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
      "TUK-12's combined folder, against dev @ 3f9c2a1, where it started",
    );
  });

  it('says only the commit when the task has no branch it was made from', () => {
    expect(wholeLine('TUK-12', {branch: null, commit: SHA})).toBe(
      "TUK-12's combined folder, against 3f9c2a1, where it started",
    );
  });

  it('says only where it started when there is nothing to diff', () => {
    expect(wholeLine('TUK-12', null)).toBe(
      "TUK-12's combined folder, against where it started",
    );
  });
});

describe('unchangedLine', () => {
  it('says the combined folder is still at the branch and commit it started at', () => {
    expect(unchangedLine('TUK-12', {branch: 'dev', commit: SHA})).toBe(
      "TUK-12's combined folder is still at dev @ 3f9c2a1, where it started. Changes show here as its work items run.",
    );
  });

  it('says only the commit without a branch, and only where it started without either', () => {
    expect(unchangedLine('TUK-12', {branch: null, commit: SHA})).toBe(
      "TUK-12's combined folder is still at 3f9c2a1, where it started. Changes show here as its work items run.",
    );
    expect(unchangedLine('TUK-12', null)).toBe(
      "TUK-12's combined folder is still where it started. Changes show here as its work items run.",
    );
  });
});
