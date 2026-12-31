import { focusedLogArgs } from './FocusedHistory';
import { previewMerge, verifyMerge } from './MergePreview';
import type { MergePreview } from '../../core/models/MergePreview';
import { assertSafeRelativeGitPath } from '../../shared/gitInputValidation';
import { exclusiveWrite } from './GitWrites';
import { protectedBranch, sensitiveFiles } from './WorkflowSafety';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { randomUUID } from 'node:crypto';
import * as vscode from 'vscode';
import { GraphLayout } from '../../application/graph/buildGraphRows';
import { validateRebasePlan } from '../../core/RebasePlanValidation';
import type {
  BlameEntry,
  BranchCompareResult,
  BranchSummary,
  CommitDetail,
  CommitSummary,
  CommitStats,
  ConflictFileContext,
  DiffRequest,
  GraphFilters,
  GraphSnapshot,
  RepoGitConfig,
  RepoSpecialState,
  StashEntry,
  StashFile,
  UndoEntry,
  WorkingTreeStatus,
  WorktreeEntry
} from '../../core/models';
import type { GitRepository } from '../../core/ports/GitRepository';
import type { RebasePlanProgress } from '../../core/ports/GitBranchPort';
import { EMPTY_TREE } from '../../shared/constants';
import { SharedGitReads } from './SharedGitReads';
import { fetchChanged, GitCommandRunner, type GitRunOptions } from './GitCommandRunner';
import { createRebaseSequenceEditor, preflightRebasePlan as runRebasePreflight } from './RebaseSequenceEditor';
import {
  escapePathSpec,
  parseCompareCommits,
  parseNameStatusAndNumstat,
  parseStashFiles,
  parseStashList,
  parseUndoEntries
} from './GitOperationParsers';
import {
  parseBlameOutput,
  parseBranchList,
  parseCommitDetailHeader,
  parseCommitFiles,
  parseCommitLog,
  parseNumstatStats,
  parseWorkingTreeStatus,
  parseWorktreeList,
  parseWorktreeStatusV2
} from './GitParsers';

const HASH_SEARCH_PATTERN = /^[0-9a-f]{4,40}$/i;

interface GitApiRepository {
  rootUri: vscode.Uri;
}

interface GitExtensionApi {
  repositories: GitApiRepository[];
}

interface GitExtensionExports {
  getAPI(version: 1): GitExtensionApi;
}

interface PlannedRebaseSession {
  controlPath: string;
  phase: RebasePlanProgress['phase'];
  abortRequested: boolean;
  skipRequested: boolean;
  lastProgress?: Omit<RebasePlanProgress, 'phase'>;
  onProgress: (progress: RebasePlanProgress) => void;
  resolveAction?: (action: 'continue' | 'skip' | 'abort') => void;
}

class RebaseAbortedError extends Error {
  public constructor() {
    super('Rebase aborted.');
    this.name = 'RebaseAbortedError';
  }
}

export class GitCliRepository implements GitRepository {
  private readonly graphCache = new SharedGitReads<GraphSnapshot>(3000, 4);
  private layout = new GraphLayout();
  private readonly branches = new SharedGitReads<BranchSummary[]>();
  private readonly statuses = new SharedGitReads<WorkingTreeStatus>();
  private readonly details = new SharedGitReads<CommitDetail>(15000);
  private readonly gitRunner: GitCommandRunner;
  private readonly plannedRebases = new Map<string, PlannedRebaseSession>();
  private selectedRepoRoot?: string;

  public constructor(
    private readonly output: vscode.OutputChannel,
    private readonly openDiffHandler: (request: DiffRequest) => Promise<void>
  ) {
    this.gitRunner = new GitCommandRunner(output);
  }

  public releaseHistory(): void {
    this.layout = new GraphLayout();
    this.graphCache.clear();
    this.details.clear();
  }

  public clearTransientCaches(): void {
    this.clearGraphCaches();
  }

  private clearGraphCaches(): void {
    this.details.clear();
    this.branches.clear();
    this.statuses.clear();
    this.graphCache.clear();
  }

  public get activeRoot() { return this.selectedRepoRoot; }

  public async getRepositoryRoots(): Promise<string[]> {
    const candidates = new Set<string>();
    const gitExtension = vscode.extensions.getExtension<GitExtensionExports>('vscode.git');

    if (gitExtension) {
      const exports = gitExtension.isActive ? gitExtension.exports : await gitExtension.activate();
      for (const repository of exports.getAPI(1).repositories) {
        candidates.add(repository.rootUri.fsPath);
      }
    }

    for (const workspaceFolder of vscode.workspace.workspaceFolders ?? []) {
      candidates.add(workspaceFolder.uri.fsPath);
    }

    const roots = new Map<string, string>();
    for (const candidate of candidates) {
      try {
        const root = (await this.runGit(candidate, ['rev-parse', '--show-toplevel'])).trim();
        const key = process.platform === 'win32' ? root.toLowerCase() : root;
        roots.set(key, root);
      } catch {
        continue;
      }
    }

    return [...roots.values()];
  }

  public async resolveRepositoryRoot(preferredPath?: string): Promise<string> {
    const candidates = new Set<string>();

    if (preferredPath) {
      candidates.add(preferredPath);
    }

    if (this.selectedRepoRoot) {
      candidates.add(this.selectedRepoRoot);
    }

    for (const candidate of candidates) {
      try {
        const output = await this.runGit(candidate, ['rev-parse', '--show-toplevel']);
        return output.trim();
      } catch {
        continue;
      }
    }

    const [fallback] = await this.getRepositoryRoots();
    if (fallback) return fallback;
    throw new Error('No Git repository found in the current workspace.');
  }

  public async setSelectedRepositoryRoot(repoRoot: string): Promise<void> {
    this.selectedRepoRoot = await this.resolveRepositoryRoot(repoRoot);
  }

  public async getGraph(filters: GraphFilters, signal?: AbortSignal): Promise<GraphSnapshot> {
    const repoRoot = await this.resolveRepositoryRoot();
    signal?.throwIfAborted();
    const cacheKey = JSON.stringify({ repoRoot, filters });
    return this.graphCache.get(cacheKey, shared => this.loadGraphSnapshot(repoRoot, filters, shared), signal);
  }

  private async loadGraphSnapshot(repoRoot: string, filters: GraphFilters, signal: AbortSignal): Promise<GraphSnapshot> {
    const branchesPromise = this.getBranches(repoRoot);
    const localChangesPromise = this.getLocalChanges(repoRoot);
    const search = filters.search?.trim();
    const isHashSearch = search ? HASH_SEARCH_PATTERN.test(search) : false;

    const logArgs = [
      'log',
      '--date=iso-strict',
      '--decorate=full',
      '--topo-order',
      `--max-count=${Math.max(filters.limit + 1, 201)}`,
      '--format=%H%x1f%P%x1f%an%x1f%ae%x1f%ad%x1f%s%x1f%D%x1e'
    ];

    if (filters.author) {
      logArgs.push(`--author=${filters.author}`);
    }

    if (search && !isHashSearch) {
      logArgs.push(`--grep=${search}`, '--regexp-ignore-case');
    }

    const readHistory = (focus?: BranchSummary) => {
      if (focus) {
        return this.runGit(repoRoot, focusedLogArgs(logArgs, focus.targetHash), { signal });
      }
      if (filters.focusRef) filters = { ...filters, focusRef: undefined };
      logArgs.push('--branches', '--tags');
      if (filters.includeRemotes) logArgs.push('--remotes');
      return isHashSearch ? this.getHashSearchLog(repoRoot, search ?? '', logArgs, signal) : this.runGit(repoRoot, logArgs, { signal });
    };
    const history = filters.focusRef
      ? branchesPromise.then(branches => readHistory(branches.find(branch => branch.name === filters.focusRef)))
      : readHistory();

    const [rawLog, branches, localChanges, repoConfig, rawWorktrees] = await Promise.all([
      history,
      branchesPromise,
      localChangesPromise,
      this.getRepoConfig(repoRoot),
      this.runGit(repoRoot, ['worktree', 'list', '--porcelain'], { signal }).catch(() => '')
    ]);

    signal?.throwIfAborted();
    const worktreeHeads = parseWorktreeList(rawWorktrees)
      .filter((w) => !w.isMain)
      .map((w) => w.head);

    const authorSearch = filters.author?.trim().toLowerCase();
    const filteredCommits = parseCommitLog(rawLog, this.hasDirtyChanges(localChanges)).filter((commit) => {
      if (isHashSearch && authorSearch) {
        const authorMatches =
          commit.authorName.toLowerCase().includes(authorSearch) ||
          commit.authorEmail.toLowerCase().includes(authorSearch);
        if (!authorMatches) {
          return false;
        }
      }

      if (!search) {
        return true;
      }

      const normalizedSearch = search.toLowerCase();
      return (
        commit.hash.toLowerCase().includes(normalizedSearch) ||
        commit.subject.toLowerCase().includes(normalizedSearch) ||
        commit.authorName.toLowerCase().includes(normalizedSearch)
      );
    });

    const hasMore = filteredCommits.length > filters.limit;
    const slicedCommits = filteredCommits.slice(0, filters.limit);
    const graph = filters.focusRef ? {
      maxLane: 0,
      rows: slicedCommits.map((commit, row) => ({
        commit, row, lane: 0,
        connections: commit.parentHashes.slice(0, 1).map(parentHash => ({ parentHash, lane: 0 }))
      }))
    } : this.layout.update(slicedCommits);

    const snapshot: GraphSnapshot = {
      repoRoot,
      generatedAt: new Date().toISOString(),
      rows: graph.rows,
      branches,
      localChanges,
      filters,
      hasMore,
      maxLane: graph.maxLane,
      repoConfig,
      worktreeHeads
    };

    return snapshot;
  }

