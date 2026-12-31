import * as vscode from 'vscode';
import type { GitRepository } from '../../core/ports/GitRepository';

export const DUPLICATE_FETCH_WINDOW_MS = 5_000;
export const FETCH_WATCHER_SUPPRESSION_MS = 2_000;

export interface GitFetchOptions {
  quiet?: boolean;
  reason?: string;
  minimumIntervalMs?: number;
}

export interface GitFetchResult {
  repoRoot: string;
  status: 'fetched' | 'unchanged' | 'joined' | 'skipped';
}

export class GitFetchCoordinator implements vscode.Disposable {
  private readonly inFlightByRepo = new Map<string, Promise<boolean>>();
  private readonly lastFetchByRepo = new Map<string, number>();

  public constructor(
    private readonly repository: GitRepository,
    private readonly output: Pick<vscode.OutputChannel, 'appendLine'>
  ) { }

  public async fetch(repoRoot: string, options: GitFetchOptions = {}): Promise<GitFetchResult> {
    const inFlight = this.inFlightByRepo.get(repoRoot);
    const reason = options.reason ?? 'fetch';

    if (inFlight) {
      if (!options.quiet) {
        this.output.appendLine(`[fetch:${reason}] Reusing in-flight fetch for ${repoRoot}`);
      }
      await inFlight;
      return { repoRoot, status: 'joined' };
    }

    const minimumIntervalMs = options.minimumIntervalMs ?? 0;
    const now = Date.now();
    const lastFetchAt = minimumIntervalMs > 0
      ? await this.resolveLastFetchAt(repoRoot)
      : (this.lastFetchByRepo.get(repoRoot) ?? 0);

    if (minimumIntervalMs > 0 && now - lastFetchAt < minimumIntervalMs) {
      if (!options.quiet) {
        const elapsedSeconds = Math.max(0, Math.round((now - lastFetchAt) / 1000));
        this.output.appendLine(`[fetch:${reason}] Skipped duplicate fetch for ${repoRoot}; last fetch was ${elapsedSeconds}s ago.`);
      }
      return { repoRoot, status: 'skipped' };
    }

    // Another caller may have started a fetch while we checked FETCH_HEAD.
    const running = this.inFlightByRepo.get(repoRoot);
    if (running) {
      await running;
      return { repoRoot, status: 'joined' };
    }
    const started = Date.now();
    const operation = this.repository.fetch(repoRoot, { quiet: options.quiet }).then(changed => {
      this.lastFetchByRepo.set(repoRoot, Date.now());
      this.output.appendLine(`[performance] Git fetch (${reason}) ${Date.now() - started} ms, refs ${changed === false ? 'unchanged' : 'updated'}`);
      return changed !== false;
    });

    this.inFlightByRepo.set(repoRoot, operation);
    try {
      return { repoRoot, status: await operation ? 'fetched' : 'unchanged' };
    } finally {
      if (this.inFlightByRepo.get(repoRoot) === operation) {
        this.inFlightByRepo.delete(repoRoot);
      }
    }
  }

  public isFetchActiveOrRecentlyCompleted(windowMs = FETCH_WATCHER_SUPPRESSION_MS): boolean {
    if (this.inFlightByRepo.size > 0) {
      return true;
    }

    const now = Date.now();
    for (const lastFetchAt of this.lastFetchByRepo.values()) {
      if (now - lastFetchAt < windowMs) {
        return true;
      }
    }

    return false;
  }

  private async resolveLastFetchAt(repoRoot: string): Promise<number> {
    const cached = this.lastFetchByRepo.get(repoRoot);
    if (cached) {
      return cached;
    }

    try {
      const status = await this.repository.getLocalChanges(repoRoot);
      if (status.lastFetchAt) {
        const parsed = Date.parse(status.lastFetchAt);
        if (Number.isFinite(parsed)) {
          this.lastFetchByRepo.set(repoRoot, parsed);
          return parsed;
        }
      }
    } catch {
      // If status inspection fails, fall back to fetching; the fetch call will
      // surface any actionable Git error to the caller.
    }

    return 0;
  }

  public dispose(): void {
    this.inFlightByRepo.clear();
    this.lastFetchByRepo.clear();
  }
}
