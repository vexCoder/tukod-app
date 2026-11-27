import type { TukodBridge } from '@tukod/engine';
import { contextBridge, ipcRenderer } from 'electron';

const bridge: TukodBridge = {
  info: () => ipcRenderer.invoke('engine:info'),
};

contextBridge.exposeInMainWorld('tukod', bridge);
