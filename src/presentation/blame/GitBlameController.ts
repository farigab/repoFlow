import * as path from 'node:path';
import * as vscode from 'vscode';
import type { BlameEntry, CommitFileChange, CommitStats, DiffRequest, RepoGitConfig } from '../../core/models';
import { GitRepository } from '../../core/ports';
import {
  assertCommitHash,
  assertSafeAbsoluteFsPath,
  assertSafeRelativeGitPath
} from '../../shared/gitInputValidation';

// ─── helpers ────────────────────────────────────────────────────────────────

const dateFormatter = new Intl.DateTimeFormat('en-US', {
  dateStyle: 'medium',
  timeStyle: 'short'
});
const countFormatter = new Intl.NumberFormat();

function pluralize(n: number, unit: string): string {
  return `${n} ${unit}${n === 1 ? '' : 's'} ago`;
}

function formatRelativeDate(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const minutes = Math.floor(diffMs / 60_000);
  const hours = Math.floor(diffMs / 3_600_000);
  const days = Math.floor(diffMs / 86_400_000);
  const weeks = Math.floor(days / 7);
  const months = Math.floor(days / 30);
  const years = Math.floor(days / 365);

  if (minutes < 1) { return 'just now'; }
  if (minutes < 60) { return pluralize(minutes, 'minute'); }
  if (hours < 24) { return pluralize(hours, 'hour'); }
  if (days < 7) { return pluralize(days, 'day'); }
  if (weeks < 5) { return pluralize(weeks, 'week'); }
  if (years < 1) { return pluralize(Math.min(months, 11), 'month'); }
  return pluralize(years, 'year');
}

function truncate(text: string, maxLen: number): string {
  return text.length > maxLen ? text.slice(0, maxLen) + '\u2026' : text;
}

function buildGitHubCommitUrl(remotes: RepoGitConfig['remotes'], commitHash: string): string | undefined {
  for (const remote of remotes) {
    const httpsMatch = /https?:\/\/github\.com\/([^/]+\/[^/.]+?)(?:\.git)?\/?$/.exec(remote.url);
    if (httpsMatch) {
      return `https://github.com/${httpsMatch[1]}/commit/${commitHash}`;
    }

    const sshMatch = /git@github\.com:([^/]+\/[^/.]+?)(?:\.git)?\/?$/.exec(remote.url);
    if (sshMatch) {
      return `https://github.com/${sshMatch[1]}/commit/${commitHash}`;
    }
  }

  return undefined;
}

// ─── decoration types ────────────────────────────────────────────────────────

const UNCOMMITTED_HASH_PREFIX = '0000000';

const BLAME_DECORATION = vscode.window.createTextEditorDecorationType({
  after: {
    margin: '0 0 0 3ch',
    color: new vscode.ThemeColor('editorCodeLens.foreground'),
    fontStyle: 'normal',
    fontWeight: 'normal',
  },
  rangeBehavior: vscode.DecorationRangeBehavior.ClosedClosed,
});

// ─── controller ─────────────────────────────────────────────────────────────

interface BlameCacheEntry {
  headHash: string;
  /** 0-based index → BlameEntry for line (lineNumber - 1) */
  start: number;
  byLine: BlameEntry[];
}

interface BlameDiffCommandArgs {
  repoRoot: string;
  filePath: string;
  commitHash: string;
  blamedFilePath?: string;
}

export class GitBlameController implements vscode.Disposable {
  private readonly disposables: vscode.Disposable[] = [];

  /** filePath → cached blame (keyed by HEAD hash for auto-invalidation) */
  private readonly blameCache = new Map<string, BlameCacheEntry>();

  /** commitHash → stats (stable: commit content never changes) */
  private readonly pendingStats = new Map<string, Promise<void>>();
  private readonly statsCache = new Map<string, CommitStats>();

  /** repoRoot → { hash, remotes } */
  private readonly repoMetaCache = new Map<string, { headHash: string; config: RepoGitConfig }>();

  /**
   * Stores the currently decorated line's data per file so the HoverProvider
   * can build the tooltip without re-running git.
   */
  private readonly activeDecoration = new Map<
    string,
    | { line: number; entry: null }
    | { line: number; entry: BlameEntry; config: RepoGitConfig; repoRoot: string; filePath: string; blamedFilePath: string }
  >();

  private currentEditor: vscode.TextEditor | undefined;
  private currentLine = -1;
  private debounceTimer: ReturnType<typeof setTimeout> | undefined;

