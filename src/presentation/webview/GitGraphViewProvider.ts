import { diffTotals, sensitiveFiles } from '../../infrastructure/git/WorkflowSafety';
import { GitCommandRunner } from '../../infrastructure/git/GitCommandRunner';
import { historyTool } from './HistoryTools';
import * as path from 'node:path';
import { readFile } from 'node:fs/promises';
import * as vscode from 'vscode';
import { CommitAnalysisService } from '../../application/analysis/CommitAnalysisService';
import type { GitFetchCoordinator } from '../../application/fetch/GitFetchCoordinator';
import type { GraphFilters, GraphSnapshot } from '../../core/models';
import type { GitRepository } from '../../core/ports/GitRepository';
import { assertCommitHash, assertSafeRelativeGitPath } from '../../shared/gitInputValidation';
import type { ExtensionToWebviewMessage, WebviewToExtensionMessage } from '../../shared/protocol';
import { buildRepoStatusBarText, buildRepoSummary } from '../../shared/repoSummary';
import { GitGraphHostServices } from './GitGraphHostServices';
import type { MessageHandlerMap } from './GitGraphMessageTypes';
import { renderHtml } from './GitGraphRenderer';
import { GitHubIntegration } from './GitHubIntegration';
import { RepoMessageHandlers } from './RepoMessageHandlers';
import { StashMessageHandlers } from './StashMessageHandlers';
import { WorktreeMessageHandlers } from './WorktreeMessageHandlers';

export class GitGraphViewProvider implements vscode.WebviewViewProvider {
  public static readonly viewType = 'repoFlow.graphPanel';
  public static readonly viewId = 'repoFlow.graphView';

  private readonly sendPreferences: () => Promise<void>;
  private readonly host: GitGraphHostServices;
  private readonly messageHandlers: MessageHandlerMap;
  private currentPanel?: vscode.WebviewPanel;
  private currentView?: vscode.WebviewView;
  private viewDisposables: vscode.Disposable[] = [];
  private panelDisposables: vscode.Disposable[] = [];
  private filters: GraphFilters = {
    includeRemotes: true,
    limit: 200
  };
  private historyLimit = 200;
  private selectedCommitHash?: string;
  private pendingRevealHash?: string;
  private graphRequest?: AbortController;
  private fileThemeIcons?: Record<string, string>;

  public rememberRepository?: (root: string, branch?: string) => void;
  public readonly github: GitHubIntegration;
  private readonly extensionUri: vscode.Uri;

