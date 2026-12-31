import * as path from 'node:path';
import * as vscode from 'vscode';
import type { CommitAnalysisService } from '../../application/analysis/CommitAnalysisService';
import { DUPLICATE_FETCH_WINDOW_MS, type GitFetchCoordinator } from '../../application/fetch/GitFetchCoordinator';
import type { CommitAnalysisMode, GraphFilters } from '../../core/models';
import type { GitRepository } from '../../core/ports/GitRepository';
import {
  assertCommitHash,
  assertReflogRef,
  assertRepoSpecialState,
  assertSafeBranchName,
  assertSafeGitRef,
  assertSafeHookName,
  assertSafeRelativeGitPath,
  assertSafeRemoteName
} from '../../shared/gitInputValidation';
import type { ExtensionToWebviewMessage, PullRequestTemplate } from '../../shared/protocol';
import type { GitGraphHostServices } from './GitGraphHostServices';
import type { MessageHandlerMap, PayloadFor } from './GitGraphMessageTypes';
import { buildPrUrl, resolvePreferredRemoteForPullRequest } from './GitGraphUtils';

interface RepoMessageHandlersOptions {
  commitAnalysis: CommitAnalysisService;
  repository: GitRepository;
  fetchCoordinator: GitFetchCoordinator;
  host: GitGraphHostServices;
  output: vscode.OutputChannel;
  getFilters: () => GraphFilters;
  setFilters: (filters: GraphFilters) => void;
  setSelectedCommitHash: (commitHash: string | undefined) => void;
  refresh: () => Promise<void>;
  postMessage: (message: ExtensionToWebviewMessage) => Promise<void>;
}

export class RepoMessageHandlers {
  public constructor(private readonly options: RepoMessageHandlersOptions) { }

  public handlers(): MessageHandlerMap {
    return {
      ready: async () => this.handleReady(),
      setCommitAnalysisModelSelection: async (payload) => this.handleSetCommitAnalysisModelSelection(payload),
      loadMore: async (payload) => this.handleLoadMore(payload),
      applyFilters: async (payload) => this.handleApplyFilters(payload),
      selectCommit: async (payload) => this.handleSelectCommit(payload),
      loadRebaseReview: async (payload) => this.handleLoadRebaseReview(payload),
      analyzeCommit: async (payload) => this.handleAnalyzeCommit(payload),
      copyCommitAnalysis: async (payload) => this.handleCopyCommitAnalysis(payload),
      insertCommitAnalysisNote: async (payload) => this.handleInsertCommitAnalysisNote(payload),
      openDiff: async (payload) => this.handleOpenDiff(payload),
      createBranchPrompt: async (payload) => this.handleCreateBranchPrompt(payload),
      deleteBranch: async (payload) => this.handleDeleteBranch(payload),
      checkoutCommit: async (payload) => this.handleCheckoutCommit(payload),
      cherryPick: async (payload) => this.handleCherryPick(payload),
      revertCommit: async (payload) => this.handleRevertCommit(payload),
      dropCommit: async (payload) => this.handleDropCommit(payload),
      mergeCommit: async (payload) => this.handleMergeCommit(payload),
      rebaseOnCommit: async (payload) => this.handleRebaseOnCommit(payload),
      loadRebasePlan: async (payload) => this.handleLoadRebasePlan(payload),
      startRebasePlan: async (payload) => this.handleStartRebasePlan(payload),
      preflightRebasePlan: async (payload) => this.handlePreflightRebasePlan(payload),
      restoreRebaseBackup: async (payload) => this.handleRestoreRebaseBackup(payload),
      deleteRebaseBackup: async (payload) => this.handleDeleteRebaseBackup(payload),
      resetToCommit: async (payload) => this.handleResetToCommit(payload),
      copyHash: async (payload) => this.handleCopyHash(payload),
      copySubject: async (payload) => this.handleCopySubject(payload),
      openInTerminal: async (payload) => this.handleOpenInTerminal(payload),
      openRepoTerminal: async (payload) => this.handleOpenRepoTerminal(payload),
      stageFile: async (payload) => this.handleStageFile(payload),
      unstageFile: async (payload) => this.handleUnstageFile(payload),
      discardFile: async (payload) => this.handleDiscardFile(payload),
      stageAllFiles: async (payload) => this.handleStageAllFiles(payload),
      unstageAllFiles: async (payload) => this.handleUnstageAllFiles(payload),
      discardAllFiles: async (payload) => this.handleDiscardAllFiles(payload),
      commitChangesPrompt: async (payload) => this.handleCommitChangesPrompt(payload),
      setGitUserName: async (payload) => this.handleSetGitUserName(payload),
      setGitUserEmail: async (payload) => this.handleSetGitUserEmail(payload),
      setGitHooksPath: async (payload) => this.handleSetGitHooksPath(payload),
      openHooksFolder: async (payload) => this.handleOpenHooksFolder(payload),
      openHookScript: async (payload) => this.handleOpenHookScript(payload),
      setRemoteUrl: async (payload) => this.handleSetRemoteUrl(payload),
      loadPullRequestTemplates: async (payload) => this.handleLoadPullRequestTemplates(payload),
      openPullRequest: async (payload) => this.handleOpenPullRequest(payload),
      continueOperation: async (payload) => this.handleContinueOperation(payload),
      skipOperation: async (payload) => this.handleSkipOperation(payload),
      abortOperation: async (payload) => this.handleAbortOperation(payload),
      pullRepo: async (payload) => this.handlePullRepo(payload),
      pushRepo: async (payload) => this.handlePushRepo(payload),
      pushWithLeaseRepo: async (payload) => this.handlePushWithLeaseRepo(payload),
      fetchRepo: async (payload) => this.handleFetchRepo(payload),
      openFile: async (payload) => this.handleOpenFile(payload),
      compareBranches: async (payload) => this.handleCompareBranches(payload),
      listUndoEntries: async (payload) => this.handleListUndoEntries(payload),
      undoTo: async (payload) => this.handleUndoTo(payload)
    };
  }

