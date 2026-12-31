import { monitorHead } from './HeadMonitor';
import * as vscode from 'vscode';

const GIT_WATCH_PATTERNS = [
  '**/.git/HEAD',
  '**/.git/ORIG_HEAD',       // ← reset, merge, rebase
  '**/.git/FETCH_HEAD',      // ← fetch/pull
  '**/.git/MERGE_HEAD',
  '**/.git/CHERRY_PICK_HEAD',
  '**/.git/REVERT_HEAD',
  '**/.git/BISECT_LOG',

  // Index e refs
  '**/.git/index',
  '**/.git/refs/**',
  '**/.git/packed-refs',     // ← pack-refs compacta as refs

  // Stash
  '**/.git/stash',           // ← stash push/pop/drop

  // Operações em progresso
  '**/.git/rebase-merge/**',
  '**/.git/rebase-apply/**',
  '**/.git/sequencer/**',    // ← cherry-pick/revert em sequência

  // Worktrees e config
  '**/.git/worktrees/**',
  '**/.git/config',          // ← remote add/remove, tracking branch
  '**/.git/COMMIT_EDITMSG',
] as const;

export function registerGitWatchers(
  onChanged: (scope?: 'local' | 'refs' | 'head') => void,
  subscriptions: vscode.ExtensionContext['subscriptions']
): void {
  for (const pattern of GIT_WATCH_PATTERNS) {
    const watcher = vscode.workspace.createFileSystemWatcher(pattern);
    const notify = (uri: vscode.Uri) => {
      if (uri.path.endsWith('.lock')) return;
      onChanged(pattern.endsWith('/index') ? 'local' :
        pattern.endsWith('/FETCH_HEAD') || uri.path.includes('/refs/remotes/') ? 'refs' : undefined);
    };
    watcher.onDidChange(notify, undefined, subscriptions);
    watcher.onDidCreate(notify, undefined, subscriptions);
    watcher.onDidDelete(notify, undefined, subscriptions);
    subscriptions.push(watcher);
  }

  type Repository = {
    rootUri: vscode.Uri;
    state: { HEAD?: unknown; refs?: unknown; remotes?: unknown; onDidChange: vscode.Event<unknown> };
  };
  type API = { repositories: Repository[]; onDidOpenRepository: vscode.Event<Repository>; onDidCloseRepository: vscode.Event<Repository> };
  const attached = new Map<Repository, vscode.Disposable>();
  const checks = new Set<() => Promise<void>>();
  let disposed = false;
  const attach = (repo: Repository) => {
    if (disposed || attached.has(repo)) return;
    const signature = () => JSON.stringify([repo.state.HEAD, repo.state.refs, repo.state.remotes]);
    let previous = signature();
    const listener = repo.state.onDidChange(() => {
      const current = signature();
      onChanged(current === previous ? 'local' : undefined);
      previous = current;
    });
    const pending = monitorHead(repo.rootUri.fsPath, () => onChanged('head')).catch(() => undefined);
    const subscription = { dispose() {
      listener.dispose();
      attached.delete(repo);
      void pending.then(monitor => { if (monitor) { checks.delete(monitor.check); monitor.dispose(); } });
    } };
    attached.set(repo, subscription);
    void pending.then(monitor => {
      if (!monitor || attached.get(repo) !== subscription) return;
      checks.add(monitor.check);
      void monitor.check();
    });
  };
  const check = () => { for (const read of checks) void read(); };
  subscriptions.push({ dispose() { disposed = true; for (const item of attached.values()) item.dispose(); } },
    vscode.window.onDidChangeWindowState(state => { if (state.focused) check(); }),
    vscode.window.onDidEndTerminalShellExecution(({ execution }) => {
      if (/\bgit(?:\.exe)?\b.*\b(?:checkout|switch|branch|worktree)\b/i.test(execution.commandLine.value)) check();
    }));
  const git = vscode.extensions.getExtension<{ getAPI(version: number): API }>('vscode.git');
  void git?.activate().then(exports => {
    if (disposed) return;
    const api = exports.getAPI(1);
    api.repositories.forEach(attach);
    subscriptions.push(api.onDidOpenRepository(repo => { attach(repo); onChanged(); }),
      api.onDidCloseRepository(repo => { attached.get(repo)?.dispose(); onChanged(); }));
  }, () => { /* The workspace file watchers remain active without the native Git extension. */ });
}
