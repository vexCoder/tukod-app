import {dialog} from 'electron';
import type {FolderPicker} from '../api/trpc/trpc.context';

/** Picks a folder or a file with the system's own dialog. */
export class ElectronFolderPicker implements FolderPicker {
  async pickFolder(): Promise<string | null> {
    const {canceled, filePaths} = await dialog.showOpenDialog({
      properties: ['openDirectory', 'createDirectory'],
    });
    return canceled ? null : (filePaths[0] ?? null);
  }

  async pickFile(folder?: string): Promise<string | null> {
    const {canceled, filePaths} = await dialog.showOpenDialog({
      ...(folder !== undefined && {defaultPath: folder}),
      // Files git ignores are often hidden ones.
      properties: ['openFile', 'showHiddenFiles'],
    });
    return canceled ? null : (filePaths[0] ?? null);
  }
}
