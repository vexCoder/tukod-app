import {describe, expect, it} from 'vite-plus/test';
import {splitPath} from './paths';

describe('splitPath', () => {
  it('keeps the last part, with the slash before it, apart', () => {
    expect(
      splitPath('C:\\Users\\you\\AppData\\Roaming\\tukod\\worktrees'),
    ).toEqual(['C:\\Users\\you\\AppData\\Roaming\\tukod', '\\worktrees']);
    expect(splitPath('D:\\worktrees')).toEqual(['D:', '\\worktrees']);
    expect(splitPath('/home/you/worktrees')).toEqual([
      '/home/you',
      '/worktrees',
    ]);
  });

  it('keeps a trailing slash with the last part', () => {
    expect(splitPath('D:\\work\\trees\\')).toEqual(['D:\\work', '\\trees\\']);
  });

  it('keeps a path of one part whole', () => {
    expect(splitPath('D:\\')).toEqual(['', 'D:\\']);
    expect(splitPath('worktrees')).toEqual(['', 'worktrees']);
    expect(splitPath('/worktrees')).toEqual(['', '/worktrees']);
  });
});
