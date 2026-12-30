import type { BxApi } from '../ipc/bxApi';

declare global {
  interface Window {
    electronAPI?: BxApi;
  }
}

export function bx(): BxApi {
  if (!window.electronAPI) throw new Error('Open Bx as a desktop app. This page does not work in a browser.');
  return window.electronAPI;
}

/** Electron puts its own prefix in front of every error from the main process. */
export function errorText(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.replace(/^Error invoking remote method '[^']*': (Error: )?/, '');
}
