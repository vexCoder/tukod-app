import { join } from 'node:path';
import type { AppInfo } from '@tukod/web/bridge';
import { app, BrowserWindow, ipcMain } from 'electron';

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
    },
  });

  const devServerUrl = process.env['TUKOD_DEV_SERVER_URL'];
  if (devServerUrl) {
    void win.loadURL(devServerUrl);
  } else {
    void win.loadFile(join(import.meta.dirname, '../renderer/index.html'));
  }
}

ipcMain.handle('app:info', (): AppInfo => ({ name: 'tukod', version: app.getVersion() }));

void app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
