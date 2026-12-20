import type { BranchCompareResult, CommitSummary, RebaseBackup } from '../models';

export interface GitBranchPort {
  createBranch(repoRoot: string, name: string, fromRef?: string): Promise<void>;
  deleteBranch(repoRoot: string, name: string, force?: boolean): Promise<void>;
  deleteRemoteBranch(repoRoot: string, remote: string, name: string): Promise<void>;
  checkout(repoRoot: string, ref: string): Promise<void>;
  merge(repoRoot: string, sourceBranch: string): Promise<void>;
  rebase(repoRoot: string, onto: string): Promise<void>;
  getRebaseCommits(repoRoot: string, onto: string): Promise<{ commits: CommitSummary[]; mergeCommitCount: number; previewFiles: BranchCompareResult['files'] }>;
  rebaseWithPlan(repoRoot: string, onto: string, plan: Array<{ hash: string; action: 'pick' | 'squash' | 'fixup' | 'reword' | 'edit' | 'drop' | 'merge'; message?: string }>, onProgress?: (progress: { completed: number; total: number; commitHash: string; subject: string }) => void, options?: { createBackup?: boolean }): Promise<string>;
  restoreRebaseBackup(repoRoot: string, backupRef: string): Promise<void>;
  deleteRebaseBackup(repoRoot: string, backupRef: string): Promise<void>;
  preflightRebasePlan(repoRoot: string, onto: string, plan: Array<{ hash: string; action: 'pick' | 'squash' | 'fixup' | 'reword' | 'edit' | 'drop' | 'merge'; message?: string }>): Promise<{ conflicts: string[]; conflictCommit?: { hash: string; subject: string } }>;
  listRebaseBackups(repoRoot: string): Promise<RebaseBackup[]>;
}
