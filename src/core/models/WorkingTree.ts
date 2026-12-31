export interface WorkingTreeFile {
  path: string;
  originalPath?: string;
  indexStatus: string;
  workTreeStatus: string;
  conflicted: boolean;
}

export interface RebaseBackup { ref: string; subject: string; branch: string; createdAt: string; }
export interface RebaseCommitInProgress { hash: string; subject: string; }

export type RepoSpecialState =
  | 'merging'
  | 'rebasing'
  | 'cherry-picking'
  | 'reverting'
  | 'bisecting'
  | 'detached';

export interface WorkingTreeStatus {
  currentBranch?: string;
  /** Upstream tracking branch (e.g. "origin/main"), if configured. */
  upstream?: string;
  ahead: number;
  behind: number;
  staged: WorkingTreeFile[];
  unstaged: WorkingTreeFile[];
  conflicted: WorkingTreeFile[];
  /** Non-null when the repo is in a special in-progress state. */
  specialState?: RepoSpecialState;
  /** Commit currently being replayed or amended during a rebase. */
  operationCommit?: RebaseCommitInProgress;
  /** ISO timestamp from FETCH_HEAD mtime — when the last `git fetch` ran. */
  lastFetchAt?: string;
  /** Local snapshots saved before rebasing or restoring history. */
  rebaseBackups: RebaseBackup[];
}
