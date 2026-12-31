import { chooseMerge } from './MergePreview';
import * as vscode from 'vscode';
import type { GitFetchCoordinator } from '../../application/fetch/GitFetchCoordinator';
import type { GitRepository } from '../../core/ports/GitRepository';
import { BranchTreeDataProvider, BranchTreeItem } from '../branches/BranchTreeDataProvider';

// ─────────────────────────────────────────────
// Deletion helpers — extracted to keep the delete command handler lean
// ─────────────────────────────────────────────

async function deleteRemoteBranchFromItem(
  repository: GitRepository,
  fetchCoordinator: GitFetchCoordinator,
  repoRoot: string,
  fullBranchName: string
): Promise<void> {
  const slashIdx = fullBranchName.indexOf('/');
  if (slashIdx === -1) {
    void vscode.window.showErrorMessage(`Git Graph Explorer: Invalid remote branch name '${fullBranchName}'.`);
    return;
  }
  const remote = fullBranchName.slice(0, slashIdx);
  const name = fullBranchName.slice(slashIdx + 1);

  try {
    await repository.deleteRemoteBranch(repoRoot, remote, name);
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    // If the remote ref is already gone, attempt to prune local tracking refs so the UI updates.
    if (msg.includes('remote ref does not exist') || msg.includes('unable to delete') || msg.includes('failed to push some refs')) {
      try {
        await fetchCoordinator.fetch(repoRoot, { reason: 'remote-delete-prune' });
        void vscode.window.showInformationMessage(`Remote branch '${fullBranchName}' not found; pruned local tracking refs.`);
      } catch (fetchErr) {
        const fetchMsg = fetchErr instanceof Error ? fetchErr.message : String(fetchErr);
        void vscode.window.showWarningMessage(`Git Graph Explorer: Failed to prune remote refs: ${fetchMsg}`);
      }
      return;
    }

    void vscode.window.showErrorMessage(`Git Graph Explorer: ${msg}`);
  }
}

async function deleteLocalBranchWithConfirm(
  repository: GitRepository,
  repoRoot: string,
  branchName: string
): Promise<boolean> {
  try {
    await repository.deleteBranch(repoRoot, branchName);
    return true;
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (!msg.includes('not fully merged')) {
      void vscode.window.showErrorMessage(`Git Graph Explorer: ${msg}`);
      return false;
    }
  }

  const force = await vscode.window.showWarningMessage(
    `Branch '${branchName}' is not fully merged. Force delete?`,
    { modal: true },
    'Force Delete'
  );
  if (force !== 'Force Delete') return false;

  try {
    await repository.deleteBranch(repoRoot, branchName, true);
    return true;
  } catch (forceError) {
    const forceMsg = forceError instanceof Error ? forceError.message : String(forceError);
    void vscode.window.showErrorMessage(`Git Graph Explorer: ${forceMsg}`);
    return false;
  }
}

// ─────────────────────────────────────────────
// Registration
// ─────────────────────────────────────────────

