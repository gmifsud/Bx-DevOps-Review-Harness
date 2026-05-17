import { app, BrowserWindow, ipcMain } from 'electron';
import * as path from 'path';
import { fileURLToPath } from 'url';
import * as dotenv from 'dotenv';

import { AzureDevOpsAdapter } from './src/shell/adapters/azure-devops/AzureDevOpsAdapter';
import { buildAIServiceRegistry, enabledProviderIds } from './src/shell/composition/AIServiceFactory';

import { ReviewOrchestrator } from './src/core/use-cases/ReviewOrchestrator';
import { ApplyFixUseCase } from './src/core/use-cases/ApplyFixUseCase';
import { ApplyFixBatchUseCase } from './src/core/use-cases/ApplyFixBatchUseCase';
import { CompletePullRequestUseCase } from './src/core/use-cases/CompletePullRequestUseCase';
import { FixPatcher } from './src/core/services/FixPatcher';
import { DEFAULT_POLICY } from './src/core/services/AIProviderRouter';

import {
  FileDiff,
  SuggestedFix,
  CompletionOptions,
  MergeConfirmation,
  ProviderId,
} from './src/core/domain/types';
import { ReviewerVote } from './src/core/ports/IPullRequestProvider';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function createWindow() {
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged;
  if (isDev) win.loadURL('http://localhost:5173');
  else win.loadFile(path.join(__dirname, 'dist/index.html'));
}

app.whenReady().then(() => {
  /* ----- Configuration ----- */
  const orgUrl = process.env.AZURE_DEVOPS_ORG_URL || '';
  const project = process.env.AZURE_DEVOPS_PROJECT || '';
  const pat = process.env.AZURE_DEVOPS_PAT || '';

  const azureDevOpsAdapter = new AzureDevOpsAdapter(orgUrl, project, pat);

  const aiRegistry = buildAIServiceRegistry({
    geminiApiKey: process.env.GEMINI_API_KEY || undefined,
    anthropicApiKey: process.env.ANTHROPIC_API_KEY || undefined,
    openrouterApiKey: process.env.OPENROUTER_API_KEY || undefined,
  });
  const enabled = enabledProviderIds(aiRegistry);
  // eslint-disable-next-line no-console
  console.log(`[AI Registry] enabled providers: ${enabled.join(', ')}`);

  const routerPolicy = { ...DEFAULT_POLICY, enabledProviders: enabled };

  const reviewOrchestrator = new ReviewOrchestrator(azureDevOpsAdapter, aiRegistry);
  const applyFixUseCase = new ApplyFixUseCase(azureDevOpsAdapter);
  const applyFixBatchUseCase = new ApplyFixBatchUseCase(azureDevOpsAdapter);
  const completePRUseCase = new CompletePullRequestUseCase(azureDevOpsAdapter);
  const fixPatcher = new FixPatcher();

  /* ----- IPC: reads ----- */

  ipcMain.handle('get-pull-requests', async () => azureDevOpsAdapter.getActivePullRequests());

  ipcMain.handle('get-diffs', async (_evt, repoId: string, prId: number) =>
    azureDevOpsAdapter.getPullRequestDiffs(repoId, prId)
  );

  ipcMain.handle('get-pr-policies', async (_evt, repoId: string, prId: number) =>
    azureDevOpsAdapter.getPullRequestPolicyStatus(repoId, prId)
  );

  ipcMain.handle('get-enabled-providers', async () => enabled);

  /* ----- IPC: AI review ----- */

  ipcMain.handle(
    'generate-ai-review',
    async (
      _evt,
      repoId: string,
      branchName: string,
      diffs: FileDiff[],
      override?: { tier?: 'LOW' | 'MEDIUM' | 'HIGH'; pin?: { provider: ProviderId; model: string } }
    ) => reviewOrchestrator.orchestrateReview(repoId, branchName, diffs, { policy: routerPolicy, override })
  );

  /* ----- IPC: fix application ----- */

  ipcMain.handle(
    'apply-fix',
    async (
      _evt,
      repoId: string,
      sourceBranch: string,
      filePath: string,
      searchBlock: string,
      replaceBlock: string,
      commitMessage: string,
      fixId?: string
    ) =>
      applyFixUseCase.execute(repoId, sourceBranch, {
        id: fixId,
        filePath,
        searchBlock,
        replaceBlock,
        commitMessage,
      })
  );

  ipcMain.handle('apply-fix-batch', async (_evt, repoId: string, sourceBranch: string, fixes: SuggestedFix[]) =>
    applyFixBatchUseCase.execute(repoId, sourceBranch, fixes)
  );

  ipcMain.handle(
    'dry-run-fix',
    async (
      _evt,
      repoId: string,
      sourceBranch: string,
      filePath: string,
      searchBlock: string,
      replaceBlock: string
    ) => {
      try {
        const env = await azureDevOpsAdapter.getFileContent(repoId, filePath, sourceBranch);
        return fixPatcher.dryRun({ filePath, searchBlock, replaceBlock, commitMessage: '' }, env.content);
      } catch (e: any) {
        return { tier: 'T3_Reject', reason: e?.message ?? 'Failed to fetch file context for dry run' };
      }
    }
  );

  /* ----- IPC: merge workflow ----- */

  ipcMain.handle('vote-pr', async (_evt, repoId: string, prId: number, vote: ReviewerVote) =>
    azureDevOpsAdapter.setReviewerVote(repoId, prId, vote)
  );

  ipcMain.handle(
    'complete-pr',
    async (
      _evt,
      repoId: string,
      prId: number,
      prTitle: string,
      options: CompletionOptions,
      confirmation: MergeConfirmation
    ) =>
      completePRUseCase.execute({
        repoId,
        prId,
        prTitle,
        options,
        confirmation,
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
