import * as vscode from 'vscode';
import { DUPLICATE_FETCH_WINDOW_MS, type GitFetchCoordinator } from '../../application/fetch/GitFetchCoordinator';
import type { GitRepository } from '../../core/ports/GitRepository';
import type { GitGraphViewProvider } from '../webview/GitGraphViewProvider';

// ─────────────────────────────────────────────
// UI helpers
// ─────────────────────────────────────────────

interface RepoActionItem extends vscode.QuickPickItem { action: string; }
type RunAction = (repoRoot: string) => Promise<void>;

const SPECIAL_LABEL: Record<string, string> = {
  merging: 'MERGING',
  rebasing: 'REBASING',
  'cherry-picking': 'CHERRY-PICKING',
  reverting: 'REVERTING',
  bisecting: 'BISECTING'
};

async function pickRepoAction(
  repository: GitRepository,
  fetchCoordinator: GitFetchCoordinator,
  graphViewProvider: GitGraphViewProvider,
  onRepositoryChanged: (scope?: 'local' | 'refs') => void
): Promise<void> {
  const repoRoot = await repository.resolveRepositoryRoot();
  const status = await repository.getLocalChanges(repoRoot);
  const branch = status.currentBranch ?? 'HEAD';

  const items: RepoActionItem[] = [];

  if (status.specialState && status.specialState !== 'detached') {
    const label = SPECIAL_LABEL[status.specialState] ?? status.specialState.toUpperCase();
    items.push(
      { label: `$(play) Continue ${label}`, description: '', action: 'continue' },
      ...(status.specialState === 'rebasing'
        ? [{ label: '$(debug-step-over) Skip Commit', description: '', action: 'skip' } as RepoActionItem]
        : []),
      { label: `$(stop) Abort ${label}`, description: '', action: 'abort' },
      { label: '', kind: vscode.QuickPickItemKind.Separator, description: '', action: '' }
    );
  }

  if (status.behind > 0) {
    items.push({ label: `$(arrow-down) Pull  (${status.behind} behind ${status.upstream ?? 'upstream'})`, description: '', action: 'pull' });
  }
  if (status.ahead > 0) {
    items.push({ label: `$(arrow-up) Push  (${status.ahead} ahead of ${status.upstream ?? 'upstream'})`, description: '', action: 'push' });
  }
  items.push(
    { label: '$(sync) Fetch', description: 'Update remote refs', action: 'fetch' },
    { label: '$(git-branch) Open Graph', description: '', action: 'openGraph' },
    { label: '', kind: vscode.QuickPickItemKind.Separator, description: '', action: '' },
    { label: '$(git-branch) Create Branch...', description: '', action: 'createBranch' },
    { label: '$(git-compare) Compare Branches...', description: '', action: 'compareBranches' },
    { label: '', kind: vscode.QuickPickItemKind.Separator, description: '', action: '' },
    { label: '$(history) Undo Last Operation...', description: '', action: 'undoLastOperation' }
  );

  const choice = await vscode.window.showQuickPick(items, {
    title: `Git Graph Explorer — ${branch}`,
    placeHolder: 'Select an action'
  });

  if (!choice?.action) return;

  // Capture once so TypeScript narrows the type through the closures below.
  const specialState = status.specialState;

  const runAndRefresh = async (fn: RunAction): Promise<void> => {
    await fn(repoRoot);
    onRepositoryChanged();
  };

  const actions: Record<string, () => Promise<void>> = {
    continue: specialState ? () => runAndRefresh((r) => repository.continueOperation(r, specialState)) : async () => { /* noop */ },
    skip: () => runAndRefresh((r) => repository.skipRebaseOperation(r)),
    abort: specialState ? () => runAndRefresh((r) => repository.abortOperation(r, specialState)) : async () => { /* noop */ },
    pull: () => runAndRefresh((r) => repository.pull(r)),
    push: () => runAndRefresh((r) => repository.push(r)),
    fetch: async () => {
      const result = await fetchCoordinator.fetch(repoRoot, {
        reason: 'repo-actions-fetch', minimumIntervalMs: DUPLICATE_FETCH_WINDOW_MS
      });
      onRepositoryChanged(result.status === 'fetched' ? 'refs' : 'local');
    },
    compareBranches: async () => pickCompareBranches(repository),
    undoLastOperation: async () => pickUndoOperation(repository, onRepositoryChanged),
    openGraph: async () => { await graphViewProvider.openOrReveal(); },
    createBranch: async () => vscode.commands.executeCommand('repoFlow.createBranch'),
  };

  await actions[choice.action]?.();
}