  public getCommitDetail(repoRoot: string, commitHash: string, signal?: AbortSignal): Promise<CommitDetail> {
    return this.details.get(JSON.stringify([repoRoot, commitHash]), shared => this.readDetail(repoRoot, commitHash, shared), signal);
  }

  private async readDetail(repoRoot: string, commitHash: string, signal: AbortSignal): Promise<CommitDetail> {
    const [headerRaw, numstatRaw, nameStatusRaw, localChanges] = await Promise.all([
      this.runGit(repoRoot, [
        'show',
        '--no-patch',
        '--date=iso-strict',
        '--format=%H%x1f%P%x1f%an%x1f%ae%x1f%ad%x1f%s%x1f%b%x1f%D',
        commitHash
      ], { signal }),
      this.runGit(repoRoot, ['show', '--format=', '--numstat', '--find-renames', '--find-copies', '--root', commitHash], { signal }),
      this.runGit(repoRoot, ['show', '--format=', '--name-status', '--find-renames', '--find-copies', '--root', commitHash], { signal }),
      this.getLocalChanges(repoRoot)
    ]);

    const detail = parseCommitDetailHeader(headerRaw, this.hasDirtyChanges(localChanges));
    detail.files = parseCommitFiles(numstatRaw, nameStatusRaw);
    detail.stats = detail.files.reduce(
      (accumulator, file) => ({
        additions: accumulator.additions + file.additions,
        deletions: accumulator.deletions + file.deletions,
        filesChanged: accumulator.filesChanged + 1
      }),
      {
        additions: 0,
        deletions: 0,
        filesChanged: 0
      }
    );

    return detail;
  }

  public async getCommitPatch(repoRoot: string, commitHash: string): Promise<string> {
    return this.runGit(repoRoot, [
      'show',
      '--format=',
      '--find-renames',
      '--find-copies',
      '--root',
      '--unified=3',
      commitHash
    ]);
  }

  public async getBranches(repoRoot: string): Promise<BranchSummary[]> {
    return this.branches.get(repoRoot, () => this.readBranches(repoRoot));
  }

  private async readBranches(repoRoot: string): Promise<BranchSummary[]> {
    const raw = await this.runGit(repoRoot, [
      'for-each-ref',
      '--format=%(refname)	%(objectname)	%(upstream:short)	%(HEAD)	%(upstream:track)',
      'refs/heads',
      'refs/remotes'
    ]);

    return parseBranchList(raw);
  }

  public async getLocalChanges(repoRoot: string): Promise<WorkingTreeStatus> {
    return this.statuses.get(repoRoot, () => this.readStatus(repoRoot));
  }

  private async readStatus(repoRoot: string): Promise<WorkingTreeStatus> {
    const [raw, rawGitDir, rebaseBackups] = await Promise.all([
      this.runGit(repoRoot, ['--no-optional-locks', 'status', '--porcelain=2', '--branch', '--find-renames']),
      this.runGit(repoRoot, ['rev-parse', '--git-dir']),
      this.listRebaseBackups(repoRoot)
    ]);

    const status = parseWorkingTreeStatus(raw);
    status.rebaseBackups = rebaseBackups;
    if (status.specialState === 'rebasing') {
      const operationHash = (await this.runGit(repoRoot, ['rev-parse', '-q', '--verify', 'REBASE_HEAD'], { logErrors: false }).catch(() => '')).trim();
      if (/^[0-9a-f]{7,40}$/i.test(operationHash)) {
        const subject = (await this.runGit(repoRoot, ['show', '-s', '--format=%s', operationHash], { logErrors: false }).catch(() => '')).trim();
        status.operationCommit = { hash: operationHash, subject };
      }
    }

    const gitDir = rawGitDir.trim();
    const resolvedGitDir = path.isAbsolute(gitDir) ? gitDir : path.join(repoRoot, gitDir);

    const exists = (p: string): Promise<boolean> =>
      fs.access(p).then(() => true, () => false);

    const [isMerging, isRebaseMerge, isRebaseApply, isCherryPicking, isReverting, isBisecting, fetchHeadStat] =
      await Promise.all([
        exists(path.join(resolvedGitDir, 'MERGE_HEAD')),
        exists(path.join(resolvedGitDir, 'rebase-merge')),
        exists(path.join(resolvedGitDir, 'rebase-apply')),
        exists(path.join(resolvedGitDir, 'CHERRY_PICK_HEAD')),
        exists(path.join(resolvedGitDir, 'REVERT_HEAD')),
        exists(path.join(resolvedGitDir, 'BISECT_LOG')),
        fs.stat(path.join(resolvedGitDir, 'FETCH_HEAD')).catch(() => null)
      ]);

    if (isMerging) {
      status.specialState = 'merging';
    } else if (isRebaseMerge || isRebaseApply) {
      status.specialState = 'rebasing';
    } else if (isCherryPicking) {
      status.specialState = 'cherry-picking';
    } else if (isReverting) {
      status.specialState = 'reverting';
    } else if (isBisecting) {
      status.specialState = 'bisecting';
    } else if (status.currentBranch === '(detached)') {
      status.specialState = 'detached';
    }

    if (fetchHeadStat) {
      status.lastFetchAt = fetchHeadStat.mtime.toISOString();
    }

    return status;
  }

  public async readBlobContent(repoRoot: string, ref: string, targetPath: string): Promise<string> {
    if (ref === 'WORKTREE') {
      const absolutePath = path.join(repoRoot, targetPath);
      return fs.readFile(absolutePath, 'utf8');
    }

    if (ref === EMPTY_TREE) {
      return '';
    }

    try {
      return await this.runGit(repoRoot, ['show', `${ref}:${escapePathSpec(targetPath)}`], { trimOutput: false });
    } catch (error) {
      this.output.appendLine(`[readBlob] ${ref}:${targetPath} — ${error instanceof Error ? error.message : String(error)}`);
      return '';
    }
  }

  public async getConflictFileContext(repoRoot: string, filePath: string): Promise<ConflictFileContext> {
    const [context] = await this.getConflictFileContexts(repoRoot, [filePath]);
    if (!context) throw new Error(`Git no longer has conflict stages for '${filePath}'. Refresh the repository and try again.`);
    return context;
  }

