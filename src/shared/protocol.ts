import type { BranchCompareResult, CommitAnalysisMode, CommitAnalysisModelOption, CommitAnalysisResult, CommitDetail, CommitSummary, DiffRequest, GraphFilters, GraphSnapshot, StashEntry, UndoEntry, WorkingTreeFile, WorktreeEntry } from '../core/models';

export interface PullRequestTemplate {
  path: string;
  content: string;
}

export interface GitHubAuth {
  drafts?: Record<string, unknown>;
  connected: boolean;
  accountLabel?: string;
  avatarId?: string;
  connecting?: boolean;
  error?: string;
}

export interface GitHubRemote { current?: string; root: string; remote: string; slug: string }
export interface PullFile { sha: string; previous_filename?: string; filename: string; additions: number; deletions: number; status: string; patch?: string }
export interface PullOptions { reviewers: string[]; assignees: string[]; labels: string[] }
export interface PullStats { checks: string; comments: number; approvals: number; viewed?: number; total?: number }
export type PullState = 'open' | 'closed' | 'merged';
export type MergeMethod = 'merge' | 'squash' | 'rebase';
export interface PullCheck { name: string; state: string; detail: string; url?: string }
export interface PullComment { thread?: number; author: string; body: string; date: string; path?: string }
export interface PullActivity { number: number; comments: boolean; approval: boolean; requested: boolean }
export interface GitHubPull {
  node: string; state: PullState;
  number: number; title: string; author: string; head: string; base: string;
  updated: string; draft: boolean; mine: boolean; review: boolean;
}
export interface GitHubPage {
  request: string; repositories: GitHubRemote[]; selected?: GitHubRemote;
  pulls: GitHubPull[]; more: boolean; error?: string; transient?: boolean; limited?: boolean;
}

export type DiffFile = Pick<PullFile, 'sha' | 'filename' | 'previous_filename' | 'status'>;
export interface ReviewThread {
  id: string; path: string; line: number | null; diffSide: 'LEFT' | 'RIGHT'; isOutdated: boolean;
  comments: { databaseId: number; body: string; author?: { login: string } }[];
}
export interface ReviewProgress { viewed: string[]; threads: ReviewThread[] }
export interface SavedSearch { state: PullState; query: string; filter: number }
export type HubPage = 'Actions' | 'Issues' | 'Notifications' | 'Releases';
export interface HubRow { id: number; title: string; detail: string; status: string; body?: string }
export type PullAction =
  | { action: 'hub'; page: HubPage; version: number; offset: number }
  | { action: 'readiness'; number: number; sha: string; version: number }
  | { action: 'hubTask'; task: 'release' | 'diagnose' | 'cancel' | 'rerun' | 'logs' | 'branch' | 'filters'; id: number; search?: SavedSearch }
  | { action: 'progress'; number: number; head: string }
  | { action: 'viewed'; number: number; head: string; path: string; viewed: boolean }
  | { action: 'auditPull'; number: number; sha: string; baseSha: string; count: number }
  | { action: 'dashboard'; version: number }
  | { action: 'reviewFile'; path: string; patch: string }
  | { action: 'copyPath'; path: string }
  | { action: 'stats'; nodes: string[]; version: string }
  | { action: 'discussion'; number: number; version: number }
  | { action: 'files'; number: number; sha: string; baseSha: string; version: number }
  | { action: 'details'; number: number; version: number }
  | { action: 'checks'; sha: string; version: number }
  | { action: 'audit'; head: string; base: string }
  | { action: 'manage'; number: number; sha: string; task:
      | { kind: 'checkout' }
      | { kind: 'autoMerge'; enable: boolean; method: MergeMethod; base: string }
      | { kind: 'merge'; method: MergeMethod; base: string }
      | { kind: 'review'; event: 'APPROVE' | 'REQUEST_CHANGES'; body: string }
      | { kind: 'comment'; body: string; thread?: number } }
  | { action: 'options' }
  | { action: 'generate'; head: string; base: string; title: string; body: string }
  | { action: 'fileDiff'; base: string; head?: string; file: DiffFile; sequence: DiffFile[]; number?: number; image?: boolean }
  | { action: 'templates' }
  | { action: 'prepare' }
  | { action: 'compare'; head: string; base: string }
  | { action: 'create'; options: PullOptions; head: string; base: string; title: string; body: string; draft: boolean };

export type PullResult =
  | { rows: HubRow[]; more: boolean }
  | { savedSearch: SavedSearch }
  | { readiness: { dependencies?: string[]; decision: string; checks: string; approvals: number; unresolved: number; partial: boolean } }
  | { dashboard: Array<{ repo: GitHubRemote; number: number; title: string; updated: string; mine: boolean; review: boolean }>; unavailable: string[] }
  | { progress: ReviewProgress }
  | { viewed: boolean; path: string }
  | { stats: Record<number, PullStats> }
  | { completed: string }
  | { audit: string }
  | { checks: PullCheck[]; incomplete: boolean }
  | { comments: PullComment[] }
  | { files: PullFile[] }
  | { details: { autoMerge?: boolean; allowAutoMerge?: boolean; baseSha: string; sha: string; head: string; base: string; state: PullState; draft: boolean; mergeable: boolean | null; mergeState: string; methods: MergeMethod[]; title: string; body: string; fileCount: number; commentCount: number } }
  | { options: PullOptions; unavailable: string[] }
  | { suggestion: { title: string; body: string } }
  | { templates: PullRequestTemplate[] }
  | { branches: string[]; base: string }
  | { mergeBase: string; ahead: number; behind: number; files: PullFile[]; commits: string[]; duplicate?: number }
  | { number: number; warning?: string }
  | { error: string; offline?: boolean };

