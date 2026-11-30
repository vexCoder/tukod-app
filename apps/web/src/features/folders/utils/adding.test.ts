import {describe, expect, it} from 'vite-plus/test';
import {folderRefusal} from './adding';

const project = {
  path: 'W:\\Projects\\ts\\tukod',
  folders: ['W:\\Projects\\devplans\\tukod', 'C:\\Users\\Ivan\\notes'],
};

describe('folderRefusal', () => {
  it('refuses the repo’s own folder, however it is written', () => {
    for (const folder of [
      'W:\\Projects\\ts\\tukod',
      ' w:/projects/ts/tukod/ ',
      'W:\\Projects\\ts\\tukod\\',
    ]) {
      expect(folderRefusal(project, folder)).toBe(
        'That is the project’s own folder; Claude Code starts there.',
      );
    }
  });

  it('refuses one of its folders already', () => {
    expect(folderRefusal(project, 'c:\\users\\ivan\\notes\\')).toBe(
      'It is one of the project’s folders already.',
    );
  });

  it('lets any other folder be added', () => {
    expect(folderRefusal(project, 'W:\\Projects\\shared\\auth-notes')).toBe(
      null,
    );
    expect(folderRefusal(project, 'W:\\Projects\\ts\\tukod\\docs')).toBe(null);
  });
});
