import {describe, expect, it} from 'vite-plus/test';
import {
  defaultBaseBranch,
  folderName,
  movedFolder,
  suggestKey,
  withFolder,
  withoutFolder,
} from './folders';

describe('folderName', () => {
  it("is a path's last part, with either slash and a trailing one", () => {
    expect(folderName('W:\\Projects\\ts\\linkhq')).toBe('linkhq');
    expect(folderName('/home/ivan/pixel-tool/')).toBe('pixel-tool');
  });
});

describe('defaultBaseBranch', () => {
  it('picks dev, then main, then the first', () => {
    expect(defaultBaseBranch(['main', 'dev'])).toBe('dev');
    expect(defaultBaseBranch(['feature', 'main'])).toBe('main');
    expect(defaultBaseBranch(['trunk', 'next'])).toBe('trunk');
    expect(defaultBaseBranch([])).toBe('');
  });
});

describe('suggestKey', () => {
  it("is a name's first three letters or digits, in capitals", () => {
    expect(suggestKey('tukod')).toBe('TUK');
    expect(suggestKey('link-hq')).toBe('LIN');
    expect(suggestKey('px')).toBe('PX');
  });

  it('starts with a letter, and is P for a name with none', () => {
    expect(suggestKey('3d-viewer')).toBe('DVI');
    expect(suggestKey('2024')).toBe('P');
    expect(suggestKey('')).toBe('P');
  });
});

describe('withFolder', () => {
  it('adds a folder at the end, unless it is there already', () => {
    expect(withFolder(['/a'], '/b')).toEqual(['/a', '/b']);
    const folders = ['/a', '/b'];
    expect(withFolder(folders, '/a')).toBe(folders);
  });
});

describe('withoutFolder', () => {
  it('takes the folder out, keeping the order of the rest', () => {
    expect(withoutFolder(['/a', '/b', '/c'], '/b')).toEqual(['/a', '/c']);
    expect(withoutFolder(['/a'], '/x')).toEqual(['/a']);
  });
});

describe('movedFolder', () => {
  it('moves one folder to another place, keeping the order of the rest', () => {
    expect(movedFolder(['/a', '/b', '/c'], 0, 2)).toEqual(['/b', '/c', '/a']);
    expect(movedFolder(['/a', '/b', '/c'], 2, 0)).toEqual(['/c', '/a', '/b']);
  });

  it('leaves the folders as they are for a move to the same place or from nowhere', () => {
    const folders = ['/a', '/b'];
    expect(movedFolder(folders, 1, 1)).toBe(folders);
    expect(movedFolder(folders, 5, 0)).toBe(folders);
  });
});