export function registerBranchCommands(
  repository: GitRepository,
  fetchCoordinator: GitFetchCoordinator,
  branchTreeProvider: BranchTreeDataProvider,
  onRepositoryChanged: () => void,
  subscriptions: vscode.ExtensionContext['subscriptions']
): void {
  subscriptions.push(
    vscode.commands.registerCommand('repoFlow.branches.refresh', () => {
      branchTreeProvider.refresh();
    }),
    vscode.commands.registerCommand('repoFlow.branches.checkout', async (item: BranchTreeItem) => {
      if (!item?.branch) return;
      const repoRoot = await repository.resolveRepositoryRoot();
      // Preserve the selected remote so same-named branches from different remotes
      // cannot be confused by a plain checkout of the suffix.
      const refToCheckout = item.branch.remote
        ? `refs/remotes/${item.branch.shortName}`
        : item.branch.shortName;

      try {
        await repository.checkout(repoRoot, refToCheckout);
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        void vscode.window.showErrorMessage(`Git Graph Explorer: ${msg}`);
        return;
      }

      onRepositoryChanged();
    }),
    vscode.commands.registerCommand('repoFlow.branches.delete', async (item: BranchTreeItem) => {
      if (!item?.branch) return;
      if (item.branch.current) {
        void vscode.window.showWarningMessage(`Cannot delete the currently checked-out branch '${item.branch.shortName}'.`);
        return;
      }

      const answer = await vscode.window.showWarningMessage(
        `Delete branch '${item.branch.shortName}'?`,
        { modal: true },
        'Delete'
      );
      if (answer !== 'Delete') return;

      let repoRoot: string;
      try {
        repoRoot = await repository.resolveRepositoryRoot();
      } catch {
        void vscode.window.showErrorMessage('Git Graph Explorer: No Git repository found.');
        return;
      }

      if (item.branch.remote) {
        await deleteRemoteBranchFromItem(repository, fetchCoordinator, repoRoot, item.branch.shortName);
      } else {
        await deleteLocalBranchWithConfirm(repository, repoRoot, item.branch.shortName);
      }

      onRepositoryChanged();
    }),
    vscode.commands.registerCommand('repoFlow.branches.deleteFolder', async (item: BranchTreeItem) => {
      if (item?.kind !== 'prefix-folder' || item.contextValue !== 'localBranchFolder') return;

      const containedBranches = (item.containedBranches ?? []).filter((branch) => !branch.remote);
      const branchesToDelete = containedBranches.filter((branch) => !branch.current);
      if (branchesToDelete.length === 0) {
        void vscode.window.showWarningMessage(`No deletable local branches inside '${item.label}'.`);
        return;
      }

      const currentBranch = containedBranches.find((branch) => branch.current);
      const currentNote = currentBranch
        ? ` The checked-out branch '${currentBranch.shortName}' will be kept.`
        : '';
      const noun = branchesToDelete.length === 1 ? 'branch' : 'branches';
      const answer = await vscode.window.showWarningMessage(
        `Delete ${branchesToDelete.length} local ${noun} inside '${item.label}'?${currentNote}`,
        { modal: true },
        'Delete Branches'
      );
      if (answer !== 'Delete Branches') return;

      let repoRoot: string;
      try {
        repoRoot = await repository.resolveRepositoryRoot();
      } catch {
        void vscode.window.showErrorMessage('Git Graph Explorer: No Git repository found.');
        return;
      }

      let deletedCount = 0;
      for (const branch of branchesToDelete) {
        if (await deleteLocalBranchWithConfirm(repository, repoRoot, branch.shortName)) {
          deletedCount++;
        }
      }

      onRepositoryChanged();
      if (deletedCount > 0) {
        const resultNoun = deletedCount === 1 ? 'branch' : 'branches';
        void vscode.window.showInformationMessage(
          `Deleted ${deletedCount} local ${resultNoun} inside '${item.label}'.`
        );
      }
    }),
    vscode.commands.registerCommand('repoFlow.branches.merge', async (item: BranchTreeItem) => {
      if (!item?.branch) return;
      const repoRoot = await repository.resolveRepositoryRoot();

      const short = item.branch.shortName?.trim();
      if (!short) {
        void vscode.window.showErrorMessage('Git Graph Explorer: Invalid branch name.');
        return;
      }

      // Use full ref names to avoid ambiguity and accidental pathspecs.
      const sourceRef = item.branch.remote ? `refs/remotes/${short}` : `refs/heads/${short}`;

      try {
        const preview = await chooseMerge(repository, repoRoot, sourceRef);
        if (!preview) return;
        try { await repository.merge(repoRoot, preview); }
        finally { onRepositoryChanged(); }
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        void vscode.window.showErrorMessage(`Git Graph Explorer: ${msg}`);
        return;
      }
    })
  );
}