  public constructor(
    private readonly repository: GitRepository,
    private readonly output: vscode.OutputChannel
  ) {
    this.disposables.push(
      BLAME_DECORATION,
      vscode.window.onDidChangeTextEditorSelection(this.onSelectionChange, this),
      vscode.window.onDidChangeActiveTextEditor(this.onActiveEditorChange, this),
      vscode.languages.registerHoverProvider(
        { scheme: 'file' },
        { provideHover: (doc, pos) => this.provideHover(doc, pos) },
      ),
      vscode.commands.registerCommand('repoFlow.copyBlameHash', async (hash: string) => {
        await vscode.env.clipboard.writeText(assertCommitHash(hash));
        void vscode.window.setStatusBarMessage('Commit hash copied', 2000);
      }),
      vscode.commands.registerCommand('repoFlow.openBlameCommitDiff', async (args: unknown) => {
        try {
          await this.openCommitDiff(args);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          this.output.appendLine(`[blame-diff] ${message}`);
          void vscode.window.showErrorMessage(`Git Graph Explorer: ${message}`);
        }
      }),
      vscode.workspace.onDidCloseTextDocument(doc => {
        this.blameCache.delete(doc.uri.fsPath);
        this.activeDecoration.delete(doc.uri.fsPath);
      }),
      vscode.workspace.onDidSaveTextDocument((doc) => {
        this.blameCache.delete(doc.uri.fsPath);
        if (this.currentEditor?.document === doc) {
          this.currentLine = -1;
          void this.updateBlame(this.currentEditor);
        }
      }),
    );

    this.initialize();
  }

  private initialize(): void {
    const editor = vscode.window.activeTextEditor;
    if (editor) {
      this.currentEditor = editor;
      void this.updateBlame(editor);
      return;
    }

    // Editor not ready yet — wait for the first activation
    const disposable = vscode.window.onDidChangeActiveTextEditor((editor) => {
      disposable.dispose();
      if (editor) {
        this.currentEditor = editor;
        void this.updateBlame(editor);
      }
    });
  }

  /** Call when git state changes (HEAD/index/refs) to invalidate cached blame. */
  public invalidateCache(): void {
    this.blameCache.clear();
    this.repoMetaCache.clear();
    // statsCache is intentionally kept — commit content is immutable
  }

  // ── event handlers ──────────────────────────────────────────────────────

  private onActiveEditorChange(editor: vscode.TextEditor | undefined): void {
    if (this.currentEditor && this.currentEditor !== editor) {
      this.clearDecoration(this.currentEditor);
    }

    this.currentEditor = editor;
    this.currentLine = -1;

    if (editor) {
      void this.updateBlame(editor);
    }
  }

