import {describe, expect, it} from 'vite-plus/test';
import {lossOf, workingWords} from './loss';

const hash = (start: string) => start.padEnd(40, '0');
/** What it says, a commit in brackets. */
const said = (uncommitted: string[], commitsOnNoBranch: string[]) =>
  lossOf({uncommitted, commitsOnNoBranch})
    ?.map(part => (typeof part === 'string' ? part : `[${part.commit}]`))
    .join('');

describe('lossOf', () => {
  it('says how many files aren’t committed and which commits no branch has', () => {
    expect(said(['a.ts', 'b.ts'], [hash('a41c7e2')])).toBe(
      '2 files aren’t committed, and commit [a41c7e2] is on no branch. They’d be lost.',
    );
    expect(said(['a.ts'], [])).toBe('1 file isn’t committed. It’d be lost.');
    expect(said([], [hash('a41c7e2'), hash('b52d8f3'), hash('c63e904')])).toBe(
      'Commits [a41c7e2], [b52d8f3] and [c63e904] are on no branch. They’d be lost.',
    );
  });

  it('only counts commits when there are many', () => {
    expect(said([], ['1', '2', '3', '4'].map(hash))).toBe(
      '4 commits are on no branch. They’d be lost.',
    );
  });

  it('is nothing when nothing would be lost', () => {
    expect(lossOf({uncommitted: [], commitsOnNoBranch: []})).toBeNull();
  });
});

describe('workingWords', () => {
  it('names who still works', () => {
    expect(workingWords([])).toBeNull();
    expect(workingWords(['Build'])).toBe(
      'Build is still working. It stops first.',
    );
    expect(workingWords(['Build', 'Reviewer'])).toBe(
      'Build and Reviewer are still working. They stop first.',
    );
  });
});