  public async getConflictFileContexts(repoRoot: string, filePaths: string[]): Promise<ConflictFileContext[]> {
    const requestedPaths = [...new Set(filePaths)];
    if (requestedPaths.length === 0) return [];

    const status = await this.getLocalChanges(repoRoot);
    const currentConflictPaths = new Set(status.conflicted.map((file) => file.path));
    for (const filePath of requestedPaths) {
      if (!currentConflictPaths.has(filePath)) {
        throw new Error(`'${filePath}' is no longer a conflicted file.`);
      }
    }

    const rawStages = await this.runGit(
      repoRoot,
      ['ls-files', '-u', '-z'],
      { logErrors: false, trimOutput: false }
    );
    const stageHashesByPath = new Map<string, Map<number, string>>();
    for (const entry of rawStages.split('\0')) {
      if (!entry) continue;
      const tab = entry.indexOf('\t');
      if (tab === -1) continue;
      const path = entry.slice(tab + 1);
      if (!currentConflictPaths.has(path)) continue;
      const match = /^(?:\d{6}) ([0-9a-f]{40}|[0-9a-f]{64}) ([123])$/i.exec(entry.slice(0, tab));
      if (match) {
        let stages = stageHashesByPath.get(path);
        if (!stages) {
          stages = new Map<number, string>();
          stageHashesByPath.set(path, stages);
        }
        stages.set(Number(match[2]), match[1]!);
      }
    }

    for (const filePath of requestedPaths) {
      if (!stageHashesByPath.get(filePath)?.size) {
        throw new Error(`Git no longer has conflict stages for '${filePath}'. Refresh the repository and try again.`);
      }
    }

    const operation = status.specialState === 'merging'
      || status.specialState === 'rebasing'
      || status.specialState === 'cherry-picking'
      || status.specialState === 'reverting'
      ? status.specialState
      : 'unknown';
    const operationRef = {
      merging: 'MERGE_HEAD',
      rebasing: 'REBASE_HEAD',
      'cherry-picking': 'CHERRY_PICK_HEAD',
      reverting: 'REVERT_HEAD',
      unknown: ''
    }[operation];

    let operationCommit: ConflictFileContext['operationCommit'];
    if (operationRef) {
      const hash = (await this.runGit(
        repoRoot,
        ['rev-parse', '--verify', '--quiet', `${operationRef}^{commit}`],
        { logErrors: false }
      ).catch(() => '')).split(/\r?\n/, 1)[0]?.trim();
      if (hash) {
        const subject = (await this.runGit(repoRoot, ['show', '-s', '--format=%s', hash], { logErrors: false }).catch(() => '')).trim();
        const reference = (await this.runGit(repoRoot, ['name-rev', '--name-only', hash], { logErrors: false }).catch(() => '')).trim();
        operationCommit = { hash, subject, reference: reference && reference !== 'undefined' ? reference : undefined };
      }
    }

    return Promise.all(requestedPaths.map(async (filePath): Promise<ConflictFileContext> => {
      const stageHashes = stageHashesByPath.get(filePath)!;
      const readStage = async (stage: number): Promise<string | undefined> => {
        const hash = stageHashes.get(stage);
        if (!hash) return undefined;
        return this.runGit(repoRoot, ['cat-file', 'blob', hash], { logErrors: false, trimOutput: false });
      };
      const [base, ours, theirs] = await Promise.all([readStage(1), readStage(2), readStage(3)]);
      return {
        filePath,
        operation,
        currentBranch: status.currentBranch,
        operationCommit,
        base,
        ours,
        theirs
      };
    }));
  }

  @exclusiveWrite
  public async updateIndex(root: string, staged: boolean, paths?: string[]): Promise<void> {
    const status = await this.getLocalChanges(root);
    const conflicts = new Set(status.conflicted.map(file => file.path));
    const entries = new Map((staged ? status.staged : status.unstaged)
      .filter(file => !file.conflicted && !conflicts.has(file.path)).map(file => [file.path, file]));
    const files = new Set<string>();
    for (const name of paths ?? entries.keys()) {
      const file = entries.get(assertSafeRelativeGitPath(name));
      if (!file) throw new Error('File status changed. Review your selection.');
      files.add(file.path);
      if (staged && file.indexStatus === 'R' && file.originalPath) files.add(assertSafeRelativeGitPath(file.originalPath));
    }
    if (!files.size) return;
    const unborn = staged && !await this.runGit(root, ['rev-parse', '--verify', '--quiet', 'HEAD'], { logErrors: false }).catch(() => '');
    const action = !staged ? ['add'] : unborn ? ['rm', '--cached', '--quiet'] : ['restore', '--staged'];
    await this.runGit(root, ['--literal-pathspecs', ...action, '--pathspec-from-file=-', '--pathspec-file-nul'], {
      input: [...files].join('\0') + '\0'
    });
    this.clearGraphCaches();
  }

  public async stageFile(repoRoot: string, targetPath: string): Promise<void> {
    await this.runGit(repoRoot, ['add', '--', targetPath]);
    this.clearGraphCaches();
  }

  public async unstageFile(repoRoot: string, targetPath: string): Promise<void> {
    await this.runGit(repoRoot, ['restore', '--staged', '--', targetPath]);
    this.clearGraphCaches();
  }

  public async discardFile(repoRoot: string, targetPath: string, tracked: boolean, stagedAddition = false): Promise<void> {
    if (stagedAddition) {
      await this.runGit(repoRoot, ['rm', '--force', '--', targetPath]);
    } else if (tracked) {
      await this.runGit(repoRoot, ['restore', '--source=HEAD', '--staged', '--worktree', '--', targetPath]);
    } else {
      await this.runGit(repoRoot, ['clean', '-fd', '--', targetPath]);
    }

    this.clearGraphCaches();
  }

  private async checkBranch(root: string, name?: string) {
    const rules = vscode.workspace.getConfiguration('repoFlow.safety', vscode.Uri.file(root)).get<string[]>('protectedBranches', []);
    if (!rules.length) return;
    const branch = name ?? await this.runGit(root, ['branch', '--show-current']);
    if (protectedBranch(branch, rules)) throw new Error('Protected branch: ' + branch + '. Check Git Graph Explorer safety settings.');
  }

  @exclusiveWrite
  public async checkpoint(root: string, manual = false) {
    if (manual || vscode.workspace.getConfiguration('repoFlow.safety').get('checkpoints', true)) {
      await this.createRebaseBackup(root, 'HEAD');
      this.clearGraphCaches();
    }
  }

  private async prepareSwitch(root: string, target: string, requireClean = false) {
    const status = await this.runGit(root, ['status', '--porcelain'], { trimOutput: false });
    if (!status) return;
    const choices = requireClean ? ['Stash and switch'] : ['Stash and switch', 'Keep changes'];
    const choice = await vscode.window.showWarningMessage('Switch to ' + target + '?', {
      modal: true, detail: 'A stash includes untracked files and stays in Git Stash until you apply it.\n\n' + status.slice(0, 900)
    }, ...choices);
    if (!choice) throw new Error('Checkout canceled.');
    if (choice === 'Stash and switch') {
      await this.runGit(root, ['stash', 'push', '-u', '-m', 'Before switching to ' + target]);
      this.clearGraphCaches();
      void vscode.window.showInformationMessage('Local changes saved in Git Stash.');
      if (await this.runGit(root, ['status', '--porcelain'])) throw new Error('Working tree still has changes. Checkout stopped.');
    }
  }

  @exclusiveWrite
  public async commit(repoRoot: string, message: string, amend = false): Promise<void> {
    await this.checkBranch(repoRoot);
    const staged = () => this.runGit(repoRoot, ['diff', '--cached', '--name-only', '--diff-filter=ACMRT', '-z']);
    const paths = await staged();
    const sensitive = sensitiveFiles(paths.split('\0'));
    if (sensitive.length) {
      if (!await vscode.window.showWarningMessage('Potentially sensitive files are staged.', {
        modal: true, detail: sensitive.join('\n') + '\n\nReview the contents before committing.'
      }, 'Commit anyway')) throw new Error('Commit canceled.');
      if (paths !== await staged()) throw new Error('Staged files changed. Review and retry.');
    }
    if (amend) await this.checkpoint(repoRoot);
    const args: string[] = ['commit'];
    if (amend) {
      args.push('--amend');
    }
    args.push('-m', message);
    await this.runGit(repoRoot, args);
    this.clearGraphCaches();
  }

