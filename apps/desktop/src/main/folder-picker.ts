import {dialog} from 'electron';
import type {FolderPicker} from '../api/trpc/trpc.context';

/** Picks a folder with the system's own dialog. */
export class ElectronFolderPicker implements FolderPicker {
  async pickFolder(): Promise<string | null> {
    const {canceled, filePaths} = await dialog.showOpenDialog({
      properties: ['openDirectory', 'createDirectory'],
    });
    return canceled ? null : (filePaths[0] ?? null);
  }
}