  private async handleReady(): Promise<void> {
    await this.options.refresh();
    await this.postCommitAnalysisModels();
  }

  private async handleLoadMore(payload: PayloadFor<'loadMore'>): Promise<void> {
    const filters = {
      ...this.options.getFilters(),
      ...this.options.host.normalizeFilters({ limit: payload.limit })
    };
    this.options.setFilters(filters);
    await this.options.refresh();
  }

  private async handleSetCommitAnalysisModelSelection(payload: PayloadFor<'setCommitAnalysisModelSelection'>): Promise<void> {
    const selection = payload.selection?.trim() || 'auto';
    await vscode.workspace.getConfiguration('repoFlow.commitAnalysis').update('modelSelection', selection, vscode.ConfigurationTarget.Global);
    await this.postCommitAnalysisModels();
  }

  private async handleApplyFilters(payload: PayloadFor<'applyFilters'>): Promise<void> {
    const filters = {
      ...this.options.getFilters(),
      ...this.options.host.normalizeFilters(payload)
    };
    this.options.setFilters(filters);
    await this.options.refresh();
  }

  private async handleSelectCommit(payload: PayloadFor<'selectCommit'>): Promise<void> {
    const repoRoot = await this.options.host.getTrustedRepoRoot(payload.repoRoot);
    const commitHash = assertCommitHash(payload.commitHash);
    this.options.setSelectedCommitHash(commitHash);
    const detail = await this.options.repository.getCommitDetail(repoRoot, commitHash);
    await this.options.postMessage({ type: 'commitDetail', payload: detail });
  }

  private async handleLoadRebaseReview(payload: PayloadFor<'loadRebaseReview'>): Promise<void> {
    const repoRoot = await this.options.host.getTrustedRepoRoot(payload.repoRoot);
    const commitHash = assertCommitHash(payload.commitHash);
    const detail = await this.options.repository.getCommitDetail(repoRoot, commitHash);
    await this.options.postMessage({ type: 'rebaseReviewDetail', payload: { repoRoot, detail } });
  }

