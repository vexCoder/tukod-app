import {describe, expect, it} from 'vite-plus/test';
import {defaultBaseBranch, folderName} from './projects.screen';

describe('folderName', () => {
  it('gives the last folder of a Windows or a POSIX path', () => {
    expect(folderName('W:\\Projects\\ts\\linkhq')).toBe('linkhq');
    expect(folderName('/home/ivan/pixel-tool')).toBe('pixel-tool');
  });

  it('ignores a trailing slash', () => {
    expect(folderName('W:\\Projects\\kit\\')).toBe('kit');
    expect(folderName('/home/ivan/kit/')).toBe('kit');
  });
});

describe('defaultBaseBranch', () => {
  it('picks dev first, then main, then the first branch', () => {
    expect(defaultBaseBranch(['feat/x', 'main', 'dev'])).toBe('dev');
    expect(defaultBaseBranch(['feat/x', 'main'])).toBe('main');
    expect(defaultBaseBranch(['release', 'feat/x'])).toBe('release');
  });

  it('gives an empty string when there are no branches', () => {
    expect(defaultBaseBranch([])).toBe('');
  });
});