  private onSelectionChange(event: vscode.TextEditorSelectionChangeEvent): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }

    this.debounceTimer = setTimeout(() => {
      void this.updateBlame(event.textEditor);
    }, 100);
  }

  // ── blame update ─────────────────────────────────────────────────────────

  private async updateBlame(editor: vscode.TextEditor): Promise<void> {
    if (editor !== vscode.window.activeTextEditor) return;
    const doc = editor.document;

    if (doc.isUntitled || doc.uri.scheme !== 'file') {
      this.clearDecoration(editor);
      return;
    }

    const line = editor.selection.active.line;
    if (line === this.currentLine && this.currentEditor === editor) {
      return;
    }

    this.currentLine = line;
    this.currentEditor = editor;

    const version = doc.version;
    const current = () => editor === vscode.window.activeTextEditor && editor.selection.active.line === line && !doc.isClosed && doc.version === version;
    const filePath = doc.uri.fsPath;

    try {
      const repoRoot = await this.repository.resolveRepositoryRoot(path.dirname(filePath));
      const headHash = await this.getHeadHash(repoRoot);
      const relativeFilePath = path.relative(repoRoot, filePath).replaceAll('\\', '/');

      const cacheKey = filePath;
      let cached = this.blameCache.get(cacheKey);

      const start = Math.floor(line / 512) * 512;
      if (cached?.headHash !== headHash || cached.start !== start) {
        const entries = await this.repository.getBlame(repoRoot, relativeFilePath, start + 1);

        if (!current()) return;
        const byLine: BlameEntry[] = [];
        for (const entry of entries) {
          byLine[entry.lineNumber - start - 1] = entry;
        }

        cached = { headHash, start, byLine };
        this.blameCache.delete(cacheKey);
        this.blameCache.set(cacheKey, cached);
        if (this.blameCache.size > 12) this.blameCache.delete(this.blameCache.keys().next().value!);
      }

      if (!current()) return;
      const entry = cached.byLine[line - start];

      // Line has no blame data — happens when the document has unsaved changes
      // and the cursor is on a new/modified line that git hasn't seen yet.
      if (!entry) {
        if (doc.isDirty) {
          this.applyUncommittedDecoration(editor, line);
        } else {
          this.clearDecoration(editor);
        }
        return;
      }

      const config = await this.getRepoConfig(repoRoot, headHash);
      if (current()) this.applyDecoration(editor, line, entry, config, repoRoot, relativeFilePath);
    } catch (err) {
      if (!current()) return;
      this.output.appendLine(`[blame] ${err instanceof Error ? err.message : String(err)}`);
      this.clearDecoration(editor);
    }
  }

  private async fetchStats(
    entry: BlameEntry,
    repoRoot: string,
  ): Promise<void> {
    try {
      const stats = await this.repository.getCommitStats(repoRoot, entry.commitHash);
      this.statsCache.set(entry.commitHash, stats);
      if (this.statsCache.size > 256) this.statsCache.delete(this.statsCache.keys().next().value!);
    } catch {
      // stats are optional — swallow silently
    }
  }

  // ── decoration rendering ─────────────────────────────────────────────────

  private applyDecoration(
    editor: vscode.TextEditor,
    line: number,
    entry: BlameEntry,
    config: RepoGitConfig,
    repoRoot: string,
    filePath: string,
  ): void {
    if (entry.commitHash.startsWith(UNCOMMITTED_HASH_PREFIX)) {
      this.applyUncommittedDecoration(editor, line);
      return;
    }

    const author = truncate(entry.authorName.trim() || 'Unknown author', 24);
    const summary = truncate(entry.commitMessage.trim().split('\n')[0], 52);
    const contentText = [author, formatRelativeDate(entry.committedAt), summary].filter(Boolean).join('  ·  ');

    const lineLength = editor.document.lineAt(line).text.length;
    const range = new vscode.Range(line, lineLength, line, lineLength);

    this.activeDecoration.set(editor.document.uri.fsPath, {
      line,
      entry,
      config,
      repoRoot,
      filePath,
      blamedFilePath: entry.filePath || filePath
    });

    editor.setDecorations(BLAME_DECORATION, [
      {
        range,
        renderOptions: { after: { contentText } },
      },
    ]);
  }

  private applyUncommittedDecoration(editor: vscode.TextEditor, line: number): void {
    this.activeDecoration.set(editor.document.uri.fsPath, { line, entry: null });
    const lineLength = editor.document.lineAt(line).text.length;
    const range = new vscode.Range(line, lineLength, line, lineLength);
    editor.setDecorations(BLAME_DECORATION, [
      {
        range,
        renderOptions: { after: { contentText: 'Uncommitted changes' } }
      },
    ]);
  }

  private clearDecoration(editor: vscode.TextEditor): void {
    this.activeDecoration.delete(editor.document.uri.fsPath);
    editor.setDecorations(BLAME_DECORATION, []);
  }

  // ── hover provider ───────────────────────────────────────────────────────

  private async provideHover(
    document: vscode.TextDocument,
    position: vscode.Position,
  ): Promise<vscode.Hover | undefined> {
    const active = this.activeDecoration.get(document.uri.fsPath);
    if (active?.line !== position.line) {
      return undefined;
    }

    const range = document.lineAt(position.line).range;
    if (active.entry === null) {
      return new vscode.Hover(new vscode.MarkdownString('$(edit) **Uncommitted changes**', true), range);
    }

    const { entry, config, repoRoot, filePath, blamedFilePath } = active;
    // Only inspect the commit when the hover opens, sharing concurrent requests.
    if (!this.statsCache.has(entry.commitHash)) {
      const request = this.pendingStats.get(entry.commitHash) ?? this.fetchStats(entry, repoRoot)
        .finally(() => this.pendingStats.delete(entry.commitHash));
      this.pendingStats.set(entry.commitHash, request);
      await request;
      if (active !== this.activeDecoration.get(document.uri.fsPath)) return undefined;
    }
    const stats = this.statsCache.get(entry.commitHash);
    const md = new vscode.MarkdownString('', true);

    // appendText escapes Git metadata but also turns spaces into non-breaking spaces.
    // Restore normal wrapping for long subjects in narrow editor hovers.
    md.appendMarkdown('**').appendText(entry.commitMessage.trim() || 'Untitled commit').appendMarkdown('**\n\n');
    md.value = md.value.replaceAll('&nbsp;', ' ');
    md.appendMarkdown('$(account) ').appendText(entry.authorName || 'Unknown author');
    if (entry.authorEmail) md.appendMarkdown('  ·  `').appendText(entry.authorEmail.replaceAll('`', '')).appendMarkdown('`');
    md.appendMarkdown('  \n$(git-commit) `' + entry.commitHash.slice(0, 8) + '`  ·  $(history) ');
    md.appendText(dateFormatter.format(new Date(entry.committedAt)));

    if (stats) {
      const files = `${countFormatter.format(stats.filesChanged)} file${stats.filesChanged === 1 ? '' : 's'} changed`;
      md.appendMarkdown(`\n\n$(files) ${files}  ·  $(diff-added) ${countFormatter.format(stats.insertions)}  $(diff-removed) ${countFormatter.format(stats.deletions)}`);
    }

    md.appendMarkdown('\n\n---\n\n');
    md.appendMarkdown(this.buildLinksLine(entry, config, repoRoot, filePath, blamedFilePath));
    md.isTrusted = { enabledCommands: ['repoFlow.revealCommit', 'repoFlow.openBlameCommitDiff', 'repoFlow.copyBlameHash'] };
    return new vscode.Hover(md, range);
  }

  private buildLinksLine(
    entry: BlameEntry,
    config: RepoGitConfig,
    repoRoot: string,
    filePath: string,
    blamedFilePath: string
  ): string {
    const ghUrl = buildGitHubCommitUrl(config.remotes, entry.commitHash);
    const ghPart = ghUrl ? `[$(github) GitHub](${ghUrl})` : '';

    const revealArgs = encodeURIComponent(JSON.stringify([entry.commitHash]));
    const revealPart = `[$(git-branch) History](command:repoFlow.revealCommit?${revealArgs})`;
    const diffArgs = encodeURIComponent(JSON.stringify([{
      repoRoot,
      filePath,
      commitHash: entry.commitHash,
      blamedFilePath
    } satisfies BlameDiffCommandArgs]));
    const diffPart = `[$(diff) View diff](command:repoFlow.openBlameCommitDiff?${diffArgs})`;

    const copyPart = '[$(copy) Copy SHA](command:repoFlow.copyBlameHash?' + revealArgs + ')';
    return [revealPart, diffPart, copyPart, ghPart].filter(Boolean).join('  ·  ');
  }

  // ── cached accessors ─────────────────────────────────────────────────────

  private async getHeadHash(repoRoot: string): Promise<string> {
    const cached = this.repoMetaCache.get(repoRoot);
    if (cached) {
      return cached.headHash;
    }

    const headHash = await this.repository.resolveHeadHash(repoRoot);
    const config = await this.repository.getRepoConfig(repoRoot);
    this.repoMetaCache.set(repoRoot, { headHash, config });
    return headHash;
  }

  private async getRepoConfig(repoRoot: string, headHash: string): Promise<RepoGitConfig> {
    const cached = this.repoMetaCache.get(repoRoot);
    if (cached) {
      return cached.config;
    }

    const config = await this.repository.getRepoConfig(repoRoot);
    this.repoMetaCache.set(repoRoot, { headHash, config });
    return config;
  }

  // ── command handlers ─────────────────────────────────────────────────────

  private async openCommitDiff(args: unknown): Promise<void> {
    const request = await this.buildCommitDiffRequest(args);
    await this.repository.openDiff(request);
  }

  private async buildCommitDiffRequest(args: unknown): Promise<DiffRequest> {
    const parsed = this.parseBlameDiffCommandArgs(args);
    const detail = await this.repository.getCommitDetail(parsed.repoRoot, parsed.commitHash);
    const blamedFilePath = parsed.blamedFilePath ?? parsed.filePath;
    const changedFile =
      this.findChangedFileForBlame(detail.files, blamedFilePath)
      ?? this.findChangedFileForBlame(detail.files, parsed.filePath);

    return {
      repoRoot: parsed.repoRoot,
      commitHash: parsed.commitHash,
      parentHash: detail.parentHashes[0],
      filePath: changedFile?.path ?? blamedFilePath,
      originalPath: changedFile?.originalPath
    };
  }

  private parseBlameDiffCommandArgs(args: unknown): BlameDiffCommandArgs {
    if (!args || typeof args !== 'object') {
      throw new TypeError('Invalid blame diff request.');
    }

    const candidate = args as Partial<BlameDiffCommandArgs>;
    if (
      typeof candidate.repoRoot !== 'string' ||
      typeof candidate.filePath !== 'string' ||
      typeof candidate.commitHash !== 'string'
    ) {
      throw new TypeError('Invalid blame diff request.');
    }

    return {
      repoRoot: assertSafeAbsoluteFsPath(candidate.repoRoot, 'repository root'),
      filePath: assertSafeRelativeGitPath(candidate.filePath),
      commitHash: assertCommitHash(candidate.commitHash),
      blamedFilePath: candidate.blamedFilePath
        ? assertSafeRelativeGitPath(candidate.blamedFilePath, 'blamed file path')
        : undefined
    };
  }

  private findChangedFileForBlame(files: CommitFileChange[], filePath: string): CommitFileChange | undefined {
    return files.find((file) => file.path === filePath || file.originalPath === filePath);
  }

  // ── dispose ──────────────────────────────────────────────────────────────

  public dispose(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }

    for (const d of this.disposables) {
      d.dispose();
    }
  }
}