  private async handleAnalyzeCommit(payload: PayloadFor<'analyzeCommit'>): Promise<void> {
    const repoRoot = await this.options.host.getTrustedRepoRoot(payload.repoRoot);
    const commitHash = assertCommitHash(payload.commitHash);
    const mode = this.assertAnalysisMode(payload.mode);
    const modelSelection = this.getCommitAnalysisModelSelection();

    try {
      await this.options.host.withBusy('Analyzing commit with AI...', async () => {
        const analysis = await this.options.commitAnalysis.analyzeCommit(repoRoot, commitHash, mode, modelSelection);
        await this.options.postMessage({ type: 'commitAnalysis', payload: analysis });
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.options.output.appendLine(`[commit-analysis] ${commitHash.slice(0, 8)} (${mode}, ${modelSelection}) failed: ${message}`);
      await this.options.postMessage({ type: 'commitAnalysisError', payload: { commitHash, mode, modelSelection, message } });
      await this.options.host.postNotification('error', message);
    }
  }

  private async handleCopyCommitAnalysis(payload: PayloadFor<'copyCommitAnalysis'>): Promise<void> {
    await vscode.env.clipboard.writeText(payload.content);
    await this.options.host.postNotification('info', 'Analysis copied to clipboard.');
  }

  private async handleInsertCommitAnalysisNote(payload: PayloadFor<'insertCommitAnalysisNote'>): Promise<void> {
    const mode = this.assertAnalysisMode(payload.mode);
    const doc = await vscode.workspace.openTextDocument({
      language: 'markdown',
      content: this.buildCommitAnalysisNote(payload.commitHash, payload.subject, mode, payload.content)
    });
    await vscode.window.showTextDocument(doc, { preserveFocus: false, preview: false });
    await this.options.host.postNotification('info', 'Commit analysis note opened in a new editor.');
  }

  private buildCommitAnalysisNote(commitHash: string, subject: string, mode: CommitAnalysisMode, content: string): string {
    const modeLabel = mode === 'executive' ? 'Executive Summary' : 'Technical Review';
    return [
      `# Commit Note: ${subject}`,
      '',
      `- Commit: ${commitHash}`,
      `- Mode: ${modeLabel}`,
      `- Generated: ${new Date().toISOString()}`,
      '',
      content.trim()
    ].join('\n');
  }

  private assertAnalysisMode(mode: string): CommitAnalysisMode {
    return mode === 'executive' ? 'executive' : 'technical';
  }

  private async postCommitAnalysisModels(): Promise<void> {
    const options = await this.options.commitAnalysis.listAvailableModels();
    await this.options.postMessage({
      type: 'commitAnalysisModels',
      payload: {
        selection: this.getCommitAnalysisModelSelection(),
        options
      }
    });
  }

  private getCommitAnalysisModelSelection(): string {
    const configured = vscode.workspace.getConfiguration('repoFlow.commitAnalysis').get<string>('modelSelection', 'auto');
    return typeof configured === 'string' && configured.trim() ? configured.trim() : 'auto';
  }

  private async handleOpenDiff(payload: PayloadFor<'openDiff'>): Promise<void> {
    const request = this.options.host.validateDiffRequest(payload);
    request.repoRoot = await this.options.host.getTrustedRepoRoot(request.repoRoot);
    await this.options.repository.openDiff(request);
  }

  private async handleCreateBranchPrompt(payload: PayloadFor<'createBranchPrompt'>): Promise<void> {
    const name = await vscode.window.showInputBox({
      title: 'Create Branch',
      prompt: 'New branch name',
      ignoreFocusOut: true,
      validateInput: (value) => (value.trim() ? undefined : 'Please enter a branch name.')
    });
    if (!name) return;
    const branchName = assertSafeBranchName(name);
    const fromRef = payload.fromRef ? assertSafeGitRef(payload.fromRef, 'source ref') : undefined;
    const repoRoot = await this.options.host.getTrustedRepoRoot(payload.repoRoot);
    await this.options.host.executeRepositoryAction('Creating branch...', async () => {
      await this.options.repository.createBranch(repoRoot, branchName, fromRef);
    });
  }

  private async handleDeleteBranch(payload: PayloadFor<'deleteBranch'>): Promise<void> {
    const repoRoot = await this.options.host.getTrustedRepoRoot(payload.repoRoot);
    const branchName = assertSafeBranchName(payload.branchName);
    const confirmed = await vscode.window.showWarningMessage(
      `Delete branch ${branchName}?`,
      { modal: true },
      'Delete'
    );
    if (confirmed !== 'Delete') return;
    await this.options.host.executeRepositoryAction('Deleting branch...', async () => {
      await this.options.repository.deleteBranch(repoRoot, branchName);
    });
  }

  private async handleCheckoutCommit(payload: PayloadFor<'checkoutCommit'>): Promise<void> {
    const repoRoot = await this.options.host.getTrustedRepoRoot(payload.repoRoot);
    const commitHash = assertCommitHash(payload.commitHash);
    const confirmed = await vscode.window.showWarningMessage(
      `Checkout detached HEAD at ${commitHash.slice(0, 8)}?`,
      { modal: true },
      'Checkout'
    );
    if (confirmed !== 'Checkout') return;
    await this.options.host.executeRepositoryAction('Checking out commit...', async () => {
      await this.options.repository.checkout(repoRoot, commitHash);
    });
  }

  private async handleCherryPick(payload: PayloadFor<'cherryPick'>): Promise<void> {
    const repoRoot = await this.options.host.getTrustedRepoRoot(payload.repoRoot);
    const commitHash = assertCommitHash(payload.commitHash);
    await this.options.host.executeRepositoryAction('Cherry-picking...', async () => {
      await this.options.repository.cherryPick(repoRoot, commitHash);
    });
  }

  private async handleRevertCommit(payload: PayloadFor<'revertCommit'>): Promise<void> {
    const repoRoot = await this.options.host.getTrustedRepoRoot(payload.repoRoot);
    const commitHash = assertCommitHash(payload.commitHash);
    const confirmed = await vscode.window.showWarningMessage(
      `Revert commit ${commitHash.slice(0, 8)}?`,
      { modal: true },
      'Revert'
    );
    if (confirmed !== 'Revert') return;
    await this.options.host.executeRepositoryAction('Reverting commit...', async () => {
      await this.options.repository.revert(repoRoot, commitHash);
    });
  }

  private async handleDropCommit(payload: PayloadFor<'dropCommit'>): Promise<void> {
    const repoRoot = await this.options.host.getTrustedRepoRoot(payload.repoRoot);
    const commitHash = assertCommitHash(payload.commitHash);
    const shortHash = commitHash.slice(0, 8);
    const confirmed = await this.options.host.confirmTyped({
      title: 'Drop Commit',
      prompt: `Drop commit ${shortHash}? This rewrites history.`,
      expected: shortHash,
      actionLabel: 'drop the commit'
    });
    if (!confirmed) return;
    await this.options.host.executeRepositoryAction('Dropping commit...', async () => {
      await this.options.repository.dropCommit(repoRoot, commitHash);
    });
  }

  private async handleMergeCommit(payload: PayloadFor<'mergeCommit'>): Promise<void> {
    const repoRoot = await this.options.host.getTrustedRepoRoot(payload.repoRoot);
    const commitHash = assertCommitHash(payload.commitHash);
    const confirmed = await vscode.window.showWarningMessage(
      `Merge commit ${commitHash.slice(0, 8)} into the current branch?`,
      { modal: true },
      'Merge'
    );
    if (confirmed !== 'Merge') return;
    await this.options.host.executeRepositoryAction('Merging...', async () => {
      await this.options.repository.merge(repoRoot, commitHash);
    });
  }

  private async handleRebaseOnCommit(payload: PayloadFor<'rebaseOnCommit'>): Promise<void> {
    const repoRoot = await this.options.host.getTrustedRepoRoot(payload.repoRoot);
    const commitHash = assertCommitHash(payload.commitHash);
    const confirmed = await vscode.window.showWarningMessage(
      `Rebase current branch onto commit ${commitHash.slice(0, 8)}?`,
      { modal: true },
      'Rebase'
    );
    if (confirmed !== 'Rebase') return;
    await this.options.host.executeRepositoryAction('Rebasing...', async () => {
      await this.options.repository.rebase(repoRoot, commitHash);
    });
  }

  private async handleLoadRebasePlan(payload: PayloadFor<'loadRebasePlan'>): Promise<void> {
    const repoRoot = await this.options.host.getTrustedRepoRoot(payload.repoRoot);
    const baseRef = assertSafeGitRef(payload.baseRef, 'rebase base');
    await this.options.host.withBusy('Loading commits for rebase...', async () => {
      const plan = await this.options.repository.getRebaseCommits(repoRoot, baseRef);
      await this.options.postMessage({ type: 'rebasePlan', payload: { repoRoot, baseRef, ...plan } });
    });
  }

  private async handleStartRebasePlan(payload: PayloadFor<'startRebasePlan'>): Promise<void> {
    const repoRoot = await this.options.host.getTrustedRepoRoot(payload.repoRoot);
    const baseRef = assertSafeGitRef(payload.baseRef, 'rebase base');
    if (!Array.isArray(payload.plan) || payload.plan.length === 0) throw new Error('The rebase plan has no commits.');
    const allowedActions = new Set(['pick', 'squash', 'fixup', 'reword', 'edit', 'drop', 'merge']);
    const plan = payload.plan.map((item) => {
      const hash = assertCommitHash(item.hash);
      if (!allowedActions.has(item.action)) throw new Error('Invalid rebase action.');
      if (item.action === 'reword' && !item.message?.trim()) {
        throw new Error('Reword commits need a non-empty message.');
      }
      return { hash, action: item.action, message: item.message };
    });
    await this.options.host.executeRepositoryAction('Rebasing commits...', async () => {
      await this.options.repository.rebaseWithPlan(repoRoot, baseRef, plan, (progress) => {
        void this.options.postMessage({ type: 'rebaseProgress', payload: { repoRoot, ...progress } });
      });
    }, 'Rebase plan applied. Check the repository banner if the operation is paused.');
  }

  private async handlePreflightRebasePlan(payload: PayloadFor<'preflightRebasePlan'>): Promise<void> {
    const repoRoot = await this.options.host.getTrustedRepoRoot(payload.repoRoot);
    const baseRef = assertSafeGitRef(payload.baseRef, 'rebase base');
    try {
      let result: { conflicts: string[]; conflictCommit?: { hash: string; subject: string } } | undefined;
      await this.options.host.withBusy('Checking rebase conflicts in a temporary worktree...', async () => {
        result = await this.options.repository.preflightRebasePlan(repoRoot, baseRef, payload.plan);
      });
      if (!result) throw new Error('Rebase preflight did not return a result.');
      await this.options.postMessage({ type: 'rebasePreflight', payload: { repoRoot, baseRef, planKey: JSON.stringify(payload.plan), conflicts: result.conflicts, conflictCommit: result.conflictCommit } });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await this.options.postMessage({ type: 'rebasePreflight', payload: { repoRoot, baseRef, planKey: JSON.stringify(payload.plan), conflicts: [], error: message } });
    }
  }

  private async handleRestoreRebaseBackup(payload: PayloadFor<'restoreRebaseBackup'>): Promise<void> {
    const repoRoot = await this.options.host.getTrustedRepoRoot(payload.repoRoot);
    const backups = await this.options.repository.listRebaseBackups(repoRoot);
    const backup = payload.backupRef ? backups.find((entry) => entry.ref === payload.backupRef) : await vscode.window.showQuickPick(
        backups.map((entry) => ({ label: entry.subject, description: `${entry.branch} · ${entry.createdAt}`, detail: entry.ref, ref: entry.ref })),
      { title: 'Restore saved Git history', placeHolder: 'Choose a saved history snapshot' }
    );
    const backupRef = typeof backup === 'string' ? backup : backup?.ref;
    if (!backupRef) return;
    if (!/^refs\/repoflow\/rebase-backups\/[0-9]+-[0-9a-f]{8}$/i.test(backupRef)) throw new Error('Invalid Git Graph Explorer rebase backup reference.');
    const confirmed = await vscode.window.showWarningMessage(
      `Restore the saved history (${backupRef.split('/').at(-1)}). The current history will also be saved so you can switch back. Uncommitted changes will be discarded.`,
      { modal: true },
      'Restore History'
    );
    if (confirmed !== 'Restore History') return;
    await this.options.host.executeRepositoryAction('Restoring pre-rebase history...', async () => {
      await this.options.repository.restoreRebaseBackup(repoRoot, backupRef);
    }, 'Previous commit history restored.');
  }

  private async handleDeleteRebaseBackup(payload: PayloadFor<'deleteRebaseBackup'>): Promise<void> {
    const repoRoot = await this.options.host.getTrustedRepoRoot(payload.repoRoot);
    const backups = await this.options.repository.listRebaseBackups(repoRoot);
    const selected = backups.find((entry) => entry.ref === payload.backupRef);
    if (!selected) throw new Error('That saved history snapshot no longer exists. Refresh the backup list and try again.');
    const confirmed = await vscode.window.showWarningMessage(
      `Delete saved history “${selected.subject}” from ${selected.branch}? This snapshot cannot be restored from Git Graph Explorer after deletion.`,
      { modal: true },
      'Delete Backup'
    );
    if (confirmed !== 'Delete Backup') return;
    await this.options.host.executeRepositoryAction('Deleting saved history...', async () => {
      await this.options.repository.deleteRebaseBackup(repoRoot, selected.ref);
    }, 'Saved history deleted.');
  }

  private async handleResetToCommit(payload: PayloadFor<'resetToCommit'>): Promise<void> {
    const repoRoot = await this.options.host.getTrustedRepoRoot(payload.repoRoot);
    const commitHash = assertCommitHash(payload.commitHash);
    const shortHash = commitHash.slice(0, 8);
    const mode = await vscode.window.showQuickPick(
      [
        { label: 'Soft', description: 'Keep changes staged', value: 'soft' as const },
        { label: 'Mixed', description: 'Keep changes in working tree', value: 'mixed' as const },
        { label: 'Hard', description: 'Discard all changes', value: 'hard' as const }
      ],
      { title: `Reset to ${shortHash}`, placeHolder: 'Select reset mode' }
    );
    if (!mode) return;

    if (mode.value === 'hard') {
      const confirmed = await this.options.host.confirmTyped({
        title: 'Hard Reset',
        prompt: `Hard reset current branch to ${shortHash}? This can discard uncommitted changes.`,
        expected: shortHash,
        actionLabel: 'hard reset'
      });
      if (!confirmed) return;
    } else {
      const confirmed = await vscode.window.showWarningMessage(
        `Reset (${mode.label}) current branch to ${shortHash}?`,
        { modal: true },
        'Reset'
      );
      if (confirmed !== 'Reset') return;
    }

    await this.options.host.executeRepositoryAction('Resetting...', async () => {
      await this.options.repository.resetTo(repoRoot, commitHash, mode.value);
    });
  }

  private async handleCopyHash(payload: PayloadFor<'copyHash'>): Promise<void> {
    await vscode.env.clipboard.writeText(payload.hash);
    await this.options.host.postNotification('info', 'Hash copied to clipboard.');
  }

  private async handleCopySubject(payload: PayloadFor<'copySubject'>): Promise<void> {
    await vscode.env.clipboard.writeText(payload.subject);
    await this.options.host.postNotification('info', 'Subject copied to clipboard.');
  }

  private async handleOpenInTerminal(payload: PayloadFor<'openInTerminal'>): Promise<void> {
    const repoRoot = await this.options.host.getTrustedRepoRoot(payload.repoRoot);
    const hash = assertCommitHash(payload.commitHash);
    const terminal = vscode.window.createTerminal({ cwd: repoRoot, name: 'Git Graph Explorer' });
    terminal.show();
    terminal.sendText(`git show --stat ${hash}`, true);
  }

  private async handleStageFile(payload: PayloadFor<'stageFile'>): Promise<void> {
    const repoRoot = await this.options.host.getTrustedRepoRoot(payload.repoRoot);
    const filePath = assertSafeRelativeGitPath(payload.file.path);
    await this.options.host.executeRepositoryAction('Staging file...', async () => {
      await this.options.repository.stageFile(repoRoot, filePath);
    }, undefined, 'local');
  }

  private async handleUnstageFile(payload: PayloadFor<'unstageFile'>): Promise<void> {
    const repoRoot = await this.options.host.getTrustedRepoRoot(payload.repoRoot);
    const filePath = assertSafeRelativeGitPath(payload.file.path);
    await this.options.host.executeRepositoryAction('Unstaging file...', async () => {
      await this.options.repository.unstageFile(repoRoot, filePath);
    }, undefined, 'local');
  }

  private async handleDiscardFile(payload: PayloadFor<'discardFile'>): Promise<void> {
    const repoRoot = await this.options.host.getTrustedRepoRoot(payload.repoRoot);
    const filePath = assertSafeRelativeGitPath(payload.file.path);
    const confirmed = await this.options.host.confirmTyped({
      title: 'Discard Changes',
      prompt: `Discard changes in ${filePath}?`,
      expected: filePath,
      actionLabel: 'discard changes'
    });
    if (!confirmed) return;
    const tracked = payload.file.indexStatus !== '?' && payload.file.workTreeStatus !== '?';
    const stagedAddition = payload.file.indexStatus === 'A';
    await this.options.host.executeRepositoryAction('Discarding changes...', async () => {
      await this.options.repository.discardFile(repoRoot, filePath, tracked, stagedAddition);
    }, undefined, 'local');
  }

  private async handleStageAllFiles(payload: PayloadFor<'stageAllFiles'>): Promise<void> {
    const repoRoot = await this.options.host.getTrustedRepoRoot(payload.repoRoot);
    const status = await this.options.repository.getLocalChanges(repoRoot);
    const conflicts = new Set(status.conflicted.map((file) => file.path));
    const files = status.unstaged.filter((file) => !conflicts.has(file.path));
    if (files.length === 0) return;
    await this.options.host.executeRepositoryAction('Staging all changes...', async () => {
      for (const file of files) await this.options.repository.stageFile(repoRoot, assertSafeRelativeGitPath(file.path));
    }, undefined, 'local');
  }

  private async handleUnstageAllFiles(payload: PayloadFor<'unstageAllFiles'>): Promise<void> {
    const repoRoot = await this.options.host.getTrustedRepoRoot(payload.repoRoot);
    const status = await this.options.repository.getLocalChanges(repoRoot);
    if (status.staged.length === 0) return;
    await this.options.host.executeRepositoryAction('Unstaging all changes...', async () => {
      for (const file of status.staged) await this.options.repository.unstageFile(repoRoot, assertSafeRelativeGitPath(file.path));
    }, undefined, 'local');
  }

  private async handleDiscardAllFiles(payload: PayloadFor<'discardAllFiles'>): Promise<void> {
    const repoRoot = await this.options.host.getTrustedRepoRoot(payload.repoRoot);
    const status = await this.options.repository.getLocalChanges(repoRoot);
    const filesByPath = new Map<string, (typeof status.staged)[number]>();
    for (const file of [...status.staged, ...status.unstaged, ...status.conflicted]) filesByPath.set(file.path, file);
    const files = [...filesByPath.values()];
    if (files.length === 0) return;

    const confirmed = await this.options.host.confirmTyped({
      title: 'Discard All Changes',
      prompt: `Discard all changes in ${files.length} file${files.length === 1 ? '' : 's'}? This cannot be undone.`,
      expected: 'DISCARD ALL',
      actionLabel: 'discard all changes'
    });
    if (!confirmed) return;

    await this.options.host.executeRepositoryAction('Discarding all changes...', async () => {
      for (const file of files) {
        const filePath = assertSafeRelativeGitPath(file.path);
        const tracked = file.indexStatus !== '?' && file.workTreeStatus !== '?';
        await this.options.repository.discardFile(repoRoot, filePath, tracked, file.indexStatus === 'A');
      }
    }, undefined, 'local');
  }

  private async handleCommitChangesPrompt(payload: PayloadFor<'commitChangesPrompt'>): Promise<void> {
    const repoRoot = await this.options.host.getTrustedRepoRoot(payload.repoRoot);
    const messageText = await vscode.window.showInputBox({
      title: 'Commit Changes',
      prompt: 'Commit message',
      ignoreFocusOut: true,
      validateInput: (value) => (value.trim() ? undefined : 'Please enter a commit message.')
    });
    if (!messageText) return;
    const choice = await vscode.window.showQuickPick([
      { label: 'Commit', description: 'Create a new commit' },
      { label: 'Amend Last Commit', description: 'Amend the most recent commit' }
    ], {
      title: 'Commit or Amend?',
      placeHolder: 'Choose action',
      ignoreFocusOut: true
    });
    if (!choice) return;

    const amend = choice.label === 'Amend Last Commit';
    await this.options.host.executeRepositoryAction('Committing...', async () => {
      await this.options.repository.commit(repoRoot, messageText.trim(), amend);
    });
  }

  private async handleSetGitUserName(payload: PayloadFor<'setGitUserName'>): Promise<void> {
    const repoRoot = await this.options.host.getTrustedRepoRoot(payload.repoRoot);
    await this.options.host.executeRepositoryAction('Saving user.name...', async () => {
      await this.options.repository.setGitUserName(repoRoot, payload.name.trim());
    });
  }

  private async handleSetGitUserEmail(payload: PayloadFor<'setGitUserEmail'>): Promise<void> {
    const repoRoot = await this.options.host.getTrustedRepoRoot(payload.repoRoot);
    await this.options.host.executeRepositoryAction('Saving user.email...', async () => {
      await this.options.repository.setGitUserEmail(repoRoot, payload.email.trim());
    });
  }

  private async handleSetGitHooksPath(payload: PayloadFor<'setGitHooksPath'>): Promise<void> {
    const repoRoot = await this.options.host.getTrustedRepoRoot(payload.repoRoot);
    await this.options.host.executeRepositoryAction('Saving core.hooksPath...', async () => {
      await this.options.repository.setGitHooksPath(repoRoot, payload.hooksPath);
    });
  }

  private async handleOpenHooksFolder(payload: PayloadFor<'openHooksFolder'>): Promise<void> {
    const repoRoot = await this.options.host.getTrustedRepoRoot(payload.repoRoot);
    await this.options.host.executeUiAction('Opening hooks folder...', async () => {
      const hooksDirectory = await this.options.host.resolveHooksDirectory(repoRoot, payload.hooksPath);
      const hooksUri = vscode.Uri.file(hooksDirectory);
      await vscode.workspace.fs.createDirectory(hooksUri);
      const opened = await vscode.env.openExternal(hooksUri);
      if (!opened) {
        await vscode.commands.executeCommand('revealFileInOS', hooksUri);
      }
    }, 'Hooks folder opened.');
  }

  private async handleOpenHookScript(payload: PayloadFor<'openHookScript'>): Promise<void> {
    const repoRoot = await this.options.host.getTrustedRepoRoot(payload.repoRoot);
    const hookName = assertSafeHookName(payload.hookName);
    await this.options.host.executeUiAction(`Opening ${hookName} hook...`, async () => {
      const scriptUri = await this.options.host.ensureHookScript(repoRoot, payload.hooksPath, hookName);
      await this.options.refresh();
      const doc = await vscode.workspace.openTextDocument(scriptUri);
      await vscode.window.showTextDocument(doc, { preserveFocus: false, preview: false });
    }, `${hookName} hook ready.`);
  }

  private async handleSetRemoteUrl(payload: PayloadFor<'setRemoteUrl'>): Promise<void> {
    const repoRoot = await this.options.host.getTrustedRepoRoot(payload.repoRoot);
    const remoteName = assertSafeRemoteName(payload.remoteName);
    const remoteUrl = payload.url.trim();
    await this.options.host.executeRepositoryAction('Saving remote URL...', async () => {
      await this.options.repository.setRemoteUrl(repoRoot, remoteName, remoteUrl);
    });
  }

  private async handleLoadPullRequestTemplates(payload: PayloadFor<'loadPullRequestTemplates'>): Promise<void> {
    const repoRoot = await this.options.host.getTrustedRepoRoot(payload.repoRoot);
    const rootUri = vscode.Uri.file(repoRoot);
    const templateFiles = new Map<string, vscode.Uri>();

    for (const parent of ['', '.github', 'docs', '.gitlab']) {
      const parentUri = parent ? vscode.Uri.joinPath(rootUri, parent) : rootUri;
      let entries: [string, vscode.FileType][];
      try {
        entries = await vscode.workspace.fs.readDirectory(parentUri);
      } catch {
        continue;
      }

      for (const [name, type] of entries) {
        const entryUri = vscode.Uri.joinPath(parentUri, name);
        const lowerName = name.toLowerCase();
        if (type === vscode.FileType.File && (lowerName === 'pull_request_template.md' || lowerName === 'merge_request_template.md')) {
          templateFiles.set(entryUri.fsPath, entryUri);
        } else if (type === vscode.FileType.Directory && (lowerName === 'pull_request_template' || lowerName === 'merge_request_templates')) {
          try {
            const templateEntries = await vscode.workspace.fs.readDirectory(entryUri);
            for (const [templateName, templateType] of templateEntries) {
              if (templateType === vscode.FileType.File && templateName.toLowerCase().endsWith('.md')) {
                const templateUri = vscode.Uri.joinPath(entryUri, templateName);
                templateFiles.set(templateUri.fsPath, templateUri);
              }
            }
          } catch {
            // A missing or unreadable optional template folder should not block PR creation.
          }
        }
      }
    }

    const templates: PullRequestTemplate[] = [];
    for (const uri of templateFiles.values()) {
      try {
        const bytes = await vscode.workspace.fs.readFile(uri);
        const relativePath = path.relative(repoRoot, uri.fsPath).replace(/\\/g, '/');
        templates.push({
          path: relativePath,
          content: new TextDecoder('utf-8').decode(bytes).replace(/^\uFEFF/, '')
        });
      } catch {
        // Skip templates that disappear or cannot be read while the dialog is open.
      }
    }
    templates.sort((left, right) => left.path.localeCompare(right.path));

    await this.options.postMessage({
      type: 'pullRequestTemplates',
      payload: { repoRoot: payload.repoRoot, templates }
    });
  }

  private async handleOpenPullRequest(payload: PayloadFor<'openPullRequest'>): Promise<void> {
    const { repoRoot, sourceBranch, targetBranch, title, description } = payload;
    const trustedRepoRoot = await this.options.host.getTrustedRepoRoot(repoRoot);
    const trustedSourceBranch = assertSafeBranchName(sourceBranch);
    const trustedTargetBranch = assertSafeBranchName(targetBranch);
    const [config, branches] = await Promise.all([
      this.options.repository.getRepoConfig(trustedRepoRoot),
      this.options.repository.getBranches(trustedRepoRoot)
    ]);
    const remote = resolvePreferredRemoteForPullRequest(trustedSourceBranch, branches, config.remotes);
    const remoteUrl = remote?.url ?? '';
    const prUrl = buildPrUrl(remoteUrl, trustedSourceBranch, trustedTargetBranch, title, description);
    if (prUrl) {
      await vscode.env.openExternal(vscode.Uri.parse(prUrl));
    } else {
      await vscode.window.showWarningMessage(`Could not detect PR URL. Remote: ${remoteUrl || '(none)'}`);
    }
  }

  private async handleContinueOperation(payload: PayloadFor<'continueOperation'>): Promise<void> {
    const repoRoot = await this.options.host.getTrustedRepoRoot(payload.repoRoot);
    if (await this.options.repository.continuePlannedRebase(repoRoot)) return;
    const state = assertRepoSpecialState(payload.state);
    await this.options.host.executeRepositoryAction('Continuing...', async () => {
      await this.options.repository.continueOperation(repoRoot, state);
    });
  }

  private async handleSkipOperation(payload: PayloadFor<'skipOperation'>): Promise<void> {
    const repoRoot = await this.options.host.getTrustedRepoRoot(payload.repoRoot);
    if (await this.options.repository.skipPlannedRebaseCommit(repoRoot)) return;
    await this.options.host.executeRepositoryAction('Skipping...', async () => {
      await this.options.repository.skipRebaseOperation(repoRoot);
    });
  }

  private async handleAbortOperation(payload: PayloadFor<'abortOperation'>): Promise<void> {
    const repoRoot = await this.options.host.getTrustedRepoRoot(payload.repoRoot);
    if (await this.options.repository.abortPlannedRebase(repoRoot)) return;
    const state = assertRepoSpecialState(payload.state);
    await this.options.host.executeRepositoryAction('Aborting...', async () => {
      await this.options.repository.abortOperation(repoRoot, state);
    });
  }

  private async handlePullRepo(payload: PayloadFor<'pullRepo'>): Promise<void> {
    const repoRoot = await this.options.host.getTrustedRepoRoot(payload.repoRoot);
    await this.options.host.executeRepositoryAction('Pulling...', async () => {
      await this.options.repository.pull(repoRoot);
    });
  }

  private async handlePushRepo(payload: PayloadFor<'pushRepo'>): Promise<void> {
    const repoRoot = await this.options.host.getTrustedRepoRoot(payload.repoRoot);
    await this.options.host.executeRepositoryAction('Pushing...', async () => {
      await this.options.repository.push(repoRoot);
    }, undefined, 'refs');
  }

  private async handlePushWithLeaseRepo(payload: PayloadFor<'pushWithLeaseRepo'>): Promise<void> {
    const confirmed = await vscode.window.showWarningMessage(
      'Force-with-lease updates the remote only if it has not changed since your last fetch. Continue?',
      { modal: true },
      'Force Push (lease)'
    );
    if (confirmed !== 'Force Push (lease)') return;
    await this.options.host.withBusy('Pushing with lease...', async () => {
      await this.options.repository.pushWithLease(payload.repoRoot);
      await this.options.refresh();
    });
  }

  private async handleFetchRepo(payload: PayloadFor<'fetchRepo'>): Promise<void> {
    const repoRoot = await this.options.host.getTrustedRepoRoot(payload.repoRoot);
    await this.options.host.withBusy('Fetching...', async () => {
      const result = await this.options.fetchCoordinator.fetch(repoRoot, {
        reason: 'webview-fetch',
        minimumIntervalMs: DUPLICATE_FETCH_WINDOW_MS
      });
      await this.options.host.refreshAfterFetch(result.status === 'fetched');
    });
  }

  private async handleOpenFile(payload: PayloadFor<'openFile'>): Promise<void> {
    const repoRoot = await this.options.host.getTrustedRepoRoot(payload.repoRoot);
    const filePath = assertSafeRelativeGitPath(payload.filePath);
    const fullPath = vscode.Uri.file(path.join(repoRoot, filePath));
    const doc = await vscode.workspace.openTextDocument(fullPath);
    await vscode.window.showTextDocument(doc, { preserveFocus: false, preview: false });
  }

  private async handleOpenRepoTerminal(payload: PayloadFor<'openRepoTerminal'>): Promise<void> {
    const repoRoot = await this.options.host.getTrustedRepoRoot(payload.repoRoot);
    const terminal = vscode.window.createTerminal({ cwd: repoRoot, name: 'Git Graph Explorer: Amend commit' });
    terminal.show(true);
    terminal.sendText('git commit --amend');
  }

  private async handleCompareBranches(payload: PayloadFor<'compareBranches'>): Promise<void> {
    const repoRoot = await this.options.host.getTrustedRepoRoot(payload.repoRoot);
    const baseRef = assertSafeGitRef(payload.baseRef, 'base ref');
    const targetRef = assertSafeGitRef(payload.targetRef, 'target ref');
    const result = await this.options.repository.compareBranches(repoRoot, baseRef, targetRef);
    await this.options.postMessage({ type: 'branchCompareResult', payload: result });
  }

  private async handleListUndoEntries(payload: PayloadFor<'listUndoEntries'>): Promise<void> {
    const repoRoot = await this.options.host.getTrustedRepoRoot(payload.repoRoot);
    const entries = await this.options.repository.listUndoEntries(repoRoot);
    await this.options.postMessage({ type: 'undoEntries', payload: { entries } });
  }

  private async handleUndoTo(payload: PayloadFor<'undoTo'>): Promise<void> {
    const repoRoot = await this.options.host.getTrustedRepoRoot(payload.repoRoot);
    const ref = assertReflogRef(payload.ref);
    const hash = assertCommitHash(payload.hash);
    const valid = async () => (await this.options.repository.listUndoEntries(repoRoot)).some(item => item.ref === ref && item.hash === hash);
    if (!await valid()) throw new Error('History changed. Reopen Undo Center.');
    const confirmed = await this.options.host.confirmTyped({
      title: 'Undo Operation',
      prompt: `Undo to ${ref}? This performs a hard reset and can discard uncommitted changes.`,
      expected: ref,
      actionLabel: 'undo'
    });
    if (!confirmed) return;

    await this.options.host.executeRepositoryAction('Undoing last operation...', async () => {
      if (!await valid()) throw new Error('History changed. Reopen Undo Center.');
      await this.options.repository.undoTo(repoRoot, hash);
    });
  }
}
