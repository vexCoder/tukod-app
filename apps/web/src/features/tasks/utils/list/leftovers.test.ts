import {describe, expect, it} from 'vite-plus/test';
import {leftoverGroups} from './leftovers';

const NONE = {uncommitted: [], commitsOnNoBranch: 0, unsent: []};

describe('leftoverGroups', () => {
  it('says nothing would be lost when nothing would', () => {
    expect(leftoverGroups(NONE)).toEqual([]);
  });

  it('lists the combined folder’s changes your folder doesn’t have, the commits no branch has, then each work item’s unsent changes by number', () => {
    expect(
      leftoverGroups({
        uncommitted: ['src/auth.ts', 'README.md'],
        commitsOnNoBranch: 2,
        unsent: [
          {number: 4, files: ['src/tokens.ts']},
          {number: 2, files: ['src/routes.ts', 'src/users.ts']},
        ],
      }),
    ).toEqual([
      {
        key: 'uncommitted',
        title: 'Changes in the combined folder that your folder doesn’t have',
        files: ['src/auth.ts', 'README.md'],
      },
      {key: 'commits', title: '2 commits no branch has', files: []},
      {
        key: 'W2',
        title: 'W2’s changes, never sent to the combined folder',
        files: ['src/routes.ts', 'src/users.ts'],
      },
      {
        key: 'W4',
        title: 'W4’s changes, never sent to the combined folder',
        files: ['src/tokens.ts'],
      },
    ]);
  });

  it('says one commit as one', () => {
    expect(leftoverGroups({...NONE, commitsOnNoBranch: 1})).toEqual([
      {key: 'commits', title: '1 commit no branch has', files: []},
    ]);
  });
});