  @exclusiveWrite
  public async createBranch(repoRoot: string, name: string, fromRef?: string): Promise<void> {
    await this.prepareSwitch(repoRoot, name);
    if (fromRef) {
      // Determine whether the requested fromRef exists as a remote branch
      // (refs/remotes/...). Relying on the presence of '/' is incorrect
      // because local branch names commonly contain slashes.
      let isRemoteRef = false;
      try {
        await this.runGit(repoRoot, ['show-ref', '--verify', '--quiet', `refs/remotes/${fromRef}`]);
        isRemoteRef = true;
      } catch {
        isRemoteRef = false;
      }

      let createError: unknown;
      try {
        if (isRemoteRef) {
          await this.runGit(repoRoot, ['checkout', '--track', '-b', name, fromRef]);
        } else {
          await this.runGit(repoRoot, ['checkout', '-b', name, fromRef]);
        }
      } catch (error) {
        createError = error;
        // If creation fails (e.g. branch already exists) attempt to
        // checkout the existing branch so the user ends up on it.
        try {
          await this.runGit(repoRoot, ['checkout', name]);
        } catch {
          const message = createError instanceof Error ? createError.message : String(createError);
          throw new Error(message);
        }
      }
    } else {
      await this.runGit(repoRoot, ['checkout', '-b', name]);
    }

    this.clearGraphCaches();
  }

  @exclusiveWrite
  public async deleteBranch(repoRoot: string, name: string, force = false): Promise<void> {
    await this.checkBranch(repoRoot, name);
    await this.runGit(repoRoot, ['branch', force ? '-D' : '-d', '--', name]);
    this.clearGraphCaches();
  }

  @exclusiveWrite
  public async deleteRemoteBranch(repoRoot: string, remote: string, name: string): Promise<void> {
    await this.checkBranch(repoRoot, name);
    await this.runGit(repoRoot, ['push', remote, '--delete', name]);
    this.clearGraphCaches();
  }

  @exclusiveWrite
  public async checkout(repoRoot: string, ref: string): Promise<void> {
    await this.prepareSwitch(repoRoot, ref);
    const remoteBranch = this.parseRemoteBranchRef(ref);
    if (remoteBranch) {
      await this.checkoutRemoteBranch(repoRoot, remoteBranch.remoteRef, remoteBranch.localName);
      this.clearGraphCaches();
      return;
    }

    await this.runGit(repoRoot, ['checkout', ref, '--']);
    this.clearGraphCaches();
  }

  public previewMerge(root: string, source: string, cherryPick = false) {
    return previewMerge(this.gitRunner, root, source, cherryPick);
  }

  @exclusiveWrite
  public async merge(repoRoot: string, preview: MergePreview): Promise<void> {
    await verifyMerge(this.gitRunner, repoRoot, preview);
    try {
      await this.runGit(repoRoot, ['merge', '--no-edit', preview.incoming]);
    } finally {
      this.clearGraphCaches();
    }
  }

  @exclusiveWrite
  public async checkoutPullRequest(root: string, remote: string, number: number, sha: string): Promise<string> {
    if (!Number.isSafeInteger(number) || number < 1 || !/^[a-f0-9]{40}$/.test(sha) || !/^[\w.-]+$/.test(remote) || remote.startsWith('-')) {
      throw new Error('Invalid pull request reference.');
    }

    await this.runGit(root, ['fetch', '--no-tags', remote, 'refs/pull/' + number + '/head']);
    if (await this.runGit(root, ['rev-parse', 'FETCH_HEAD']) !== sha) throw new Error('The PR changed. Refresh before checking out.');
    const branch = 'pr/' + number + '-' + sha.slice(0, 8);
    const existing = await this.runGit(root, ['rev-parse', '--verify', 'refs/heads/' + branch], { logErrors: false }).catch(() => '');
    if (existing && existing !== sha) throw new Error('The local PR branch has diverged. Rename it before retrying.');
    await this.prepareSwitch(root, branch, true);
    await this.runGit(root, existing ? ['switch', branch] : ['switch', '-c', branch, sha]);
    this.clearGraphCaches();
    return branch;
  }

  @exclusiveWrite
  public async fetch(repoRoot: string, options?: { quiet?: boolean }): Promise<boolean> {
    const changed = await fetchChanged(this.gitRunner, repoRoot, options);
    if (changed) this.clearGraphCaches();
    return changed;
  }

  public async pull(repoRoot: string): Promise<void> {
    await this.runGit(repoRoot, ['pull']);
    this.clearGraphCaches();
  }

  public async push(repoRoot: string): Promise<void> {
    await this.runGit(repoRoot, ['push']);
    this.clearGraphCaches();
  }

  @exclusiveWrite
  public async pushWithLease(repoRoot: string): Promise<void> {
    const rules = vscode.workspace.getConfiguration('repoFlow.safety', vscode.Uri.file(repoRoot)).get<string[]>('protectedBranches', []);
    if (!rules.length) {
      await this.runGit(repoRoot, ['push', '--force-with-lease']);
      this.clearGraphCaches();
      return;
    }
    await this.checkBranch(repoRoot);
    const upstream = await this.runGit(repoRoot, ['rev-parse', '--symbolic-full-name', '@{upstream}']);
    const branch = await this.runGit(repoRoot, ['branch', '--show-current']);
    const remote = await this.runGit(repoRoot, ['config', '--get', 'branch.' + branch + '.remote']);
    if (!upstream.startsWith('refs/remotes/' + remote + '/')) throw new Error('A remote upstream is required.');
    const target = upstream.slice(('refs/remotes/' + remote + '/').length);
    await this.checkBranch(repoRoot, target);
    if (target !== branch || !await vscode.window.showWarningMessage('Force push ' + branch + ' to ' + remote + '/' + target + '?',
      { modal: true, detail: 'Only the same-name upstream is supported with branch protection enabled.' }, 'Push with lease')) {
      throw new Error('Push canceled. Check the upstream branch and protection settings.');
    }
    await this.runGit(repoRoot, ['push', '--force-with-lease', '--', remote, 'HEAD:refs/heads/' + target]);
    this.graphCache.clear();
  }

  @exclusiveWrite
  public async cherryPick(repoRoot: string, preview: MergePreview): Promise<void> {
    await verifyMerge(this.gitRunner, repoRoot, preview);
    if (await this.runGit(repoRoot, ['status', '--porcelain'])) throw new Error('Commit or stash local changes before cherry-picking.');
    try {
      await this.runGit(repoRoot, ['cherry-pick', preview.incoming]);
    } finally {
      this.clearGraphCaches();
    }
  }

  public async revert(repoRoot: string, commitHash: string): Promise<void> {
    await this.runGit(repoRoot, ['revert', '--no-edit', commitHash]);
    this.clearGraphCaches();
  }

  @exclusiveWrite
  public async dropCommit(repoRoot: string, commitHash: string): Promise<void> {
    await this.checkpoint(repoRoot);
    await this.runGit(repoRoot, ['rebase', '--onto', `${commitHash}^`, commitHash]);
    this.clearGraphCaches();
  }