  public constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly repository: GitRepository,
    fetchCoordinator: GitFetchCoordinator,
    private readonly output: vscode.OutputChannel,
    private readonly repoStatusBar?: vscode.StatusBarItem,
    private readonly onRepositoryChanged?: (scope?: 'local' | 'refs') => void,
    commitAnalysis = new CommitAnalysisService(repository, output)
  ) {
    this.extensionUri = context.extensionUri;
    const postMessage = (message: ExtensionToWebviewMessage) => this.postMessage(message);
    const refresh = () => this.refresh();
    this.host = new GitGraphHostServices({
      repository,
      output,
      postMessage,
      refresh,
      onRepositoryChanged: this.onRepositoryChanged
    });

    const github = this.github = new GitHubIntegration(context.globalState, context.workspaceState, postMessage, commitAnalysis, repository, refresh, line => output.appendLine(line));
    context.subscriptions.push(github, vscode.window.onDidChangeWindowState(state => {
      if (!state.focused) github.pausePolling();
      else if (this.currentPanel?.visible || this.currentView?.visible) void this.postMessage({ type: 'resumePolling' });
    }));
    github.registerEditor(context);
    context.subscriptions.push(
      vscode.workspace.registerTextDocumentContentProvider(github.diffs.scheme, github.diffs),
      vscode.workspace.onDidCloseTextDocument(doc => github.diffs.release(doc.uri))
    );
    context.subscriptions.push(vscode.authentication.onDidChangeSessions(event => {
      if (event.provider.id === 'github') void github.check();
    }));
    const preferences = () => {
      const config = vscode.workspace.getConfiguration('repoFlow');
      return postMessage({ type: 'preferences', payload: { compact: config.get('appearance.compact', false), prefetch: config.get('performance.prefetch', true) } });
    };
    context.subscriptions.push(vscode.workspace.onDidChangeConfiguration(e => { if (e.affectsConfiguration('repoFlow')) void preferences(); }));
    this.sendPreferences = preferences;
    this.messageHandlers = {
      ...github.handlers(),
      activityDays: async ({ root, request }) => {
        const counts: Record<string, number> = {};
        try {
          if (root !== await repository.resolveRepositoryRoot()) throw new Error('Repository changed.');
          const raw = await new GitCommandRunner(output).run(root, ['log', '--branches', '--remotes', '--since=1 year ago', '--date=short', '--format=%cd']);
          for (const date of raw.split('\n')) if (date) counts[date] = (counts[date] ?? 0) + 1;
          await postMessage({ type: 'activityResult', payload: { request, counts } });
        } catch { await postMessage({ type: 'activityResult', payload: { request, counts, error: 'Could not read activity.' } }); }
      },
      workspaceTool: async ({ tool, root, hash, path: file, staged, day }) => {
        if (root !== await repository.resolveRepositoryRoot()) throw new Error('Repository changed. Refresh History.');
        if (tool === 'focus' || tool === 'exitFocus') {
          let focusRef: string | undefined;
          if (tool === 'focus') {
            const branches = await repository.getBranches(root);
            const choice = await vscode.window.showQuickPick(branches.map(branch => ({
              label: (branch.remote ? '$(cloud) ' : '$(git-branch) ') + branch.shortName,
              description: branch.current ? 'Current branch' : branch.remote ? 'Remote' : 'Local',
              ref: branch.name
            })), { title: 'Focus Mode', placeHolder: 'Follow the first-parent history of a branch without checking it out' });
            if (!choice || root !== await repository.resolveRepositoryRoot()) return;
            focusRef = choice.ref;
          }
          if (!this.filters.focusRef) this.historyLimit = this.filters.limit;
          this.filters = { ...this.filters, focusRef, limit: focusRef ? 200 : this.historyLimit };
          await this.refresh();
          return;
        }
        if (tool === 'bisect' || tool === 'submodules') await vscode.commands.executeCommand('repoFlow.' + tool, root);
        if (tool === 'ignore') {
          const uri = file ? vscode.Uri.file(path.join(root, assertSafeRelativeGitPath(file))) : undefined;
          await vscode.commands.executeCommand('repoFlow.ignore', uri);
        }
        if (tool === 'settings') await vscode.commands.executeCommand('workbench.action.openSettings', '@ext:farigab.repoflow');
        if (['tags', 'bookmarks', 'quickSwitch', 'health', 'checkpoint', 'multiPick', 'heatmap'].includes(tool)) await vscode.commands.executeCommand('repoFlow.' + tool, day);
        if (tool === 'favoriteCommit' && hash) await vscode.commands.executeCommand('repoFlow.favoriteCommit', assertCommitHash(hash));
        if (tool === 'stage' && file) {
          const uri = vscode.Uri.file(path.join(root, assertSafeRelativeGitPath(file)));
          type NativeGit = { getAPI(version: 1): { toGitUri(uri: vscode.Uri, ref: string): vscode.Uri } };
          const git = (await vscode.extensions.getExtension<NativeGit>('vscode.git')?.activate())?.getAPI(1);
          if (!git) throw new Error('Enable the built-in Git extension to stage ranges.');
          const changes = await repository.getLocalChanges(root);
          const entry = (staged ? changes.staged : changes.unstaged).find(item => item.path === file);
          if (!entry) throw new Error('File status changed. Refresh Local Changes.');
          if (staged && entry.indexStatus === 'M') {
            await vscode.commands.executeCommand('vscode.diff', git.toGitUri(uri, 'HEAD'), git.toGitUri(uri, ''),
              path.basename(file) + ' (Index)');
          } else {
            await vscode.commands.executeCommand('git.openChange', uri);
          }
          vscode.window.setStatusBarMessage('Select changed lines in the diff and choose Stage Selected Ranges or Unstage Selected Ranges.', 7000);
        }
      },
      localBatch: async ({ root, paths, staged }) => {
        if (root !== await repository.resolveRepositoryRoot() || !Array.isArray(paths) || !paths.length || typeof staged !== 'boolean') throw new Error('Invalid selection.');
        await this.host.withBusy((staged ? 'Unstaging ' : 'Staging ') + paths.length + ' files',
          () => repository.updateIndex(root, staged, paths));
        this.onRepositoryChanged?.('local');
      },
      changeStats: async ({ root, request }) => {
        if (root !== await repository.resolveRepositoryRoot()) return;
        const runner = new GitCommandRunner(output);
        const parts = await Promise.all([true, false].map(async staged => {
          const stats = diffTotals(await runner.run(root, ['diff', '--no-ext-diff', '--no-textconv', '--numstat', ...(staged ? ['--cached'] : [])]));
          return (staged ? 'Staged' : 'Unstaged') + ' +' + stats.added + ' −' + stats.removed + (stats.binaries ? ' · Binary ' + stats.binaries : '');
        }));
        await postMessage({ type: 'changeTotals', payload: { request, summary: parts.join('   ·   ') } });
      },
      smartCommit: async ({ root, action, request, message, amend }) => {
        const runner = new GitCommandRunner(output);
        try {
          if (root !== await repository.resolveRepositoryRoot()) throw new Error('Repository changed. Reopen Smart commit.');
          const history = () => runner.run(root, ['log', '-20', '--format=%s'], { logErrors: false }).catch(() => '');
          if (action === 'history') {
            await postMessage({ type: 'commitReply', payload: { request, messages: [...new Set((await history()).split('\n').filter(Boolean))] } });
            return;
          }
          if (action === 'draft') {
            const staged = await runner.run(root, ['diff', '--cached', '--name-only', '-z']);
            if (sensitiveFiles(staged.split('\0')).length) throw new Error('Unstage potentially sensitive files before drafting with Copilot.');
            const diff = await runner.run(root, ['diff', '--cached', '--no-ext-diff', '--no-textconv']);
            if (!diff) throw new Error('Stage changes first.');
            const suggestion = await commitAnalysis.draftCommit((await history()).slice(0, 2000), diff.slice(0, 18000));
            await postMessage({ type: 'commitReply', payload: { request, suggestion } });
            return;
          }
          if (action !== 'commit' || !message?.trim()) throw new Error('Enter a commit message.');
          if (amend && !await vscode.window.showWarningMessage('Replace the latest commit with the staged changes?', { modal: true }, 'Amend')) throw new Error('Amend canceled.');
          await repository.commit(root, message.trim(), amend);
          await postMessage({ type: 'commitReply', payload: { request } });
          this.onRepositoryChanged?.();
        } catch (e) {
          await postMessage({ type: 'commitReply', payload: { request, error: e instanceof Error ? e.message : 'Commit failed.' } });
        }
      },
      historyTool: input => historyTool(input, repository, output, refresh),
      warmCommit: async input => {
        if (input.repoRoot === await repository.resolveRepositoryRoot()) {
          await repository.getCommitDetail(input.repoRoot, assertCommitHash(input.commitHash)).catch(() => undefined);
        }
      },
      ...new RepoMessageHandlers({
        commitAnalysis,
        repository,
        fetchCoordinator,
        host: this.host,
        output,
        getFilters: () => this.filters,
        setFilters: (filters) => { this.filters = filters; },
        setSelectedCommitHash: (commitHash) => { this.selectedCommitHash = commitHash; },
        refresh,
        postMessage
      }).handlers(),
      ...new StashMessageHandlers({
        repository,
        host: this.host,
        output,
        postMessage
      }).handlers(),
      ...new WorktreeMessageHandlers({
        repository,
        host: this.host,
        output,
        postMessage
      }).handlers()
    };
  }

  public resolveWebviewView(
    webviewView: vscode.WebviewView,
    _context: vscode.WebviewViewResolveContext,
    _token: vscode.CancellationToken
  ): void {
    this.currentView = webviewView;

    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [
        vscode.Uri.joinPath(this.extensionUri, 'dist', 'webview'),
        vscode.Uri.joinPath(this.extensionUri, 'media')
      ]
    };

    webviewView.webview.html = renderHtml(this.extensionUri, webviewView.webview);

    webviewView.webview.onDidReceiveMessage(
      (message: WebviewToExtensionMessage) => { void this.handleMessage(message); },
      undefined,
      this.viewDisposables
    );
    this.viewDisposables.push(vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('workbench.iconTheme')) void this.updateFileThemeIcons();
    }));

    webviewView.onDidDispose(() => {
      this.currentView = undefined;
      if (!this.currentPanel) { this.graphRequest?.abort(); this.repository.releaseHistory(); }
      for (const disposable of this.viewDisposables) { disposable.dispose(); }
      this.viewDisposables = [];
    }, undefined, this.viewDisposables);

    webviewView.onDidChangeVisibility(() => {
      if (webviewView.visible) {
        void this.refresh();
      }
    }, undefined, this.viewDisposables);
  }

  public async openOrReveal(preferred?: string): Promise<boolean> {
    const roots = await this.repository.getRepositoryRoots();
    if (roots.length === 0) {
      throw new Error('No Git repository found in the current workspace.');
    }

    let selectedRoot = roots[0]!;
    if (preferred && !roots.includes(preferred)) throw new Error('Repository is no longer open.');
    if (preferred) selectedRoot = preferred;
    else if (roots.length > 1) {
      const items = roots.map((root) => {
        const folderName = root.split(/[\\/]/).filter(Boolean).pop() ?? root;
        const relativePath = vscode.workspace.workspaceFolders
          ?.map((folder) => {
            const workspacePath = folder.uri.fsPath;
            return root.toLowerCase().startsWith(`${workspacePath.toLowerCase()}${path.sep}`)
              ? path.relative(workspacePath, root)
              : undefined;
          })
          .find((value) => value !== undefined);
        return { label: folderName, description: relativePath ?? root, repoRoot: root };
      });
      const choice = await vscode.window.showQuickPick(items, {
        title: 'Git Graph Explorer — Choose repository',
        placeHolder: 'Select which repository to show in the graph'
      });
      if (!choice) {
        return false;
      }
      selectedRoot = choice.repoRoot;
    }

    await this.repository.setSelectedRepositoryRoot(selectedRoot);
    this.onRepositoryChanged?.();
    this.selectedCommitHash = undefined;
    this.filters = { includeRemotes: true, limit: 200 };

    if (this.currentPanel) {
      this.currentPanel.reveal(vscode.ViewColumn.One);
      void this.refresh();
      return true;
    }

    const panel = vscode.window.createWebviewPanel(
      GitGraphViewProvider.viewType,
      'Git Graph Explorer',
      vscode.ViewColumn.One,
      {
        enableScripts: true,
        enableFindWidget: false,
        retainContextWhenHidden: true,
        localResourceRoots: [
          vscode.Uri.joinPath(this.extensionUri, 'dist', 'webview'),
          vscode.Uri.joinPath(this.extensionUri, 'media')
        ]
      }
    );

    panel.iconPath = new vscode.ThemeIcon('git-branch');
    panel.webview.html = renderHtml(this.extensionUri, panel.webview);

    panel.webview.onDidReceiveMessage(
      (message: WebviewToExtensionMessage) => { void this.handleMessage(message); },
      undefined,
      this.panelDisposables
    );
    this.panelDisposables.push(vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('workbench.iconTheme')) void this.updateFileThemeIcons();
    }));

    panel.onDidDispose(() => {
      this.currentPanel = undefined;
      if (!this.currentView?.visible) {
        this.graphRequest?.abort();
        this.repository.releaseHistory();
      }
      for (const disposable of this.panelDisposables) { disposable.dispose(); }
      this.panelDisposables = [];
    }, undefined, this.panelDisposables);

    let wasVisible = panel.visible;
    panel.onDidChangeViewState(() => {
      if (panel.visible && !wasVisible) void this.refresh();
      if (!panel.visible && !this.currentView?.visible) this.github.pausePolling();
      wasVisible = panel.visible;
    }, undefined, this.panelDisposables);

    this.currentPanel = panel; // The webview requests its first snapshot on ready.
    return true;
  }

  public async openAndRevealCommit(commitHash: string, preferred?: string): Promise<void> {
    const trustedCommitHash = assertCommitHash(commitHash);
    if (!await this.openOrReveal(preferred)) {
      return;
    }
    this.selectedCommitHash = trustedCommitHash;
    this.filters = { ...this.filters, focusRef: undefined };
    this.pendingRevealHash = trustedCommitHash;
    void this.refresh();
  }

  public async refreshLocal(): Promise<void> {
    const repoRoot = await this.repository.resolveRepositoryRoot();
    const localChanges = await this.repository.getLocalChanges(repoRoot);
    if (this.repoStatusBar) {
      this.repoStatusBar.text = buildRepoStatusBarText(localChanges);
      this.repoStatusBar.tooltip = buildRepoSummary(localChanges);
    }
    await this.postMessage({ type: 'workingTreeChanged', payload: { repoRoot, localChanges } });
  }

  public async refresh(): Promise<void> {
    if (!this.currentPanel && !this.currentView?.visible) {
      await this.refreshStatusBarOnly();
      return;
    }

    this.graphRequest?.abort();
    const controller = new AbortController();
    this.graphRequest = controller;
    const isCurrentRefresh = () => !controller.signal.aborted;
    let received = false;
    const indicator = setTimeout(() => { if (isCurrentRefresh()) void this.postMessage({ type: 'syncing', payload: true }); }, 350);

    // Keep the existing graph interactive while fetching a new snapshot.
    try {
      let snapshot = await this.repository.getGraph(this.filters, controller.signal);
      if (!isCurrentRefresh()) return;

      while (
        this.pendingRevealHash
        && snapshot.hasMore
        && !snapshot.rows.some((row) => row.commit.hash === this.pendingRevealHash)
      ) {
        this.filters = { ...this.filters, limit: this.filters.limit + 200 };
        snapshot = await this.repository.getGraph(this.filters, controller.signal);
        if (!isCurrentRefresh()) return;
      }

      this.filters = snapshot.filters;
      received = true;
      this.rememberRepository?.(snapshot.repoRoot, snapshot.localChanges.currentBranch);
      await this.postMessage({ type: 'graphSnapshot', payload: snapshot });
      if (!snapshot.filters.focusRef && snapshot.filters.limit === 200 && !snapshot.filters.author && !snapshot.filters.search && snapshot.filters.includeRemotes) {
        // Keep the initial history only. Never persist remote URLs, hooks or working files.
        const preview: GraphSnapshot = { ...snapshot, cachedPreview: true,
          rows: snapshot.rows.map(row => ({ ...row, commit: { ...row.commit, authorEmail: '', isDirtyHead: false } })),
          repoConfig: { userName: '', userEmail: '', hooksPath: '', hookScripts: [], remotes: [] },
          localChanges: { currentBranch: snapshot.localChanges.currentBranch, ahead: 0, behind: 0,
            staged: [], unstaged: [], conflicted: [], rebaseBackups: [] }
        };
        if (this.context.workspaceState.get<GraphSnapshot>('history.preview.v1')?.generatedAt !== preview.generatedAt) {
          const bounded = JSON.stringify(preview).length < 750000 ? preview : undefined;
          void this.context.workspaceState.update('history.preview.v1', bounded);
        }
      }

      if (this.repoStatusBar) {
        const status = snapshot.localChanges;
        this.repoStatusBar.text = buildRepoStatusBarText(status);
        this.repoStatusBar.tooltip = buildRepoSummary(status);
      }

      const revealedCommitHash = this.pendingRevealHash;
      const canRevealCommit = revealedCommitHash
        ? snapshot.rows.some((row) => row.commit.hash === revealedCommitHash)
        : false;

      if (revealedCommitHash && canRevealCommit) {
        await this.postMessage({ type: 'revealCommit', payload: { commitHash: revealedCommitHash } });
        this.pendingRevealHash = undefined;
      }

      if (canRevealCommit && this.selectedCommitHash) {
        const selected = this.selectedCommitHash;
        const detail = await this.repository.getCommitDetail(snapshot.repoRoot, selected, controller.signal);
        if (!isCurrentRefresh() || selected !== this.selectedCommitHash) return;
        await this.postMessage({ type: 'commitDetail', payload: detail });
      }
    } catch (error) {
      if (!isCurrentRefresh()) return;
      const message = error instanceof Error ? error.message : 'Could not load repository history.';
      if (received) await this.host.postNotification('error', message);
      else await this.postMessage({ type: 'graphError', payload: { message } });
    } finally {
      clearTimeout(indicator);
      if (isCurrentRefresh()) {
        void this.postMessage({ type: 'syncing', payload: false });
        this.graphRequest = undefined;
      }
    }
  }

  private async refreshStatusBarOnly(): Promise<void> {
    if (!this.repoStatusBar) {
      return;
    }

    try {
      const repoRoot = await this.repository.resolveRepositoryRoot();
      const status = await this.repository.getLocalChanges(repoRoot);
      this.repoStatusBar.text = buildRepoStatusBarText(status);
      this.repoStatusBar.tooltip = buildRepoSummary(status);
    } catch {
      // Not in a git repository.
    }
  }

  private async handleMessage(message: WebviewToExtensionMessage): Promise<void> {
    try {
      if (message.type === 'ready') {
        void this.sendPreferences();
        await this.updateFileThemeIcons();
        const preview = this.context.workspaceState.get<GraphSnapshot>('history.preview.v1');
        if (preview && !this.filters.focusRef && this.filters.limit === 200 && !this.filters.author && !this.filters.search && this.filters.includeRemotes
            && Date.now() - Date.parse(preview.generatedAt) < 86400000
            && preview.repoRoot === await this.repository.resolveRepositoryRoot().catch(() => '')) {
          await this.postMessage({ type: 'syncing', payload: true });
          await this.postMessage({ type: 'graphSnapshot', payload: preview });
        }
      }
      const handler = this.messageHandlers[message.type];
      if (handler) {
        const payload = (message as WebviewToExtensionMessage & { payload?: unknown }).payload;
        await (handler as (payload: unknown) => Promise<void>)(payload);
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.output.appendLine(`[webview-message] ${message.type}: ${errorMessage}`);
      if (message.type === 'compareBranches' || message.type === 'loadRebaseReview' || message.type === 'selectCommit'
          || message.type === 'loadRebasePlan' || message.type === 'loadPullRequestTemplates') {
        const payload = message.payload;
        const key = 'commitHash' in payload ? payload.commitHash : 'targetRef' in payload
          ? JSON.stringify([payload.baseRef, payload.targetRef]) : 'baseRef' in payload ? payload.baseRef : '';
        await this.postMessage({ type: 'readError', payload: { request: message.type, root: payload.repoRoot, key, message: errorMessage } });
        return;
      }
      if (message.type === 'listStashes' || message.type === 'listWorktrees' || message.type === 'listUndoEntries') {
        await this.postMessage({ type: 'listFailed', payload: { request: message.type, message: errorMessage } });
        return;
      }
      await this.host.postNotification('error', errorMessage);
    }
  }

  private async updateFileThemeIcons(): Promise<void> {
    this.fileThemeIcons = await this.loadActiveFileThemeIcons();
    await this.postMessage({ type: 'fileIconTheme', payload: { icons: this.fileThemeIcons } });
  }

  private async loadActiveFileThemeIcons(): Promise<Record<string, string>> {
    const themeId = vscode.workspace.getConfiguration('workbench').get<string>('iconTheme');
    if (!themeId || themeId === 'vs-minimal' || themeId === 'vs-seti') return {};
    const themeExtension = vscode.extensions.all.find((extension) => {
      const themes = extension.packageJSON?.contributes?.iconThemes as Array<{ id?: string; path?: string }> | undefined;
      return themes?.some((theme) => theme.id === themeId);
    });
    const theme = (themeExtension?.packageJSON?.contributes?.iconThemes as Array<{ id?: string; path?: string }> | undefined)
      ?.find((item) => item.id === themeId);
    if (!themeExtension || !theme?.path) return {};

    try {
      const themePath = path.resolve(themeExtension.extensionPath, theme.path);
      const definition = JSON.parse(await readFile(themePath, 'utf8')) as {
        iconDefinitions?: Record<string, { iconPath?: string }>;
        fileExtensions?: Record<string, string>;
        fileNames?: Record<string, string>;
      };
      const iconData = new Map<string, string>();
      for (const [id, icon] of Object.entries(definition.iconDefinitions ?? {})) {
        if (!icon.iconPath) continue;
        const iconPath = path.resolve(path.dirname(themePath), icon.iconPath);
        const relativePath = path.relative(themeExtension.extensionPath, iconPath);
        if (relativePath === '..' || relativePath.startsWith(`..${path.sep}`) || path.isAbsolute(relativePath)) continue;
        const mime = ({ '.svg': 'image/svg+xml', '.png': 'image/png', '.gif': 'image/gif', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' } as Record<string, string>)[path.extname(iconPath).toLowerCase()];
        if (!mime) continue;
        const bytes = await readFile(iconPath);
        iconData.set(id, `data:${mime};base64,${bytes.toString('base64')}`);
      }
      const mapped: Record<string, string> = {};
      for (const [extension, iconId] of Object.entries(definition.fileExtensions ?? {})) {
        const data = iconData.get(iconId);
        if (data) mapped[`ext:${extension.toLowerCase()}`] = data;
      }
      for (const [name, iconId] of Object.entries(definition.fileNames ?? {})) {
        const data = iconData.get(iconId);
        if (data) mapped[`name:${name.toLowerCase()}`] = data;
      }
      return mapped;
    } catch (error) {
      this.output.appendLine(`[file-icon-theme] Could not load '${themeId}': ${String(error)}`);
      return {};
    }
  }

  private async postMessage(message: ExtensionToWebviewMessage): Promise<void> {
    const sends: Array<Thenable<boolean>> = [];
    if (this.currentView?.visible) {
      sends.push(this.currentView.webview.postMessage(message));
    }
    if (this.currentPanel != null) {
      sends.push(this.currentPanel.webview.postMessage(message));
    }
    await Promise.all(sends);
  }
}
