import type { BranchCompareResult, CommitAnalysisMode, CommitAnalysisModelOption, CommitAnalysisResult, CommitDetail, CommitSummary, DiffRequest, GraphFilters, GraphSnapshot, StashEntry, UndoEntry, WorkingTreeFile, WorktreeEntry } from '../core/models';

export interface PullRequestTemplate {
  path: string;
  content: string;
}

export type WebviewToExtensionMessage =
  | { type: 'ready' }
  | { type: 'setCommitAnalysisModelSelection'; payload: { selection: string } }
  | { type: 'loadMore'; payload: { limit: number } }
  | { type: 'applyFilters'; payload: Partial<GraphFilters> }
  | { type: 'selectCommit'; payload: { repoRoot: string; commitHash: string } }
  | { type: 'loadRebaseReview'; payload: { repoRoot: string; commitHash: string } }
  | { type: 'analyzeCommit'; payload: { repoRoot: string; commitHash: string; mode: CommitAnalysisMode } }
  | { type: 'copyCommitAnalysis'; payload: { content: string } }
  | { type: 'insertCommitAnalysisNote'; payload: { commitHash: string; subject: string; mode: CommitAnalysisMode; content: string } }
  | { type: 'openDiff'; payload: DiffRequest }
  | { type: 'createBranchPrompt'; payload: { repoRoot: string; fromRef?: string } }
  | { type: 'deleteBranch'; payload: { repoRoot: string; branchName: string } }
  | { type: 'checkoutCommit'; payload: { repoRoot: string; commitHash: string } }
  | { type: 'cherryPick'; payload: { repoRoot: string; commitHash: string } }
  | { type: 'revertCommit'; payload: { repoRoot: string; commitHash: string } }
  | { type: 'dropCommit'; payload: { repoRoot: string; commitHash: string } }
  | { type: 'mergeCommit'; payload: { repoRoot: string; commitHash: string } }
  | { type: 'rebaseOnCommit'; payload: { repoRoot: string; commitHash: string } }
  | { type: 'loadRebasePlan'; payload: { repoRoot: string; baseRef: string } }
  | { type: 'startRebasePlan'; payload: { repoRoot: string; baseRef: string; plan: Array<{ hash: string; action: 'pick' | 'squash' | 'fixup' | 'reword' | 'edit' | 'drop' | 'merge'; message?: string }> } }
  | { type: 'preflightRebasePlan'; payload: { repoRoot: string; baseRef: string; plan: Array<{ hash: string; action: 'pick' | 'squash' | 'fixup' | 'reword' | 'edit' | 'drop' | 'merge'; message?: string }> } }
  | { type: 'restoreRebaseBackup'; payload: { repoRoot: string; backupRef?: string } }
  | { type: 'deleteRebaseBackup'; payload: { repoRoot: string; backupRef: string } }
  | { type: 'resetToCommit'; payload: { repoRoot: string; commitHash: string } }
  | { type: 'copyHash'; payload: { hash: string } }
  | { type: 'copySubject'; payload: { subject: string } }
  | { type: 'openInTerminal'; payload: { repoRoot: string; commitHash: string } }
  | { type: 'openRepoTerminal'; payload: { repoRoot: string } }
  | { type: 'stageFile'; payload: { repoRoot: string; file: WorkingTreeFile } }
  | { type: 'unstageFile'; payload: { repoRoot: string; file: WorkingTreeFile } }
  | { type: 'discardFile'; payload: { repoRoot: string; file: WorkingTreeFile } }
  | { type: 'stageAllFiles'; payload: { repoRoot: string } }
  | { type: 'unstageAllFiles'; payload: { repoRoot: string } }
  | { type: 'discardAllFiles'; payload: { repoRoot: string } }
  | { type: 'commitChangesPrompt'; payload: { repoRoot: string } }
  | { type: 'setGitUserName'; payload: { repoRoot: string; name: string } }
  | { type: 'setGitUserEmail'; payload: { repoRoot: string; email: string } }
  | { type: 'setGitHooksPath'; payload: { repoRoot: string; hooksPath: string } }
  | { type: 'openHooksFolder'; payload: { repoRoot: string; hooksPath: string } }
  | { type: 'openHookScript'; payload: { repoRoot: string; hooksPath: string; hookName: string } }
  | { type: 'setRemoteUrl'; payload: { repoRoot: string; remoteName: string; url: string } }
  | { type: 'loadPullRequestTemplates'; payload: { repoRoot: string } }
  | { type: 'openPullRequest'; payload: { repoRoot: string; sourceBranch: string; targetBranch: string; title: string; description: string } }
  | { type: 'listStashes'; payload: { repoRoot: string } }
  | { type: 'stashChanges'; payload: { repoRoot: string; message?: string; includeUntracked: boolean; paths?: string[] } }
  | { type: 'previewStash'; payload: { repoRoot: string; ref: string } }
  | { type: 'applyStash'; payload: { repoRoot: string; ref: string; paths?: string[] } }
  | { type: 'popStash'; payload: { repoRoot: string; ref: string; paths?: string[] } }
  | { type: 'dropStash'; payload: { repoRoot: string; ref: string } }
  | { type: 'listWorktrees'; payload: { repoRoot: string } }
  | { type: 'addWorktree'; payload: { repoRoot: string; branch: string; createNew: boolean; worktreePath: string } }
  | { type: 'addWorktreeAtCommit'; payload: { repoRoot: string; worktreePath: string; commitHash: string } }
  | { type: 'removeWorktree'; payload: { repoRoot: string; path: string; force: boolean } }
  | { type: 'openWorktreeInWindow'; payload: { repoRoot: string; path: string } }
  | { type: 'revealWorktreeInOs'; payload: { repoRoot: string; path: string } }
  | { type: 'copyWorktreePath'; payload: { repoRoot: string; path: string } }
  | { type: 'lockWorktree'; payload: { repoRoot: string; path: string } }
  | { type: 'unlockWorktree'; payload: { repoRoot: string; path: string } }
  | { type: 'moveWorktree'; payload: { repoRoot: string; path: string; newPath: string } }
  | { type: 'continueOperation'; payload: { repoRoot: string; state: string } }
  | { type: 'skipOperation'; payload: { repoRoot: string } }
  | { type: 'abortOperation'; payload: { repoRoot: string; state: string } }
  | { type: 'pullRepo'; payload: { repoRoot: string } }
  | { type: 'pushRepo'; payload: { repoRoot: string } }
  | { type: 'pushWithLeaseRepo'; payload: { repoRoot: string } }
  | { type: 'fetchRepo'; payload: { repoRoot: string } }
  | { type: 'openFile'; payload: { repoRoot: string; filePath: string } }
  | { type: 'compareBranches'; payload: { repoRoot: string; baseRef: string; targetRef: string } }
  | { type: 'listUndoEntries'; payload: { repoRoot: string } }
  | { type: 'undoTo'; payload: { repoRoot: string; ref: string } };