  public async compareBranches(repoRoot: string, baseRef: string, targetRef: string): Promise<BranchCompareResult> {
    const [countsRaw, commitsAheadRaw, commitsBehindRaw, nameStatusRaw, numstatRaw] = await Promise.all([
      this.runGit(repoRoot, ['rev-list', '--left-right', '--count', `${baseRef}...${targetRef}`]),
      this.runGit(repoRoot, ['log', '--date=iso-strict', '--format=%H%x1f%an%x1f%ad%x1f%s%x1e', `${baseRef}..${targetRef}`]),
      this.runGit(repoRoot, ['log', '--date=iso-strict', '--format=%H%x1f%an%x1f%ad%x1f%s%x1e', `${targetRef}..${baseRef}`]),
      this.runGit(repoRoot, ['diff', '--name-status', '--find-renames', '--find-copies', baseRef, targetRef]),
      this.runGit(repoRoot, ['diff', '--numstat', '--find-renames', '--find-copies', baseRef, targetRef])
    ]);

    const [behindRaw = '0', aheadRaw = '0'] = countsRaw.trim().split(/\s+/);
    return {
      baseRef,
      targetRef,
      ahead: Number.parseInt(aheadRaw, 10) || 0,
      behind: Number.parseInt(behindRaw, 10) || 0,
      commitsAhead: parseCompareCommits(commitsAheadRaw),
      commitsBehind: parseCompareCommits(commitsBehindRaw),
      files: parseNameStatusAndNumstat(nameStatusRaw, numstatRaw)
    };
  }

  public async listUndoEntries(repoRoot: string): Promise<UndoEntry[]> {
    const raw = await this.runGit(repoRoot, [
      'reflog',
      '-n',
      '25',
      '--format=%H%x1f%gd%x1f%cd%x1f%gs%x1e'
    ]).catch(() => '');

    // Skip HEAD@{0}: it's the current position, not an undo target.
    return parseUndoEntries(raw).filter((entry) => entry.ref !== 'HEAD@{0}');
  }

  public async undoTo(repoRoot: string, ref: string): Promise<void> {
    await this.runGit(repoRoot, ['reset', '--hard', ref]);
    this.clearGraphCaches();
  }

  public async rebase(repoRoot: string, onto: string): Promise<void> {
    try {
      await this.runGit(repoRoot, ['rebase', onto]);
    } finally {
      this.clearGraphCaches();
    }
  }

  public async getRebaseCommits(repoRoot: string, onto: string): Promise<{ commits: CommitSummary[]; mergeCommitCount: number; previewFiles: BranchCompareResult['files'] }> {
    const baseRef = onto.trim();
    if (!baseRef) throw new Error('Choose a base branch for the rebase.');
    const [raw, comparison] = await Promise.all([
      this.runGit(repoRoot, [
        'log', '--reverse', '--date=iso-strict',
        '--format=%H%x1f%P%x1f%an%x1f%ae%x1f%ad%x1f%s%x1f%D%x1e',
        `${baseRef}..HEAD`
      ]),
      this.compareBranches(repoRoot, baseRef, 'HEAD')
    ]);
    const commits = parseCommitLog(raw);
    return {
      commits,
      mergeCommitCount: commits.filter((commit) => commit.parentHashes.length > 1).length,
      previewFiles: comparison.files
    };
  }

  public async rebaseWithPlan(
    repoRoot: string,
    onto: string,
    plan: Array<{ hash: string; action: 'pick' | 'squash' | 'fixup' | 'reword' | 'edit' | 'drop' | 'merge'; message?: string }>,
    onProgress?: (progress: RebasePlanProgress) => void,
    options?: { createBackup?: boolean }
  ): Promise<string> {
    const baseRef = onto.trim();
    if (!baseRef) throw new Error('Choose a base branch for the rebase.');
    const currentPlan = await this.getRebaseCommits(repoRoot, baseRef);
    const validationError = validateRebasePlan(plan, currentPlan.commits);
    if (validationError) throw new Error(validationError);
    const preserveMerges = plan.some((item) => item.action === 'merge');

    const backupRef = options?.createBackup === false ? '' : await this.createRebaseBackup(repoRoot, 'HEAD');
    const sessionId = randomUUID();
    const progressPath = onProgress ? path.join(os.tmpdir(), `repoflow-rebase-progress-${sessionId}.json`) : undefined;
    const controlPath = onProgress ? path.join(os.tmpdir(), `repoflow-rebase-control-${sessionId}.txt`) : undefined;
    const editor = await createRebaseSequenceEditor(plan, progressPath, controlPath);
    const session: PlannedRebaseSession | undefined = onProgress && controlPath
      ? { controlPath, phase: 'applying', abortRequested: false, skipRequested: false, onProgress }
      : undefined;
    if (session) this.plannedRebases.set(repoRoot, session);
    let lastProgress = '';
    const pollProgress = async () => {
      if (!progressPath || !onProgress || session?.phase === 'complete') return;
      const value = await fs.readFile(progressPath, 'utf8').catch(() => '');
      if (!value || value === lastProgress) return;
      let progress: Omit<RebasePlanProgress, 'subject'> & { subject?: string };
      try {
        progress = JSON.parse(value) as Omit<RebasePlanProgress, 'subject'> & { subject?: string };
      } catch {
        return;
      }
      lastProgress = value;
      const subject = progress.subject ?? await this.runGit(repoRoot, ['show', '-s', '--format=%s', progress.commitHash], { logErrors: false }).catch(() => '');
      const normalized = { ...progress, subject: subject.trim() } as RebasePlanProgress;
      if (session) {
        session.phase = normalized.phase;
        session.lastProgress = { completed: normalized.completed, total: normalized.total, commitHash: normalized.commitHash, subject: normalized.subject };
      }
      onProgress(normalized);
    };
    const progressTimer = progressPath ? setInterval(() => { void pollProgress(); }, 150) : undefined;
    try {
      if (session && plan.length > 0) {
        const firstCommit = plan.find((item) => item.action !== 'drop') ?? plan[0];
        const subject = await this.runGit(repoRoot, ['show', '-s', '--format=%s', firstCommit.hash], { logErrors: false }).catch(() => '');
        const initialProgress = { completed: 0, total: plan.filter((item) => item.action !== 'drop').length, commitHash: firstCommit.hash, subject: subject.trim() };
        session.lastProgress = initialProgress;
        session.onProgress({ ...initialProgress, phase: 'applying' });
      }
      let args = ['-c', 'rebase.autoSquash=false', 'rebase', '-i', ...(preserveMerges ? ['--rebase-merges'] : []), baseRef];
      while (true) {
        let commandError: unknown;
        try {
          await this.runGit(repoRoot, args, { env: { GIT_SEQUENCE_EDITOR: editor.command, GIT_EDITOR: 'true' } });
        } catch (error) {
          commandError = error;
        }
        await pollProgress();
        if (session?.abortRequested) {
          await this.runGit(repoRoot, ['rebase', '--abort'], { logErrors: false }).catch(() => undefined);
          throw new RebaseAbortedError();
        }
        if (session?.skipRequested) {
          session.skipRequested = false;
          session.phase = 'applying';
          args = ['rebase', '--skip'];
          continue;
        }
        const status = await this.getLocalChanges(repoRoot).catch(() => undefined);
        if (session && status?.specialState === 'rebasing') {
          const operationCommit = status.operationCommit;
          const last = session.lastProgress ?? { completed: 0, total: plan.length, commitHash: plan[0].hash, subject: '' };
          const completed = status.conflicted.length === 0 && operationCommit
            ? Math.min(last.total, last.completed + 1)
            : last.completed;
          const pausedProgress: RebasePlanProgress = {
            ...last,
            completed,
            commitHash: operationCommit?.hash ?? last.commitHash,
            subject: operationCommit?.subject || last.subject,
            phase: 'git-paused'
          };
          session.phase = 'git-paused';
          session.lastProgress = { completed, total: pausedProgress.total, commitHash: pausedProgress.commitHash, subject: pausedProgress.subject };
          session.onProgress(pausedProgress);
          const action = await new Promise<'continue' | 'skip' | 'abort'>((resolve) => { session.resolveAction = resolve; });
          session.resolveAction = undefined;
          if (action === 'abort') {
            session.abortRequested = true;
            await this.runGit(repoRoot, ['rebase', '--abort'], { logErrors: false }).catch(() => undefined);
            throw new RebaseAbortedError();
          }
          args = ['rebase', action === 'skip' ? '--skip' : '--continue'];
          continue;
        }
        if (commandError) throw commandError;
        break;
      }
      await pollProgress();
      return backupRef;
    } finally {
      if (progressTimer) clearInterval(progressTimer);
      if (session?.lastProgress) {
        session.phase = 'complete';
        session.onProgress({ ...session.lastProgress, phase: 'complete' });
      }
      if (this.plannedRebases.get(repoRoot) === session) this.plannedRebases.delete(repoRoot);
      this.clearGraphCaches();
      await fs.rm(editor.path, { force: true });
      if (progressPath) await fs.rm(progressPath, { force: true });
      if (controlPath) await fs.rm(controlPath, { force: true });
    }
  }

