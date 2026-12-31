import { registerWorkspaceTools } from './presentation/commands/WorkspaceTools';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { CommitAnalysisService } from './application/analysis/CommitAnalysisService';
import { GitFetchCoordinator } from './application/fetch/GitFetchCoordinator';
import { RefreshCoordinator } from './application/refresh/RefreshCoordinator';
import type { DiffRequest } from './core/models';
import { GitAutoFetchService } from './infrastructure/git/GitAutoFetchService';
import { GitCliRepository } from './infrastructure/git/GitCliRepository';
import { registerGitWatchers } from './infrastructure/watchers/gitWatchers';
import { GitBlameController } from './presentation/blame/GitBlameController';
import { BranchTreeDataProvider } from './presentation/branches/BranchTreeDataProvider';
import { registerBranchCommands } from './presentation/commands/registerBranchCommands';
import { registerConflictCommands } from './presentation/commands/registerConflictCommands';
import { registerRepoCommands } from './presentation/commands/registerRepoCommands';
import { GitContentProvider } from './presentation/diff/GitContentProvider';
import { GitGraphViewProvider } from './presentation/webview/GitGraphViewProvider';
import { EMPTY_TREE } from './shared/constants';

export function activate(context: vscode.ExtensionContext): void {
  const output = vscode.window.createOutputChannel('Git Graph Explorer');

  // Break the circular dependency cleanly: contentProvider is assigned before the
  // diff handler can ever be invoked (it requires a user action on a commit).
  let contentProvider!: GitContentProvider;
  const repository = new GitCliRepository(output, (request: DiffRequest) =>
    openNativeDiff(request, contentProvider)
  );
  contentProvider = new GitContentProvider(repository);
  const fetchCoordinator = new GitFetchCoordinator(repository, output);
  const commitAnalysis = new CommitAnalysisService(repository, output);

  const repoStatusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  repoStatusBar.command = 'repoFlow.showRepoActions';
  repoStatusBar.text = '$(git-branch) Git Graph Explorer';
  repoStatusBar.tooltip = 'Git Graph Explorer: Click to see repo actions';
  repoStatusBar.show();

  let refreshCoordinator!: RefreshCoordinator;
  const graphViewProvider = new GitGraphViewProvider(
    context,
    repository,
    fetchCoordinator,
    output,
    repoStatusBar,
    scope => refreshCoordinator.requestRefresh(scope ?? 'webview-action'),
    commitAnalysis
  );
  const blameController = new GitBlameController(repository, output);
  const branchTreeProvider = new BranchTreeDataProvider(repository, root => graphViewProvider.github.branchBadges(root));
  context.subscriptions.push(graphViewProvider.github.onBadgesChanged(() => branchTreeProvider.refresh()));

  const branchTreeView = vscode.window.createTreeView('repoFlow.branchesView', {
    treeDataProvider: branchTreeProvider,
    showCollapseAll: true
  });

  const updateTools = registerWorkspaceTools(context, repository, graphViewProvider, output, () => refreshCoordinator.requestRefresh('repo-command'));
  branchTreeProvider.rememberRepository = updateTools.record;
  refreshCoordinator = new RefreshCoordinator({
    clearTransientCaches: () => repository.clearTransientCaches(),
    invalidateBlameCache: () => blameController.invalidateCache(),
    refreshBranchTree: () => { branchTreeProvider.refresh(); updateTools.refresh(); },
    refreshGraph: () => graphViewProvider.refresh(),
    refreshLocal: () => graphViewProvider.refreshLocal(),
    output
  });
  const autoFetchService = new GitAutoFetchService(
    repository,
    fetchCoordinator,
    () => refreshCoordinator.requestRefresh('auto-fetch'),
    output,
    () => repository.activeRoot
  );

  context.subscriptions.push(
    output,
    fetchCoordinator,
    repoStatusBar,
    branchTreeView,
    blameController,
    refreshCoordinator,
    autoFetchService,
    vscode.workspace.registerTextDocumentContentProvider(GitContentProvider.scheme, contentProvider)
  );

  autoFetchService.start();
  registerGitWatchers(scope => {
    if (scope === 'local' || !fetchCoordinator.isFetchActiveOrRecentlyCompleted()) {
      refreshCoordinator.requestRefresh(scope ?? 'git-watcher');
    }
  }, context.subscriptions);
  registerRepoCommands(repository, fetchCoordinator, graphViewProvider, scope => refreshCoordinator.requestRefresh(scope ?? 'repo-command'), context.subscriptions);
  registerBranchCommands(
    repository,
    fetchCoordinator,
    branchTreeProvider,
    () => refreshCoordinator.requestRefresh('branch-command'),
    context.subscriptions
  );
  registerConflictCommands(
    repository,
    commitAnalysis,
    () => refreshCoordinator.requestRefresh('conflict-assistance'),
    context.subscriptions
  );
}

async function openNativeDiff(request: DiffRequest, provider: GitContentProvider): Promise<void> {
  const leftRef = request.parentHash ?? EMPTY_TREE;
  const leftPath = request.originalPath ?? request.filePath;
  const leftUri = provider.createUri(request.repoRoot, leftRef, leftPath);
  const rightUri = provider.createUri(request.repoRoot, request.commitHash, request.filePath);
  const shortRef = (ref: string) => (/^[0-9a-f]{8,}$/i.test(ref) ? ref.slice(0, 8) : ref);
  const title = `${path.basename(request.filePath)} (${shortRef(leftRef)} <-> ${shortRef(request.commitHash)})`;

  await vscode.commands.executeCommand('vscode.diff', leftUri, rightUri, title, {
    preview: false
  });
}

export function deactivate(): void { /* noop */ }