export type ExtensionToWebviewMessage =
  | { type: 'fileIconTheme'; payload: { icons: Record<string, string> } }
  | { type: 'graphSnapshot'; payload: GraphSnapshot }
  | { type: 'commitDetail'; payload: CommitDetail }
  | { type: 'rebaseReviewDetail'; payload: { repoRoot: string; detail: CommitDetail } }
  | { type: 'commitAnalysis'; payload: CommitAnalysisResult }
  | { type: 'commitAnalysisError'; payload: { commitHash: string; mode: CommitAnalysisMode; modelSelection: string; message: string } }
  | { type: 'commitAnalysisModels'; payload: { selection: string; options: CommitAnalysisModelOption[] } }
  | { type: 'pullRequestTemplates'; payload: { repoRoot: string; templates: PullRequestTemplate[]; error?: string } }
  | { type: 'revealCommit'; payload: { commitHash: string } }
  | { type: 'busy'; payload: { value: boolean; label?: string } }
  | { type: 'notification'; payload: { kind: 'info' | 'error'; message: string } }
  | { type: 'stashList'; payload: { entries: StashEntry[] } }
  | { type: 'worktreeList'; payload: { entries: WorktreeEntry[] } }
  | { type: 'worktreeError'; payload: { message: string; path?: string; canForce?: boolean } }
  | { type: 'branchCompareResult'; payload: BranchCompareResult }
  | { type: 'rebasePlan'; payload: { repoRoot: string; baseRef: string; commits: CommitSummary[]; mergeCommitCount: number; previewFiles: BranchCompareResult['files'] } }
  | { type: 'rebasePreflight'; payload: { repoRoot: string; baseRef: string; planKey: string; conflicts: string[]; conflictCommit?: { hash: string; subject: string }; error?: string } }
  | { type: 'rebaseProgress'; payload: { repoRoot: string; completed: number; total: number; commitHash: string; subject: string; phase: 'applying' | 'review' | 'git-paused' | 'complete' } }
  | { type: 'undoEntries'; payload: { entries: UndoEntry[] } };
