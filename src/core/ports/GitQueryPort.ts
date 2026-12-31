import type {
  BlameEntry,
  BranchSummary,
  ConflictFileContext,
  CommitDetail,
  CommitStats,
  GraphFilters,
  GraphSnapshot,
  RepoGitConfig,
  StashEntry,
  WorkingTreeStatus,
  WorktreeEntry,
} from '../models';

export interface GitQueryPort {
  clearTransientCaches(): void;
  releaseHistory(): void;
  getRepositoryRoots(): Promise<string[]>;
  resolveRepositoryRoot(preferredPath?: string): Promise<string>;
  setSelectedRepositoryRoot(repoRoot: string): Promise<void>;
  getGraph(filters: GraphFilters, signal?: AbortSignal): Promise<GraphSnapshot>;
  getCommitDetail(repoRoot: string, commitHash: string, signal?: AbortSignal): Promise<CommitDetail>;
  getCommitPatch(repoRoot: string, commitHash: string): Promise<string>;
  getBranches(repoRoot: string): Promise<BranchSummary[]>;
  getLocalChanges(repoRoot: string): Promise<WorkingTreeStatus>;
  getConflictFileContext(repoRoot: string, filePath: string): Promise<ConflictFileContext>;
  getConflictFileContexts(repoRoot: string, filePaths: string[]): Promise<ConflictFileContext[]>;
  readBlobContent(repoRoot: string, ref: string, path: string): Promise<string>;
  getRepoConfig(repoRoot: string): Promise<RepoGitConfig>;
  listStashes(repoRoot: string): Promise<StashEntry[]>;
  getBlame(repoRoot: string, relativeFilePath: string, startLine?: number): Promise<BlameEntry[]>;
  getCommitStats(repoRoot: string, commitHash: string): Promise<CommitStats>;
  resolveHeadHash(repoRoot: string): Promise<string>;
  listWorktrees(repoRoot: string): Promise<WorktreeEntry[]>;
}
