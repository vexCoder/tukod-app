import {describe, expect, it} from 'vite-plus/test';
import {folderRefusal} from './adding';

const project = {
  path: 'W:\\work\\tukod',
  folders: ['W:\\work\\plans\\tukod', 'C:\\Users\\you\\notes'],
};

describe('folderRefusal', () => {
  it('refuses the repo’s own folder, however it is written', () => {
    for (const folder of [
      'W:\\work\\tukod',
      ' w:/work/tukod/ ',
      'W:\\work\\tukod\\',
    ]) {
      expect(folderRefusal(project, folder)).toBe(
        'That is the project’s own folder; Claude Code starts there.',
      );
    }
  });

  it('refuses one of its folders already', () => {
    expect(folderRefusal(project, 'c:\\users\\you\\notes\\')).toBe(
      'It is one of the project’s folders already.',
    );
  });

  it('lets any other folder be added', () => {
    expect(folderRefusal(project, 'W:\\work\\shared\\auth-notes')).toBe(
      null,
    );
    expect(folderRefusal(project, 'W:\\work\\tukod\\docs')).toBe(null);
  });
});
