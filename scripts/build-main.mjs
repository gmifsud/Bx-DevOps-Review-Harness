import { build } from 'esbuild';

const shared = { bundle: true, platform: 'node', packages: 'external', logLevel: 'warning' };

/** The main process is an ES module; Electron's sandboxed preload must be CommonJS. */
export async function buildMain() {
  await Promise.all([
    build({ ...shared, entryPoints: ['main.ts'], format: 'esm', sourcemap: true, outfile: 'dist/main.mjs' }),
    build({ ...shared, entryPoints: ['preload.ts'], format: 'cjs', outfile: 'dist/preload.cjs' }),
  ]);
}

if (process.argv[1] === import.meta.filename) await buildMain();
