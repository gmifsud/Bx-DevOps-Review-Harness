import path from 'path';

export interface WindowTargetInput {
  isPackaged: boolean;
  devServerUrl?: string;
  /** Folder of the running main bundle. The built page sits beside it. */
  bundleDir: string;
}

export function windowTarget({ isPackaged, devServerUrl, bundleDir }: WindowTargetInput): { url: string } | { file: string } {
  if (devServerUrl && !isPackaged) return { url: devServerUrl };
  return { file: path.join(bundleDir, 'index.html') };
}