async function pickCreateBranch(
  repository: GitRepository,
  onRepositoryChanged: (scope?: 'local' | 'refs') => void
): Promise<void> {
  const repoRoot = await repository.resolveRepositoryRoot();

  const branches = await repository.getBranches(repoRoot);
  const localBranches = branches.filter((b) => !b.remote);
  const remoteBranches = branches.filter((b) => b.remote);
  const currentBranch = localBranches.find((b) => b.current);

  const branchItems = [
    { label: 'Local', kind: vscode.QuickPickItemKind.Separator, description: undefined },
    ...localBranches.map((b) => ({
      label: b.shortName,
      description: b.current ? '(current)' : undefined,
      kind: vscode.QuickPickItemKind.Default as number
    })),
    { label: 'Remote', kind: vscode.QuickPickItemKind.Separator, description: undefined },
    ...remoteBranches.map((b) => ({
      label: b.shortName,
      description: undefined as string | undefined,
      kind: vscode.QuickPickItemKind.Default as number
    }))
  ];

  const fromBranch = await vscode.window.showQuickPick(branchItems, {
    title: 'Select Source Branch',
    placeHolder: currentBranch ? `Current: ${currentBranch.shortName}` : 'Choose the branch to create from',
    ignoreFocusOut: true
  });
  if (!fromBranch) return;

  const branchType = await vscode.window.showQuickPick([
    { label: 'Feature', description: 'feature/' },
    { label: 'Hotfix', description: 'hotfix/' },
    { label: 'Bugfix', description: 'bugfix/' },
    { label: 'Release', description: 'release/' },
    { label: 'Custom', description: '' }
  ], {
    title: 'Select Branch Type',
    placeHolder: 'Choose a branch type',
    ignoreFocusOut: true
  });
  if (!branchType) return;

  const name = await vscode.window.showInputBox({
    title: 'Create Branch',
    prompt: `Enter branch name (prefix: ${branchType.description}, from: ${fromBranch.label})`,
    ignoreFocusOut: true
  });
  if (!name) return;

  await repository.createBranch(repoRoot, `${branchType.description}${name.trim()}`, fromBranch.label);
  onRepositoryChanged();
}

async function pickCompareBranches(repository: GitRepository): Promise<void> {
  const repoRoot = await repository.resolveRepositoryRoot();
  const branches = await repository.getBranches(repoRoot);
  const localBranches = branches.filter((branch) => !branch.remote);

  const base = await vscode.window.showQuickPick(
    localBranches.map((branch) => ({ label: branch.shortName, description: branch.current ? '(current)' : '' })),
    { title: 'Compare Branches', placeHolder: 'Select base branch' }
  );
  if (!base) return;

  const target = await vscode.window.showQuickPick(
    localBranches
      .filter((branch) => branch.shortName !== base.label)
      .map((branch) => ({ label: branch.shortName, description: branch.current ? '(current)' : '' })),
    { title: 'Compare Branches', placeHolder: 'Select target branch' }
  );
  if (!target) return;

  const result = await repository.compareBranches(repoRoot, base.label, target.label);
  const summary = `${target.label} is ${result.ahead} ahead / ${result.behind} behind ${base.label}. Changed files: ${result.files.length}.`;
  void vscode.window.showInformationMessage(`Git Graph Explorer: ${summary}`);
}

async function pickUndoOperation(repository: GitRepository, onRepositoryChanged: (scope?: 'local' | 'refs') => void): Promise<void> {
  const repoRoot = await repository.resolveRepositoryRoot();
  const entries = await repository.listUndoEntries(repoRoot);
  if (entries.length === 0) {
    void vscode.window.showInformationMessage('Git Graph Explorer: No undo entries available in reflog.');
    return;
  }

  const selection = await vscode.window.showQuickPick(
    entries.map((entry) => ({
      label: `${entry.ref} · ${entry.shortHash}`,
      description: entry.message,
      detail: new Date(entry.date).toLocaleString(),
      hash: entry.hash, ref: entry.ref
    })),
    { title: 'Undo Last Operation', placeHolder: 'Select a reflog entry to reset to' }
  );
  if (!selection) return;

  const confirmed = await vscode.window.showWarningMessage(
    `Undo to ${selection.ref}? This performs a hard reset and can discard uncommitted changes.`,
    { modal: true },
    'Undo'
  );
  if (confirmed !== 'Undo') return;

  if (!(await repository.listUndoEntries(repoRoot)).some(entry => entry.ref === selection.ref && entry.hash === selection.hash)) {
    void vscode.window.showWarningMessage('History changed. Select the operation again.');
    return;
  }
  await repository.undoTo(repoRoot, selection.hash);
  onRepositoryChanged();
}

