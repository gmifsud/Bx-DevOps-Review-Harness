import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('electronAPI', {
  // Reads
  getPullRequests: () => ipcRenderer.invoke('get-pull-requests'),
  getDiffs: (repoId: string, prId: number) => ipcRenderer.invoke('get-diffs', repoId, prId),
  getPrPolicies: (repoId: string, prId: number) => ipcRenderer.invoke('get-pr-policies', repoId, prId),
  getEnabledProviders: () => ipcRenderer.invoke('get-enabled-providers'),

  // AI review
  generateAIReview: (
    repoId: string,
    branchName: string,
    diffs: any[],
    override?: { tier?: 'LOW' | 'MEDIUM' | 'HIGH'; pin?: { provider: string; model: string } }
  ) => ipcRenderer.invoke('generate-ai-review', repoId, branchName, diffs, override),

  // Fix application
  applyFix: (
    repoId: string,
    sourceBranch: string,
    filePath: string,
    searchBlock: string,
    replaceBlock: string,
    commitMessage: string,
    fixId?: string
  ) =>
    ipcRenderer.invoke('apply-fix', repoId, sourceBranch, filePath, searchBlock, replaceBlock, commitMessage, fixId),
  applyFixBatch: (repoId: string, sourceBranch: string, fixes: any[]) =>
    ipcRenderer.invoke('apply-fix-batch', repoId, sourceBranch, fixes),
  dryRunFix: (
    repoId: string,
    sourceBranch: string,
    filePath: string,
    searchBlock: string,
    replaceBlock: string
  ) => ipcRenderer.invoke('dry-run-fix', repoId, sourceBranch, filePath, searchBlock, replaceBlock),

  // Merge workflow
  votePr: (repoId: string, prId: number, vote: number) => ipcRenderer.invoke('vote-pr', repoId, prId, vote),
  completePr: (
    repoId: string,
    prId: number,
    prTitle: string,
    options: {
      mergeStrategy: 'squash' | 'rebase' | 'rebaseMerge' | 'noFastForward';
      deleteSourceBranch: boolean;
      mergeCommitMessage?: string;
      transitionWorkItems?: boolean;
    },
    confirmation: { engineerDisplayName: string; timestampUtc: string; typedConfirmation: string }
  ) => ipcRenderer.invoke('complete-pr', repoId, prId, prTitle, options, confirmation),
});
