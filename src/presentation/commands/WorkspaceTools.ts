import { manageBisect, manageSubmodules } from './RepositoryTools';
import { manageIgnore } from './IgnoreManager';
import { historyWorkflow } from './HistoryWorkflows';
import * as vscode from 'vscode';
import * as path from 'node:path';
import type { GitRepository } from '../../core/ports/GitRepository';
import { GitCommandRunner } from '../../infrastructure/git/GitCommandRunner';
import { GitContentProvider } from '../diff/GitContentProvider';
import type { GitGraphViewProvider } from '../webview/GitGraphViewProvider';
import type { BranchTreeItem } from '../branches/BranchTreeDataProvider';
import { assertCommitHash, assertSafeRelativeGitPath } from '../../shared/gitInputValidation';
import { fileRevisions } from '../../infrastructure/git/FileRevisions';

type Bookmark = { root: string; hash?: string; branch?: string; label: string };
export function registerWorkspaceTools(context: vscode.ExtensionContext, repo: GitRepository, graph: GitGraphViewProvider,
  output: vscode.OutputChannel, refresh: () => void) {
  const runner = new GitCommandRunner(output);
  const provider = new GitContentProvider(repo);
  const state = context.workspaceState;
  const command = <T extends unknown[]>(id: string, fn: (...args: T) => Promise<unknown>) => {
    context.subscriptions.push(vscode.commands.registerCommand('repoFlow.' + id, async (...args: T) => {
      try { await fn(...args); }
      catch (error) { void vscode.window.showErrorMessage(error instanceof Error ? error.message : 'Git operation failed.'); }
    }));
  };
  const list = (key: string) => state.get<Bookmark[]>(key, []);
  const favorite = async (item: Bookmark) => {
    const key = 'favorites';
    const items = list(key);
    const rest = items.filter(x => x.root !== item.root || x.hash !== item.hash || x.branch !== item.branch);
    const remove = rest.length !== items.length;
    if (!remove) rest.unshift(item);
    await state.update(key, rest.slice(0, 200));
    vscode.window.setStatusBarMessage(remove ? 'Removed from favorites' : 'Added to favorites', 2000);
  };
  for (const tool of ['bisect', 'submodules']) command(tool, async (expected?: string) => {
    const root = await repo.resolveRepositoryRoot();
    if (expected && root !== expected) throw new Error('Repository changed. Refresh History.');
    const update = () => { repo.clearTransientCaches(); refresh(); };
    if (tool === 'bisect') await manageBisect(runner, root, update);
    else await manageSubmodules(runner, root, update);
  });
  command('ignore', async (uri?: vscode.Uri) => manageIgnore(repo, runner, refresh, uri));
  command('favoriteBranch', async (item?: BranchTreeItem) => {
    const b = item?.branch;
    if (!b || b.remote) return;
    await favorite({ root: await repo.resolveRepositoryRoot(), branch: b.shortName, label: b.shortName });
  });
  command('favoriteCommit', async (hash: string) => {
    const root = await repo.resolveRepositoryRoot();
    const detail = await repo.getCommitDetail(root, assertCommitHash(hash));
    await favorite({ root, hash, label: detail.shortHash + ' · ' + detail.subject });
  });
  command('bookmarks', async () => {
    const roots = await repo.getRepositoryRoots();
    const items = ['favorites', 'recent'].flatMap(key => list(key).filter(row => roots.includes(row.root))
      .map(row => ({ ...row, label: (key === 'favorites' ? '$(star-full) ' : '$(history) ') + row.label, description: row.root })));
    const pick = await vscode.window.showQuickPick(items, { title: 'Favorites and recently used', placeHolder: 'Select a commit, branch or repository' });
    if (!pick) return;
    if (pick.hash) return graph.openAndRevealCommit(pick.hash, pick.root);
    if (pick.branch) {
      if (!await vscode.window.showInformationMessage('Switch to ' + pick.branch + ' in ' + pick.root + '?', { modal: true }, 'Switch')) return;
      await repo.checkout(pick.root, pick.branch);
      refresh();
    }
    return graph.openOrReveal(pick.root);
  });
  for (const tool of ['health', 'quickSwitch', 'checkpoint', 'multiPick', 'heatmap']) command(tool, async (day?: string) => {
    const root = await repo.resolveRepositoryRoot();
    const hash = await historyWorkflow(tool, root, repo, runner, refresh, day);
    if (hash) await graph.openAndRevealCommit(hash, root);
  });
  command('clipboardDiff', async () => {
    const editor = vscode.window.activeTextEditor;
    if (!editor) throw new Error('Open a file first.');
    const language = editor.document.languageId;
    const clip = await vscode.workspace.openTextDocument({ language, content: await vscode.env.clipboard.readText() });
    const right = editor.selection.isEmpty ? editor.document : await vscode.workspace.openTextDocument({ language, content: editor.document.getText(editor.selection) });
    await vscode.commands.executeCommand('vscode.diff', clip.uri, right.uri, 'Clipboard ↔ ' + path.basename(editor.document.fileName));
  });
  command('tags', async () => {
    const root = await repo.resolveRepositoryRoot();
    const git = (...args: string[]) => runner.run(root, args);
    const tags = (await git('tag', '--sort=-creatordate')).split('\n').filter(Boolean);
    const tag = await vscode.window.showQuickPick(['$(add) Create tag at HEAD', ...tags], { title: 'Tags · ' + path.basename(root) });
    if (!tag) return;
    if (tag.startsWith('$(add) ')) {
      const name = await vscode.window.showInputBox({ title: 'New local tag at HEAD', prompt: 'Tag name' });
      if (!name || name.startsWith('-')) return;
      await git('check-ref-format', 'refs/tags/' + name);
      const message = await vscode.window.showInputBox({ prompt: 'Optional annotation · leave empty for a lightweight tag' });
      if (message === undefined) return;
      await git('tag', ...(message ? ['-a', '-m', message] : []), '--', name, 'HEAD');
    } else {
      const ref = 'refs/tags/' + tag;
      const action = await vscode.window.showQuickPick(['Show in History', 'Publish tag', 'Delete local tag'], { title: tag });
      if (!action) return;
      if (action === 'Show in History') return graph.openAndRevealCommit(await git('rev-parse', ref + '^{commit}'), root);
      if (action === 'Publish tag') {
        const remote = await vscode.window.showQuickPick((await git('remote')).split('\n').filter(Boolean), { title: 'Publish ' + tag });
        if (!remote || !await vscode.window.showWarningMessage('Publish ' + tag + ' to ' + remote + '?', { modal: true }, 'Publish')) return;
        await git('push', '--', remote, ref + ':' + ref);
      } else {
        if (!await vscode.window.showWarningMessage('Delete local tag ' + tag + '?', { modal: true }, 'Delete')) return;
        await git('tag', '-d', '--', tag);
      }
    }
    refresh();
    vscode.window.setStatusBarMessage('Tags updated', 2500);
  });
  const blame = vscode.window.createTextEditorDecorationType({ before: { width: '36ch', color: new vscode.ThemeColor('editorCodeLens.foreground'), margin: '0 2ch 0 0' } });
  let decorated: vscode.TextEditor | undefined;
  const reset = () => { decorated?.setDecorations(blame, []); decorated = undefined; };
  context.subscriptions.push(blame, vscode.workspace.onDidChangeTextDocument(e => { if (e.document === decorated?.document) reset(); }),
    vscode.window.onDidChangeActiveTextEditor(() => reset()));
  let timeline: vscode.TreeItem[] = [];
  const timelineChange = new vscode.EventEmitter<void>();
  context.subscriptions.push(timelineChange, vscode.window.registerTreeDataProvider('repoFlow.timeline', {
    onDidChangeTreeData: timelineChange.event,
    getChildren: () => timeline,
    getTreeItem: (item: vscode.TreeItem) => item
  }));
  command('closeTimeline', async () => {
    timeline = [];
    await vscode.commands.executeCommand('setContext', 'repoFlow.timelineOpen', false);
  });
  for (const tool of ['timeline', 'fileHistory', 'lineHistory', 'previousRevision', 'permalink', 'fileBlame']) command(tool, async () => {
    const editor = vscode.window.activeTextEditor;
    if (!editor || editor.document.uri.scheme !== 'file') throw new Error('Open a tracked file first.');
    if (tool === 'fileBlame' && decorated === editor) return reset();
    const doc = editor.document;
    if (doc.isDirty && tool !== 'fileHistory') throw new Error('Save this file before inspecting its revisions.');
    const root = await repo.resolveRepositoryRoot(path.dirname(doc.fileName));
    const file = assertSafeRelativeGitPath(path.relative(root, doc.fileName).replaceAll('\\', '/'));
    const git = (...args: string[]) => runner.run(root, args, { trimOutput: false });
    const line = editor.selection.active.line + 1;
    if (tool === 'fileBlame') {
      const version = doc.version;
      const rows = await repo.getBlame(root, file);
      if (editor !== vscode.window.activeTextEditor || version !== doc.version) return;
      decorated = editor;
      editor.setDecorations(blame, rows.filter(r => r.lineNumber <= doc.lineCount).map(r => ({
        range: new vscode.Range(r.lineNumber - 1, 0, r.lineNumber - 1, 0),
        renderOptions: { before: { contentText: /^0+$/.test(r.commitHash) ? 'Uncommitted' :
          r.commitHash.slice(0, 7) + '  ' + r.committedAt.slice(0, 10) + '  ' + r.authorName.slice(0, 14) } }
      })));
      return;
    }
    if (tool === 'permalink') {
      const remote = (await repo.getRepoConfig(root)).remotes.find(r => /github\.com[:/]/i.test(r.url));
      const slug = remote?.url.match(/github\.com[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/i)?.[1];
      if (!slug) throw new Error('A GitHub remote is required.');
      const hash = await repo.resolveHeadHash(root);
      if ((await git('status', '--porcelain', '--', file)).trim()) throw new Error('Commit file changes before copying a permanent link.');
      const { start, end } = editor.selection;
      const last = end.line + (end.character || start.line === end.line ? 1 : 0);
      await vscode.env.clipboard.writeText('https://github.com/' + slug + '/blob/' + hash + '/' + file.split('/').map(encodeURIComponent).join('/') +
        '#L' + (start.line + 1) + (last > start.line + 1 ? '-L' + last : ''));
      vscode.window.setStatusBarMessage('GitHub permalink copied', 2000);
      return;
    }
    const history = fileRevisions(await git('log', '--follow', '--name-status', '-z', '--format=%x00%H%x09%as%x09%s', '--', file), file);
    let choices = history;
    if (tool === 'lineHistory') {
      const hashes = new Set((await git('log', '--no-patch', '--format=%H', '-L', line + ',' + line + ':' + file)).split('\n'));
      choices = history.filter(item => hashes.has(item.hash));
    }
    if (tool === 'timeline' || tool === 'lineHistory') {
      if (!choices.length) throw new Error('No committed revisions found.');
      timeline = choices.map((entry, index) => {
        const item = new vscode.TreeItem(entry.label);
        item.description = entry.description;
        item.tooltip = entry.file + (tool === 'lineHistory' ? ' · line ' + line : '') + '\n' + entry.hash;
        item.iconPath = new vscode.ThemeIcon(index ? 'git-commit' : 'history');
        const older = choices[index + 1];
        const uri = provider.createUri(root, entry.hash, entry.file);
        item.command = older ? { command: 'vscode.diff', title: 'View changes', arguments: [
          provider.createUri(root, older.hash, older.file), uri, path.basename(entry.file) + ' · ' + entry.description
        ] } : { command: 'vscode.open', title: 'First revision', arguments: [uri] };
        return item;
      });
      await vscode.commands.executeCommand('setContext', 'repoFlow.timelineOpen', true);
      timelineChange.fire();
      await vscode.commands.executeCommand('repoFlow.timeline.focus');
      return;
    }
    const pick = tool === 'previousRevision' ? choices[1] : await vscode.window.showQuickPick(choices, { title: 'File history · ' + file, matchOnDescription: true });
    if (!pick) {
      if (tool === 'previousRevision') void vscode.window.showInformationMessage('No previous revision found.');
      return;
    }
    const uri = provider.createUri(root, pick.hash, pick.file);
    const newer = history[history.indexOf(pick) - 1];
    if (newer) await vscode.commands.executeCommand('vscode.diff', uri, provider.createUri(root, newer.hash, newer.file), pick.description + ' → ' + newer.description);
    else await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri));
  });
  let latest = '';
  const record = (root: string, branch?: string) => {
    const key = JSON.stringify([root, branch]);
    if (key === latest) return;
    latest = key;
    const recent = list('recent').filter(item => item.root !== root || (item.branch && item.branch !== branch));
    recent.unshift({ root, label: path.basename(root) });
    if (branch) recent.unshift({ root, branch, label: branch });
    void state.update('recent', recent.slice(0, 25));
  };
  graph.rememberRepository = record;
  return record;
}
