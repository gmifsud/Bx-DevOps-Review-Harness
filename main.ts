import { app, BrowserWindow, ipcMain, safeStorage } from 'electron';
import * as path from 'path';
import { fileURLToPath } from 'url';

import { AzureDevOpsAdapter } from './src/shell/adapters/azure-devops/AzureDevOpsAdapter';
import { AzureDevOpsProjects } from './src/shell/adapters/azure-devops/AzureDevOpsProjects';
import { TokenSignIn } from './src/shell/adapters/azure-devops/signIn';
import { createAIService } from './src/shell/composition/AIServiceFactory';
import { BxRuntime } from './src/shell/composition/BxRuntime';
import { windowTarget } from './src/shell/composition/windowTarget';
import { BxApi, CHANNELS, PULL_REQUEST_WRITES_ENABLED } from './src/shell/ipc/bxApi';
import { Encryptor, SecretStore } from './src/shell/settings/SecretStore';
import { SettingsStore } from './src/shell/settings/SettingsStore';

import { ConfigError } from './src/core/domain/errors';
import { FixPatcher } from './src/core/services/FixPatcher';
import { redactSecrets } from './src/core/services/redactSecrets';
import { ApplyFixBatchUseCase } from './src/core/use-cases/ApplyFixBatchUseCase';
import { ApplyFixUseCase } from './src/core/use-cases/ApplyFixUseCase';
import { CompletePullRequestUseCase } from './src/core/use-cases/CompletePullRequestUseCase';

const bundleDir = path.dirname(fileURLToPath(import.meta.url));

const systemEncryption: Encryptor = {
  isAvailable: () =>
    safeStorage.isEncryptionAvailable() &&
    // On Linux without a keyring, Electron falls back to a fixed password, which protects nothing.
    (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text'),
  encrypt: (plain) => safeStorage.encryptString(plain),
  decrypt: (data) => safeStorage.decryptString(data),
};

function createWindow() {
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: {
      preload: path.join(bundleDir, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // The page can reach the main process, so no other page may take its place.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());

  const target = windowTarget({ isPackaged: app.isPackaged, devServerUrl: process.env.BX_DEV_SERVER_URL, bundleDir });
  if ('url' in target) win.loadURL(target.url);
  else win.loadFile(target.file);
}

function registerHandlers(runtime: BxRuntime) {
  const safeMessage = (e: unknown) => redactSecrets(e instanceof Error ? e.message : String(e), runtime.secretsToHide());

  /** Every failure passes through here, so no secret can reach the screen or the console in an error. */
  function handle<K extends keyof BxApi>(
    call: K,
    action: (...args: Parameters<BxApi[K]>) => Awaited<ReturnType<BxApi[K]>> | ReturnType<BxApi[K]>
  ) {
    ipcMain.handle(CHANNELS[call], async (_event, ...args) => {
      try {
        return await action(...(args as Parameters<BxApi[K]>));
      } catch (e) {
        const safe = new Error(safeMessage(e));
        safe.stack = undefined;
        throw safe;
      }
    });
  }

  const requireWrites = () => {
    if (!PULL_REQUEST_WRITES_ENABLED) {
      throw new ConfigError('Changing pull requests from Bx is turned off until its merge and fix defects are repaired.');
    }
  };

  /* ----- Settings ----- */
  handle('getSettings', () => runtime.view());
  handle('saveConnection', (input) => (runtime.saveConnection(input), runtime.view()));
  handle('saveProvider', (input) => (runtime.saveProvider(input), runtime.view()));
  handle('removeSecret', (key) => (runtime.removeSecret(key), runtime.view()));
  handle('chooseProject', (project) => (runtime.chooseProject(project), runtime.view()));
  handle('chooseModel', (choice) => (runtime.chooseModel(choice), runtime.view()));
  handle('allowReviews', () => (runtime.allowReviews(), runtime.view()));
  handle('listProjects', () => runtime.listProjects());
  handle('listModels', (provider) => runtime.listModels(provider));
  handle('testModel', (choice) => runtime.testModel(choice));

  /* ----- Pull requests: reading ----- */
  handle('getPullRequests', () => runtime.pullRequests().getActivePullRequests());
  handle('getDiffs', (repoId, prId) => runtime.pullRequests().getPullRequestDiffs(repoId, prId));
  handle('getPrPolicies', (repoId, prId) => runtime.pullRequests().getPullRequestPolicyStatus(repoId, prId));
  handle('generateAIReview', (repoId, branchName, diffs) => runtime.review(repoId, branchName, diffs));
  handle('dryRunFix', async (repoId, sourceBranch, filePath, searchBlock, replaceBlock) => {
    try {
      const file = await runtime.pullRequests().getFileContent(repoId, filePath, sourceBranch);
      return new FixPatcher().dryRun({ filePath, searchBlock, replaceBlock, commitMessage: '' }, file.content);
    } catch (e) {
      return { tier: 'T3_Reject', reason: safeMessage(e) };
    }
  });

  /* ----- Pull requests: writing ----- */
  handle('applyFix', (repoId, sourceBranch, filePath, searchBlock, replaceBlock, commitMessage, id) => {
    requireWrites();
    const fix = { id, filePath, searchBlock, replaceBlock, commitMessage };
    return new ApplyFixUseCase(runtime.pullRequests()).execute(repoId, sourceBranch, fix);
  });
  handle('applyFixBatch', (repoId, sourceBranch, fixes) => {
    requireWrites();
    return new ApplyFixBatchUseCase(runtime.pullRequests()).execute(repoId, sourceBranch, fixes);
  });
  handle('votePr', (repoId, prId, vote) => {
    requireWrites();
    return runtime.pullRequests().setReviewerVote(repoId, prId, vote);
  });
  handle('completePr', (repoId, prId, prTitle, options, confirmation) => {
    requireWrites();
    return new CompletePullRequestUseCase(runtime.pullRequests()).execute({ repoId, prId, prTitle, options, confirmation });
  });
}

app.whenReady().then(() => {
  const dataDir = app.getPath('userData');
  registerHandlers(
    new BxRuntime({
      settings: new SettingsStore(path.join(dataDir, 'settings.json')),
      secrets: new SecretStore(path.join(dataDir, 'secrets.json'), systemEncryption),
      createPullRequestProvider: (orgUrl, project, token) => new AzureDevOpsAdapter(orgUrl, project, new TokenSignIn(token)),
      createProjectProvider: (orgUrl, token) => AzureDevOpsProjects.connectedTo(orgUrl, new TokenSignIn(token)),
      createAIService,
    })
  );
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