  public async continuePlannedRebase(repoRoot: string): Promise<boolean> {
    const session = this.plannedRebases.get(repoRoot);
    if (!session) return false;
    if (session.phase === 'review') {
      session.phase = 'applying';
      await fs.writeFile(session.controlPath, 'continue', 'utf8');
      if (session.lastProgress) session.onProgress({ ...session.lastProgress, phase: 'applying' });
      return true;
    }
    if (session.phase === 'git-paused' && session.resolveAction) {
      session.phase = 'applying';
      session.resolveAction('continue');
      if (session.lastProgress) session.onProgress({ ...session.lastProgress, phase: 'applying' });
      return true;
    }
    return false;
  }

  public async skipPlannedRebaseCommit(repoRoot: string): Promise<boolean> {
    const session = this.plannedRebases.get(repoRoot);
    if (!session) return false;
    if (session.phase === 'review') {
      session.skipRequested = true;
      await fs.writeFile(session.controlPath, 'skip', 'utf8');
      session.phase = 'applying';
      if (session.lastProgress) session.onProgress({ ...session.lastProgress, phase: 'applying' });
      return true;
    }
    if (session.phase !== 'git-paused' || !session.resolveAction) return false;
    session.phase = 'applying';
    session.resolveAction('skip');
    if (session.lastProgress) session.onProgress({ ...session.lastProgress, phase: 'applying' });
    return true;
  }

  public async abortPlannedRebase(repoRoot: string): Promise<boolean> {
    const session = this.plannedRebases.get(repoRoot);
    if (!session) return false;
    session.abortRequested = true;
    if (session.phase === 'git-paused' && session.resolveAction) {
      session.phase = 'applying';
      session.resolveAction('abort');
      if (session.lastProgress) session.onProgress({ ...session.lastProgress, phase: 'applying' });
      return true;
    }
    await fs.writeFile(session.controlPath, 'abort', 'utf8');
    session.phase = 'applying';
    if (session.lastProgress) session.onProgress({ ...session.lastProgress, phase: 'applying' });
    return true;
  }

  @exclusiveWrite
  public async restoreRebaseBackup(repoRoot: string, backupRef: string): Promise<void> {
    if (!/^refs\/repoflow\/rebase-backups\/[0-9]+-(?:[a-z0-9._-]+-)?[0-9a-f]{8}$/i.test(backupRef)) throw new Error('Invalid Git Graph Explorer rebase backup reference.');
    await this.runGit(repoRoot, ['show-ref', '--verify', '--quiet', backupRef]);
    if ((await this.getLocalChanges(repoRoot)).specialState === 'rebasing') await this.runGit(repoRoot, ['rebase', '--abort']);
    const currentHead = (await this.runGit(repoRoot, ['rev-parse', 'HEAD'])).trim();
    const selectedHead = (await this.runGit(repoRoot, ['rev-parse', backupRef])).trim();
    if (currentHead !== selectedHead) {
      await this.createRebaseBackup(repoRoot, currentHead);
      await this.runGit(repoRoot, ['reset', '--hard', selectedHead]);
    }
    this.clearGraphCaches();
  }

  public async listRebaseBackups(repoRoot: string): Promise<import('../../core/models').RebaseBackup[]> {
    const raw = await this.runGit(repoRoot, ['for-each-ref', '--count=10', '--sort=-refname', '--format=%(refname)%1f%(subject)%1f%(committerdate:iso-strict)', 'refs/repoflow/rebase-backups']).catch(() => '');
    return raw.split('\n').filter(Boolean).flatMap((line) => {
      const [ref, subject, commitDate] = line.split('\x1f');
      if (!ref?.startsWith('refs/repoflow/rebase-backups/')) return [];
      const name = ref.slice('refs/repoflow/rebase-backups/'.length);
      const match = name.match(/^([0-9]+)-(.*)-[0-9a-f]{8}$/i);
      const branch = match?.[2] || 'Older snapshot';
      const timestamp = Number(match?.[1]);
      const date = new Date(timestamp);
      const createdAt = Number.isFinite(timestamp) && timestamp > 0 && Number.isFinite(date.getTime()) ? date.toISOString() : commitDate ?? '';
      return [{ ref, subject: subject || 'Saved history', branch, createdAt }];
    });
  }

  public async deleteRebaseBackup(repoRoot: string, backupRef: string): Promise<void> {
    if (!/^refs\/repoflow\/rebase-backups\/[0-9]+-(?:[a-z0-9._-]+-)?[0-9a-f]{8}$/i.test(backupRef)) throw new Error('Invalid Git Graph Explorer rebase backup reference.');
    await this.runGit(repoRoot, ['show-ref', '--verify', '--quiet', backupRef]);
    await this.runGit(repoRoot, ['update-ref', '-d', backupRef]);
  }

  private async createRebaseBackup(repoRoot: string, commitRef: string): Promise<string> {
    const commitHash = (await this.runGit(repoRoot, ['rev-parse', '--short=8', commitRef])).trim();
    const branchName = (await this.runGit(repoRoot, ['branch', '--show-current'], { logErrors: false }).catch(() => '')).trim() || 'detached';
    const branchSlug = branchName.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'detached';
    const backupRef = `refs/repoflow/rebase-backups/${Date.now()}-${branchSlug}-${commitHash}`;
    await this.runGit(repoRoot, ['update-ref', backupRef, commitRef]);
    const refs = (await this.runGit(repoRoot, ['for-each-ref', '--sort=-refname', '--format=%(refname)', 'refs/repoflow/rebase-backups'])).split('\n').filter(Boolean);
    for (const staleRef of refs.slice(10)) await this.runGit(repoRoot, ['update-ref', '-d', staleRef]);
    return backupRef;
  }

  @exclusiveWrite
  public async preflightRebasePlan(
    repoRoot: string,
    onto: string,
    plan: Array<{ hash: string; action: 'pick' | 'squash' | 'fixup' | 'reword' | 'edit' | 'drop' | 'merge'; message?: string }>
  ): Promise<{ conflicts: string[] }> {
    return runRebasePreflight(repoRoot, onto, plan, (root, args, options) => this.runGit(root, args, options), (root, base, items) => this.rebaseWithPlan(root, base, items, undefined, { createBackup: false }));
  }

  @exclusiveWrite
  public async resetTo(repoRoot: string, commitHash: string, mode: 'soft' | 'mixed' | 'hard'): Promise<void> {
    await this.checkpoint(repoRoot);
    await this.runGit(repoRoot, ['reset', `--${mode}`, commitHash]);
    this.clearGraphCaches();
  }

  public async openDiff(request: DiffRequest): Promise<void> {
    await this.openDiffHandler(request);
  }

  public async getRepoConfig(repoRoot: string): Promise<RepoGitConfig> {
    const [userName, userEmail, hooksPath, remoteRaw] = await Promise.all([
      this.runGit(repoRoot, ['config', '--get', 'user.name']).catch(() => ''),
      this.runGit(repoRoot, ['config', '--get', 'user.email']).catch(() => ''),
      this.runGit(repoRoot, ['config', '--get', 'core.hooksPath']).catch(() => ''),
      this.runGit(repoRoot, ['remote', '-v']).catch(() => '')
    ]);
    const hookScripts = await this.listHookScripts(repoRoot, hooksPath.trim());

    const seenRemotes = new Set<string>();
    const remotes: RepoGitConfig['remotes'] = [];
    for (const line of remoteRaw.split('\n')) {
      const match = /^(\S+)\s+(\S+)\s+\(fetch\)/.exec(line);
      if (match && !seenRemotes.has(match[1])) {
        seenRemotes.add(match[1]);
        remotes.push({ name: match[1], url: match[2] });
      }
    }

    return {
      userName: userName.trim(),
      userEmail: userEmail.trim(),
      hooksPath: hooksPath.trim(),
      hookScripts,
      remotes
    };
  }