// ─────────────────────────────────────────────
// Registration
// ─────────────────────────────────────────────

export function registerRepoCommands(
  repository: GitRepository,
  fetchCoordinator: GitFetchCoordinator,
  graphViewProvider: GitGraphViewProvider,
  onRepositoryChanged: (scope?: 'local' | 'refs') => void,
  subscriptions: vscode.ExtensionContext['subscriptions']
): void {
  subscriptions.push(
    vscode.commands.registerCommand('repoFlow.openView', () => {
      void graphViewProvider.openOrReveal().catch((error: unknown) => {
        const msg = error instanceof Error ? error.message : String(error);
        void vscode.window.showErrorMessage(`Git Graph Explorer: ${msg}`);
      });
    }),
    vscode.commands.registerCommand('repoFlow.showRepoActions', async () => {
      try {
        await pickRepoAction(repository, fetchCoordinator, graphViewProvider, onRepositoryChanged);
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        void vscode.window.showErrorMessage(`Git Graph Explorer: ${msg}`);
      }
    }),
    vscode.commands.registerCommand('repoFlow.refresh', async () => {
      onRepositoryChanged();
    }),
    vscode.commands.registerCommand('repoFlow.fetch', async () => {
      const repoRoot = await repository.resolveRepositoryRoot();
      const result = await fetchCoordinator.fetch(repoRoot, {
        reason: 'command-palette-fetch',
        minimumIntervalMs: DUPLICATE_FETCH_WINDOW_MS
      });
      onRepositoryChanged(result.status === 'fetched' ? 'refs' : 'local');
    }),
    vscode.commands.registerCommand('repoFlow.pull', async () => {
      const repoRoot = await repository.resolveRepositoryRoot();
      await repository.pull(repoRoot);
      onRepositoryChanged();
    }),
    vscode.commands.registerCommand('repoFlow.push', async () => {
      const repoRoot = await repository.resolveRepositoryRoot();
      await repository.push(repoRoot);
      onRepositoryChanged('refs');
    }),
    vscode.commands.registerCommand('repoFlow.createBranch', async () => {
      try {
        await pickCreateBranch(repository, onRepositoryChanged);
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        void vscode.window.showErrorMessage(`Git Graph Explorer: ${msg}`);
      }
    }),
    vscode.commands.registerCommand('repoFlow.compareBranches', async () => {
      try {
        await pickCompareBranches(repository);
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        void vscode.window.showErrorMessage(`Git Graph Explorer: ${msg}`);
      }
    }),
    vscode.commands.registerCommand('repoFlow.undoLastOperation', async () => {
      try {
        await pickUndoOperation(repository, onRepositoryChanged);
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        void vscode.window.showErrorMessage(`Git Graph Explorer: ${msg}`);
      }
    }),
    vscode.commands.registerCommand('repoFlow.commitChanges', async () => {
      try {
        const repoRoot = await repository.resolveRepositoryRoot();
        const message = await vscode.window.showInputBox({
          title: 'Commit Changes',
          prompt: 'Commit message',
          ignoreFocusOut: true
        });
        if (!message) return;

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
        await repository.commit(repoRoot, message.trim(), amend);
        onRepositoryChanged();
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        void vscode.window.showErrorMessage(`Git Graph Explorer: ${msg}`);
      }
    }),
    // Internal command — invoked from blame hover command URI
    vscode.commands.registerCommand('repoFlow.revealCommit', (commitHash: string) => {
      void graphViewProvider.openAndRevealCommit(commitHash).catch((error: unknown) => {
        const msg = error instanceof Error ? error.message : String(error);
        void vscode.window.showErrorMessage(`Git Graph Explorer: ${msg}`);
      });
    })
  );
}
