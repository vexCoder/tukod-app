import {describe, expect, it} from 'vite-plus/test';
import {withFolder, withoutFolder} from './FoldersPanel';

describe('withFolder', () => {
  it('adds a folder at the end', () => {
    expect(withFolder(['/a'], '/b')).toEqual(['/a', '/b']);
    expect(withFolder([], '/a')).toEqual(['/a']);
  });

  it('leaves the folders as they are when it is there already', () => {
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
