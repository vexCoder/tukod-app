import type {BrowserWindow} from 'electron';
import type {WindowControls} from '../api/trpc/trpc.context';

/** The buttons of the app's window, which has no frame of its own. */
export class ElectronWindowControls implements WindowControls {
  /** The window, once it is made; `null` before, or once it is closed. */
  constructor(private readonly window: () => BrowserWindow | null) {}

  minimize(): void {
    this.window()?.minimize();
  }

  toggleMaximize(): void {
    const win = this.window();
    if (!win) return;
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
  }

  close(): void {
    this.window()?.close();
  }
}
