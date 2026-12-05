import {describe, expect, it} from 'vite-plus/test';
import {pageOf} from './pages';

describe('pageOf', () => {
  it('opens each page its link names', () => {
    expect(['agents', 'folders', 'appearance', 'about'].map(pageOf)).toEqual([
      'agents',
      'folders',
      'appearance',
      'about',
    ]);
  });

  it('opens on Agents without a page, or with one Settings does not have', () => {
    expect([undefined, '', 'turns', 'toString', 3].map(pageOf)).toEqual([
      'agents',
      'agents',
      'agents',
      'agents',
      'agents',
    ]);
  });
});
