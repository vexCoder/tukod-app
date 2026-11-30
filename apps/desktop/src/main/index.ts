import {mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {startAgent} from '@tukod/infra-agent';
import {app, BrowserWindow} from 'electron';
import {createIPCHandler} from 'electron-trpc/main';
import {appRouter} from '../api/routers/api.router';
import {consoleLogger} from './console-logger';
import {createAppContainer} from './container';
import {ElectronFolderPicker} from './folder-picker';
import {ElectronWindowControls} from './window-controls';

// Where tukod keeps its database. Tests point this at a temporary folder.
const dataDir = process.env['TUKOD_DATA_DIR'];
if (dataDir) app.setPath('userData', dataDir);

/** The app's one window, while it is open. */
let mainWindow: BrowserWindow | null = null;

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    // The UI draws its own title bar: the window bar, with its own buttons.
    frame: false,
    backgroundColor: '#050505',
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
    },
  });
  mainWindow = win;
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null;
  });

  const devServerUrl = process.env['TUKOD_DEV_SERVER_URL'];
  if (devServerUrl) {
    void win.loadURL(devServerUrl);
  } else {
    void win.loadFile(join(import.meta.dirname, '../renderer/index.html'));
  }
}

async function start(): Promise<void> {
  const userData = app.getPath('userData');
  mkdirSync(userData, {recursive: true});
  const container = await createAppContainer({
    databasePath: join(userData, 'tukod.db'),
    worktreeRoot: join(userData, 'worktrees'),
    folderPicker: new ElectronFolderPicker(),
    windowControls: new ElectronWindowControls(() => mainWindow),
    logger: consoleLogger,
    agentStarter: {
      agentId: 'claude-code',
      start: () => startAgent('claude-code'),
    },
  });

  // Every call gets the container's cradle as its context. Our own preload
  // exposes electron-trpc, so it doesn't add one of its own.
  createIPCHandler({
    router: appRouter,
    createContext: () => container.cradle,
    preload: false,
  });

  // Close the database, then exit. `app.exit()` skips the quit events, so
  // this runs once.
  app.on('will-quit', event => {
    event.preventDefault();
    void container.dispose().finally(() => app.exit());
  });

  createWindow();
}

void app.whenReady().then(start);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