export type WebviewToExtensionMessage =
  | { type: 'localBatch'; payload: { root: string; paths: string[]; staged: boolean } }
  | { type: 'activityDays'; payload: { root: string; request: string } }
  | { type: 'changeStats'; payload: { root: string; request: string } }
  | { type: 'smartCommit'; payload: { root: string; request: string; action: 'history' | 'draft' | 'commit'; message?: string; amend?: boolean } }
  | { type: 'workspaceTool'; payload: { tool: 'focus' | 'exitFocus' | 'bisect' | 'submodules' | 'ignore' | 'quickSwitch' | 'health' | 'checkpoint' | 'multiPick' | 'heatmap' | 'tags' | 'bookmarks' | 'settings' | 'favoriteCommit' | 'stage'; hash?: string; path?: string; staged?: boolean; day?: string; root: string } }
  | { type: 'historyTool'; payload: { repoRoot: string; tool: 'browse' | 'cleanup'; hash?: string } }
  | { type: 'warmCommit'; payload: { repoRoot: string; commitHash: string } }
  | { type: 'saveDraft'; payload: { account: string; key: string; value?: unknown } }
  | { type: 'ready' }
  | { type: 'listCommitAnalysisModels' }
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
  | { type: 'disconnectGitHub' }
  | { type: 'githubCompose'; payload: { request: string; repo: GitHubRemote; input: PullAction } }
  | { type: 'pollReviews'; payload: { root: string } }
  | { type: 'cancelGitHubRead'; payload: { request: string } }
  | { type: 'githubPulls'; payload: { state: PullState; request: string; root: string; remote?: string; pins?: Record<string, number[]>; resolveOnly?: boolean; page: number } }
  | { type: 'githubLink'; payload: { slug: string; number: number; copy: boolean } }
  | { type: 'checkGitHubAuth' }
  | { type: 'signInToGitHub' }
  | { type: 'loadPullRequestTemplates'; payload: { repoRoot: string } }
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
  | { type: 'undoTo'; payload: { repoRoot: string; hash: string; ref: string } };

export type ExtensionToWebviewMessage =
  | { type: 'preferences'; payload: { compact: boolean; prefetch: boolean } }
  | { type: 'activityResult'; payload: { request: string; counts: Record<string, number>; error?: string } }
  | { type: 'changeTotals'; payload: { request: string; summary: string } }
  | { type: 'commitReply'; payload: { request: string; messages?: string[]; suggestion?: string; error?: string } }
  | { type: 'syncing'; payload: boolean }
  | { type: 'fileIconTheme'; payload: { icons: Record<string, string> } }
  | { type: 'readError'; payload: { request: 'compareBranches' | 'loadRebaseReview' | 'selectCommit' | 'loadRebasePlan' | 'loadPullRequestTemplates'; key: string; root: string; message: string } }
  | { type: 'graphError'; payload: { message: string } }
  | { type: 'workingTreeChanged'; payload: Pick<GraphSnapshot, 'repoRoot' | 'localChanges'> }
  | { type: 'graphSnapshot'; payload: GraphSnapshot }
  | { type: 'commitDetail'; payload: CommitDetail }
  | { type: 'rebaseReviewDetail'; payload: { repoRoot: string; detail: CommitDetail } }
  | { type: 'commitAnalysis'; payload: CommitAnalysisResult }
  | { type: 'commitAnalysisError'; payload: { commitHash: string; mode: CommitAnalysisMode; modelSelection: string; message: string } }
  | { type: 'commitModelSelection'; payload: { selection: string } }
  | { type: 'commitAnalysisModels'; payload: { selection: string; options: CommitAnalysisModelOption[] } }
  | { type: 'pullRequestTemplates'; payload: { repoRoot: string; templates: PullRequestTemplate[]; error?: string } }
  | { type: 'pullActivity'; payload: { slug: string; activity: PullActivity[] } }
  | { type: 'resumePolling' }
  | { type: 'reviewCount'; payload: { root: string; count: number } }
  | { type: 'githubAuthStatus'; payload: GitHubAuth }
  | { type: 'reviewThreadChanged'; payload: { slug: string; number: number } }
  | { type: 'githubComposeResult'; payload: { request: string; result: PullResult } }
  | { type: 'githubPage'; payload: GitHubPage }
  | { type: 'revealCommit'; payload: { commitHash: string } }
  | { type: 'busy'; payload: { value: boolean; jobs: { id: number; label: string }[] } }
  | { type: 'notification'; payload: { kind: 'info' | 'error'; message: string } }
  | { type: 'listFailed'; payload: { request: 'listStashes' | 'listWorktrees' | 'listUndoEntries'; message: string } }
  | { type: 'stashList'; payload: { entries: StashEntry[] } }
  | { type: 'worktreeList'; payload: { entries: WorktreeEntry[] } }
  | { type: 'worktreeError'; payload: { message: string; path?: string; canForce?: boolean } }
  | { type: 'branchCompareResult'; payload: BranchCompareResult }
  | { type: 'rebasePlan'; payload: { repoRoot: string; baseRef: string; commits: CommitSummary[]; mergeCommitCount: number; previewFiles: BranchCompareResult['files'] } }
  | { type: 'rebasePreflight'; payload: { repoRoot: string; baseRef: string; planKey: string; conflicts: string[]; conflictCommit?: { hash: string; subject: string }; error?: string } }
  | { type: 'rebaseProgress'; payload: { repoRoot: string; completed: number; total: number; commitHash: string; subject: string; phase: 'applying' | 'review' | 'git-paused' | 'complete' } }
  | { type: 'undoEntries'; payload: { entries: UndoEntry[] } };