  public async setGitUserName(repoRoot: string, name: string): Promise<void> {
    await this.runGit(repoRoot, ['config', 'user.name', name]);
    this.clearGraphCaches();
  }

  public async setGitUserEmail(repoRoot: string, email: string): Promise<void> {
    await this.runGit(repoRoot, ['config', 'user.email', email]);
    this.clearGraphCaches();
  }

  public async setGitHooksPath(repoRoot: string, hooksPath: string): Promise<void> {
    const trimmed = hooksPath.trim();
    if (trimmed) {
      await this.runGit(repoRoot, ['config', 'core.hooksPath', trimmed]);
    } else {
      await this.runGit(repoRoot, ['config', '--unset', 'core.hooksPath']).catch(() => undefined);
    }
    this.clearGraphCaches();
  }

  public async setRemoteUrl(repoRoot: string, remoteName: string, url: string): Promise<void> {
    await this.runGit(repoRoot, ['remote', 'set-url', remoteName, url]);
    this.clearGraphCaches();
  }

  private async listHookScripts(repoRoot: string, hooksPath: string): Promise<string[]> {
    const hooksDirectory = await this.resolveHooksDirectory(repoRoot, hooksPath);
    const entries = await fs.readdir(hooksDirectory, { withFileTypes: true }).catch(() => []);

    return entries
      .filter((entry) => (entry.isFile() || entry.isSymbolicLink()) && !entry.name.endsWith('.sample'))
      .map((entry) => entry.name)
      .sort((left, right) => left.localeCompare(right));
  }

  private async resolveHooksDirectory(repoRoot: string, hooksPath: string): Promise<string> {
    const configuredPath = hooksPath.trim();

    if (configuredPath) {
      return path.isAbsolute(configuredPath)
        ? configuredPath
        : path.resolve(repoRoot, configuredPath);
    }

    try {
      const resolvedPath = (await this.runGit(repoRoot, ['rev-parse', '--git-path', 'hooks'])).trim();
      if (resolvedPath) {
        return path.isAbsolute(resolvedPath)
          ? resolvedPath
          : path.resolve(repoRoot, resolvedPath);
      }
    } catch {
      // Fall back to the default hooks location when Git cannot resolve it.
    }

    return path.join(repoRoot, '.git', 'hooks');
  }

  public async listStashes(repoRoot: string): Promise<StashEntry[]> {
    const raw = await this.runGit(repoRoot, [
      'stash', 'list',
      '--format=%gd\x1f%s\x1f%ci\x1e'
    ]).catch(() => '');

    const entries = parseStashList(raw);
    return Promise.all(entries.map(async (entry) => ({
      ...entry,
      files: await this.listStashFiles(repoRoot, entry.ref).catch(() => [])
    })));
  }

  public async stashChanges(repoRoot: string, message?: string, includeUntracked = false, paths?: string[]): Promise<void> {
    const args = ['stash', 'push'];
    const selectedPaths = this.normalizePathList(paths);

    if (includeUntracked) args.push('--include-untracked');
    if (message?.trim()) args.push('-m', message.trim());
    if (selectedPaths.length > 0) {
      args.push('--', ...selectedPaths);
    }
    await this.runGit(repoRoot, args);
    this.clearGraphCaches();
  }

  @exclusiveWrite
  public async applyStash(repoRoot: string, ref: string, paths?: string[]): Promise<void> {
    const selectedPaths = this.normalizePathList(paths);
    if (selectedPaths.length === 0) {
      await this.runGit(repoRoot, ['stash', 'apply', ref]);
      this.clearGraphCaches();
      return;
    }

    const files = await this.listStashFiles(repoRoot, ref).catch(() => []);
    await this.restoreStashPaths(repoRoot, ref, selectedPaths, files);
    this.clearGraphCaches();
  }

  @exclusiveWrite
  public async popStash(repoRoot: string, ref: string, paths?: string[]): Promise<void> {
    const selectedPaths = this.normalizePathList(paths);
    if (selectedPaths.length === 0) {
      await this.runGit(repoRoot, ['stash', 'pop', ref]);
      this.clearGraphCaches();
      return;
    }

    const files = await this.listStashFiles(repoRoot, ref).catch(() => []);
    await this.restoreStashPaths(repoRoot, ref, selectedPaths, files);

    const allPaths = new Set(files.map((file) => escapePathSpec(file.path)));
    const selectedAllPaths = allPaths.size > 0 && selectedPaths.length >= allPaths.size && selectedPaths.every((filePath) => allPaths.has(filePath));
    if (selectedAllPaths) {
      await this.runGit(repoRoot, ['stash', 'drop', ref]);
    }

    this.clearGraphCaches();
  }

  public async dropStash(repoRoot: string, ref: string): Promise<void> {
    await this.runGit(repoRoot, ['stash', 'drop', ref]);
    this.clearGraphCaches();
  }

  public async previewStash(repoRoot: string, ref: string): Promise<void> {
    const files = await this.listStashFiles(repoRoot, ref);
    if (files.length === 0) {
      throw new Error(`No files found in ${ref}.`);
    }

    const picks = [
      { label: '$(files) Open all files', description: `${files.length} file(s)`, path: '__ALL__' },
      ...files.map((file) => ({
        label: file.path,
        description: `${file.status}${file.originalPath ? ` from ${file.originalPath}` : ''}`,
        path: file.path
      }))
    ];

    const selection = await vscode.window.showQuickPick(picks, {
      title: `Preview ${ref}`,
      placeHolder: 'Choose a file to open in native diff'
    });
    if (!selection) {
      return;
    }

    if (selection.path === '__ALL__') {
      for (const file of files) {
        await this.openStashFileDiff(repoRoot, ref, file);
      }
      return;
    }

    const selectedFile = files.find((file) => file.path === selection.path);
    if (!selectedFile) {
      return;
    }

    await this.openStashFileDiff(repoRoot, ref, selectedFile);
  }

  public async getBlame(repoRoot: string, relativeFilePath: string, startLine?: number): Promise<BlameEntry[]> {
    const raw = await this.runGit(repoRoot, [
      'blame',
      ...(startLine ? ['-L', startLine + ',+512'] : []),
      '--follow',
      '--root',
      '--porcelain',
      '--',
      relativeFilePath
    ]);
    return parseBlameOutput(raw);
  }

  public async getCommitStats(repoRoot: string, commitHash: string): Promise<CommitStats> {
    const raw = await this.runGit(repoRoot, [
      'show',
      '--format=',
      '--numstat',
      commitHash
    ]);
    return parseNumstatStats(raw);
  }

  public async resolveHeadHash(repoRoot: string): Promise<string> {
    const raw = await this.runGit(repoRoot, ['rev-parse', 'HEAD']);
    return raw.trim();
  }

  public async listWorktrees(repoRoot: string): Promise<WorktreeEntry[]> {
    const raw = await this.runGit(repoRoot, ['worktree', 'list', '--porcelain']);
    const entries = parseWorktreeList(raw);
    // Enrich each worktree with live status (dirty counts, ahead/behind).
    const enriched = await Promise.all(
      entries.map(async (entry) => {
        try {
          const statusRaw = await this.runGit(entry.path, ['status', '--porcelain=v2', '--branch']);
          return { ...entry, ...parseWorktreeStatusV2(statusRaw) };
        } catch {
          return entry; // inaccessible / bare worktree — leave defaults
        }
      })
    );
    return enriched;
  }

  public async addWorktree(repoRoot: string, worktreePath: string, branch: string, createNew: boolean): Promise<void> {
    const args = ['worktree', 'add'];
    if (createNew) {
      args.push('-b', branch);
    }
    args.push(worktreePath);
    if (!createNew) {
      args.push(branch);
    }
    await this.runGit(repoRoot, args);
    this.clearGraphCaches();
  }

