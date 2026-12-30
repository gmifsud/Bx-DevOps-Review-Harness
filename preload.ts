import { contextBridge, ipcRenderer } from 'electron';
import { BxApi, CHANNELS } from './src/shell/ipc/bxApi';

const api = Object.fromEntries(
  Object.entries(CHANNELS).map(([call, channel]) => [call, (...args: unknown[]) => ipcRenderer.invoke(channel, ...args)])
) as unknown as BxApi;

contextBridge.exposeInMainWorld('electronAPI', api);
