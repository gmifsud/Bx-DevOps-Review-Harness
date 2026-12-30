// Starts Bx for development: live-reloading screen, then the Electron window that shows it.
import { spawn } from 'node:child_process';
import electron from 'electron';
import { createServer } from 'vite';
import { buildMain } from './build-main.mjs';

const server = await createServer();
await server.listen();
await buildMain();

const { address, port } = server.httpServer.address();
const child = spawn(electron, ['.', ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: { ...process.env, BX_DEV_SERVER_URL: `http://${address}:${port}` },
});
child.on('exit', async (code) => {
  await server.close();
  process.exit(code ?? 0);
});