  public async removeWorktree(repoRoot: string, worktreePath: string, force = false): Promise<void> {
    const args = ['worktree', 'remove'];
    if (force) {
      args.push('--force');
    }
    args.push(worktreePath);
    await this.runGit(repoRoot, args);
    this.clearGraphCaches();
  }

  public async pruneWorktrees(repoRoot: string): Promise<void> {
    await this.runGit(repoRoot, ['worktree', 'prune']);
  }

  public async lockWorktree(repoRoot: string, worktreePath: string): Promise<void> {
    await this.runGit(repoRoot, ['worktree', 'lock', worktreePath]);
  }

  public async unlockWorktree(repoRoot: string, worktreePath: string): Promise<void> {
    await this.runGit(repoRoot, ['worktree', 'unlock', worktreePath]);
  }

  public async moveWorktree(repoRoot: string, worktreePath: string, newPath: string): Promise<void> {
    await this.runGit(repoRoot, ['worktree', 'move', worktreePath, newPath]);
    this.clearGraphCaches();
  }

  public async addWorktreeAtCommit(repoRoot: string, worktreePath: string, commitHash: string): Promise<void> {
    await this.runGit(repoRoot, ['worktree', 'add', '--detach', worktreePath, commitHash]);
    this.clearGraphCaches();
  }

  public async continueOperation(repoRoot: string, state: RepoSpecialState): Promise<void> {
    switch (state) {
      case 'merging':
        await this.runGit(repoRoot, ['merge', '--continue'], { env: { GIT_EDITOR: 'true' } });
        break;
      case 'rebasing':
        await this.runGit(repoRoot, ['rebase', '--continue'], { env: { GIT_EDITOR: 'true' } });
        break;
      case 'cherry-picking':
        await this.runGit(repoRoot, ['cherry-pick', '--continue'], { env: { GIT_EDITOR: 'true' } });
        break;
      case 'reverting':
        await this.runGit(repoRoot, ['revert', '--continue'], { env: { GIT_EDITOR: 'true' } });
        break;
      default:
        break;
    }
    this.clearGraphCaches();
  }

  public async abortOperation(repoRoot: string, state: RepoSpecialState): Promise<void> {
    switch (state) {
      case 'merging':
        await this.runGit(repoRoot, ['merge', '--abort']);
        break;
      case 'rebasing':
        await this.runGit(repoRoot, ['rebase', '--abort']);
        break;
      case 'cherry-picking':
        await this.runGit(repoRoot, ['cherry-pick', '--abort']);
        break;
      case 'reverting':
        await this.runGit(repoRoot, ['revert', '--abort']);
        break;
      case 'bisecting':
        await this.runGit(repoRoot, ['bisect', 'reset']);
        break;
      default:
        break;
    }
    this.clearGraphCaches();
  }

  public async skipRebaseOperation(repoRoot: string): Promise<void> {
    await this.runGit(repoRoot, ['rebase', '--skip']);
    this.clearGraphCaches();
  }

  // openFile is primarily handled on the extension host side via GitGraphViewProvider.
  // Provide a best-effort fallback here so the method is not an empty stub and
  // callers that invoke the port directly still get a sensible behavior.
  public async openFile(repoRoot: string, filePath: string): Promise<void> {
    try {
      const fullPath = path.join(repoRoot, filePath);
      const doc = await vscode.workspace.openTextDocument(fullPath);
      await vscode.window.showTextDocument(doc, { preserveFocus: false, preview: false });
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      this.output.appendLine(`[openFile] Failed to open ${repoRoot}/${filePath}: ${msg}`);
    }
  }

  private async listStashFiles(repoRoot: string, ref: string): Promise<StashFile[]> {
    const raw = await this.runGit(repoRoot, [
      'stash',
      'show',
      '--include-untracked',
      '--name-status',
      '--find-renames',
      '--find-copies',
      '-z',
      ref
    ], { logErrors: false }).catch(() => '');

    return parseStashFiles(raw);
  }

  private async restoreStashPaths(repoRoot: string, ref: string, paths: string[], files: StashFile[]): Promise<void> {
    const fileByPath = new Map(files.map((file) => [escapePathSpec(file.path), file]));
    const expandedPaths = new Set(paths);
    for (const filePath of paths) {
      const originalPath = fileByPath.get(filePath)?.originalPath;
      if (originalPath) {
        expandedPaths.add(escapePathSpec(originalPath));
      }
    }

    for (const filePath of expandedPaths) {
      const sources = [ref, `${ref}^3`];
      let lastError: unknown;

      for (const source of sources) {
        try {
          await this.runGit(repoRoot, ['restore', '--source', source, '--worktree', '--', filePath], { logErrors: false });
          lastError = undefined;
          break;
        } catch (error) {
          lastError = error;
        }
      }

      if (lastError) {
        throw lastError;
      }
    }
  }

  private async openStashFileDiff(repoRoot: string, ref: string, file: StashFile): Promise<void> {
    const leftPath = file.originalPath ?? file.path;
    const parentRef = `${ref}^1`;
    await this.openDiffHandler({
      repoRoot,
      commitHash: ref,
      parentHash: parentRef,
      filePath: file.path,
      originalPath: leftPath
    });
  }

  private normalizePathList(paths?: string[]): string[] {
    const normalized = new Set<string>();
    for (const filePath of paths ?? []) {
      const cleanPath = escapePathSpec(filePath);
      if (cleanPath.trim()) {
        normalized.add(cleanPath);
      }
    }
    return [...normalized];
  }

  private hasDirtyChanges(localChanges: WorkingTreeStatus): boolean {
    return localChanges.staged.length + localChanges.unstaged.length + localChanges.conflicted.length > 0;
  }

  private async getHashSearchLog(repoRoot: string, query: string, fallbackLogArgs: string[], signal?: AbortSignal): Promise<string> {
    const rawCommit = await this.runGit(repoRoot, [
      'show',
      '--no-patch',
      '--date=iso-strict',
      '--decorate=full',
      '--format=%H%x1f%P%x1f%an%x1f%ae%x1f%ad%x1f%s%x1f%D%x1e',
      `${query}^{commit}`
    ], { logErrors: false, signal }).catch(() => '');

    signal?.throwIfAborted();
    return rawCommit || this.runGit(repoRoot, fallbackLogArgs, { signal });
  }

  private parseRemoteBranchRef(ref: string): { remoteRef: string; localName: string } | undefined {
    const prefix = 'refs/remotes/';
    if (!ref.startsWith(prefix)) {
      return undefined;
    }

    const remoteRef = ref.slice(prefix.length);
    const slashIndex = remoteRef.indexOf('/');
    if (slashIndex === -1 || slashIndex === remoteRef.length - 1) {
      return undefined;
    }

    return {
      remoteRef,
      localName: remoteRef.slice(slashIndex + 1)
    };
  }

  private async checkoutRemoteBranch(repoRoot: string, remoteRef: string, localName: string): Promise<void> {
    const localRef = `refs/heads/${localName}`;
    const localExists = await this.runGit(repoRoot, ['show-ref', '--verify', '--quiet', localRef], { logErrors: false })
      .then(() => true, () => false);

    if (!localExists) {
      await this.runGit(repoRoot, ['checkout', '--track', '-b', localName, `refs/remotes/${remoteRef}`]);
      return;
    }

    const upstream = await this.runGit(repoRoot, ['rev-parse', '--abbrev-ref', `${localName}@{upstream}`], { logErrors: false })
      .then((raw) => raw.trim(), () => '');

    if (upstream !== remoteRef) {
      throw new Error(`Local branch '${localName}' already exists and does not track '${remoteRef}'.`);
    }

    await this.runGit(repoRoot, ['checkout', localName]);
  }

  private async runGit(repoRoot: string, args: string[], options?: GitRunOptions): Promise<string> {
    return this.gitRunner.run(repoRoot, args, options);
  }
}
