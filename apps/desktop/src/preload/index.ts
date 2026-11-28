// Lets the UI reach the app's API (electron-trpc), and nothing else. The
// renderer is sandboxed, so this file is bundled with electron-trpc inside.
import {exposeElectronTRPC} from 'electron-trpc/preload';

exposeElectronTRPC();
