import {mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {listAgents, startAgent} from '@tukod/infra-agent';
import type {Theme} from '@tukod/infra-db';
import {app, BrowserWindow, shell} from 'electron';
import {createIPCHandler} from 'electron-trpc/main';
import {appRouter} from '../api/routers/api.router';
import {consoleLogger} from './console-logger';
import {createAppContainer} from './container';
import {ElectronFolderPicker} from './folder-picker';
import {sendLinksToBrowser} from './web-links';
import {ElectronWindowControls} from './window-controls';

// Where tukod keeps its database. Tests point this at a temporary folder.
const dataDir = process.env['TUKOD_DATA_DIR'];
if (dataDir) app.setPath('userData', dataDir);

/** The app's one window, while it is open. */
let mainWindow: BrowserWindow | null = null;

/** Each theme's app background, shown before the UI draws. */
const windowColor: Record<Theme, string> = {
  dark: '#050505',
  wove: '#f3f0e9',
};

function createWindow(theme: Theme): void {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    // The UI draws its own title bar: the window bar, with its own buttons.
    frame: false,
    icon: join(import.meta.dirname, 'icon.ico'),
    backgroundColor: windowColor[theme],
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
    },
  });
  mainWindow = win;
  sendLinksToBrowser(win.webContents, url => void shell.openExternal(url));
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
    appVersion: app.getVersion(),
    worktreeRoot: join(userData, 'worktrees'),
    homeDir: userData,
    sentFileRoot: join(userData, 'sent-files'),
    scratchRoot: join(userData, 'scratch'),
    folderPicker: new ElectronFolderPicker(),
    fileShower: {showInFolder: path => shell.showItemInFolder(path)},
    windowControls: new ElectronWindowControls(() => mainWindow),
    logger: consoleLogger,
    agentStarter: {agentId: 'claude-code', start: id => startAgent(id)},
    agentCatalog: {list: listAgents},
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

  const {appSettingsService} = container.cradle;
  appSettingsService.onChange(({theme}) =>
    mainWindow?.setBackgroundColor(windowColor[theme]),
  );
  createWindow((await appSettingsService.getSettings()).theme);
  // The coding agents take seconds to start and say what they offer: asked
  // now, they are mostly ready by the time a screen needs them.
  container.cradle.codingAgentService.listAgents().catch(() => {});
}

// One tukod at a time over the same data: opening it again shows the window
// there is.
if (app.requestSingleInstanceLock()) {
  app.on('second-instance', () => {
    if (mainWindow?.isMinimized()) mainWindow.restore();
    mainWindow?.focus();
  });
  void app.whenReady().then(start);
} else {
  console.log('tukod is already open.');
  app.quit();
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
