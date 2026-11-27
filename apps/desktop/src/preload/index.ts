import type { TukodBridge } from '@tukod/web/bridge';
import { contextBridge, ipcRenderer } from 'electron';

const bridge: TukodBridge = {
  info: () => ipcRenderer.invoke('app:info'),
};

contextBridge.exposeInMainWorld('tukod', bridge);
