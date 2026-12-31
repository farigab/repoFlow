import * as vscode from 'vscode';

interface RefreshCoordinatorDeps {
  clearTransientCaches: () => void;
  invalidateBlameCache: () => void;
  refreshBranchTree: () => void;
  refreshGraph: () => Promise<void>;
  refreshLocal: () => Promise<void>;
  output: Pick<vscode.OutputChannel, 'appendLine'>;
}

export class RefreshCoordinator implements vscode.Disposable {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private inFlight = false;
  private pending = false;
  private scope = 0;
  private disposed = false;

  public constructor(
    private readonly deps: RefreshCoordinatorDeps,
    private readonly debounceMs = 250
  ) { }

  public requestRefresh(reason = 'unknown'): void {
    if (this.disposed) {
      return;
    }

    if (reason !== 'pending') this.scope = Math.max(this.scope,
      reason === 'local' ? 1 : reason === 'auto-fetch' || reason === 'refs' ? 2 : 3);
    if (this.timer) {
      clearTimeout(this.timer);
    }

    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.runRefresh();
    }, this.debounceMs);
  }

  public dispose(): void {
    this.disposed = true;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
  }

  private async runRefresh(): Promise<void> {
    if (this.disposed) {
      return;
    }

    if (this.inFlight) {
      this.pending = true;
      return;
    }

    this.inFlight = true;
    const scope = this.scope;
    this.scope = 0;
    const started = Date.now();
    try {
      this.deps.clearTransientCaches();
      if (scope === 1) {
        await this.deps.refreshLocal();
        return;
      }
      if (scope === 3) this.deps.invalidateBlameCache();
      this.deps.refreshBranchTree();
      await this.deps.refreshGraph();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.deps.output.appendLine(`[refresh-coordinator] ${message}`);
    } finally {
      this.deps.output.appendLine(`[performance] Refresh ${['', 'working tree', 'refs', 'full'][scope]}: ${Date.now() - started} ms`);
      this.inFlight = false;
      if (this.pending) {
        this.pending = false;
        this.requestRefresh('pending');
      }
    }
  }
}
