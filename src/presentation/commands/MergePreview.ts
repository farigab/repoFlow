import type { MergePreview } from '../../core/models/MergePreview';
import * as vscode from 'vscode';
import type { GitRepository } from '../../core/ports/GitRepository';
import { GitContentProvider } from '../diff/GitContentProvider';

export async function chooseMerge(repo: GitRepository, root: string, source: string, cherryPick = false): Promise<MergePreview | undefined> {
  const action = cherryPick ? 'Cherry-pick' : 'Merge';
  const preview = await vscode.window.withProgress({ location: vscode.ProgressLocation.Window, title: 'Previewing ' + action.toLowerCase() + '…' },
    () => repo.previewMerge(root, source, cherryPick));
  if (cherryPick && !preview.files.length) {
    void vscode.window.showInformationMessage('This commit would make no changes.');
    return;
  }
  const from = source.startsWith('refs/') ? source.replace(/^refs\/(?:heads|remotes)\//, '') : preview.incoming.slice(0, 8);
  const to = preview.target || 'Detached HEAD';
  if (!preview.commits) {
    void vscode.window.showInformationMessage(to + ' already contains ' + from + '.');
    return;
  }
  const conflicts = preview.files.filter(file => file.conflict).length;
  const outcome = preview.conflicted ? 'Conflicts detected' + (conflicts ? ' · ' + conflicts + ' files' : '') :
    preview.fastForward ? 'Fast-forward possible' : 'No conflicts detected';
  const summary = outcome + ' · ' + (cherryPick ? '1 commit · ' : preview.commits + ' incoming commits · ') + preview.files.length + ' changed files';
  const warning = preview.dirty ? 'Uncommitted changes are excluded from this preview.' : 'Preview uses committed changes only.';
  const entries = preview.files.map(file => ({
    label: (file.conflict ? '$(warning) ' : '$(file) ') + file.path,
    description: file.conflict ? 'Conflict' : ({ A: 'Added', D: 'Deleted', M: 'Modified', T: 'Type changed' } as Record<string, string>)[file.status] ?? file.status,
    file
  }));
  const title = action + ' Preview · ' + from + ' → ' + to;
  for (;;) {
    const pick = await vscode.window.showQuickPick([
      { label: cherryPick ? '$(git-commit) Continue to cherry-pick…' : '$(git-merge) Continue to merge…', description: preview.incoming.slice(0, 8), detail: warning, file: undefined },
      ...entries
    ], { title, placeHolder: summary + ' · Select a file to compare', matchOnDescription: true });
    if (!pick) return;
    if (!pick.file) break;
    const provider = new GitContentProvider(repo);
    const path = pick.file.path;
    await vscode.commands.executeCommand('vscode.diff', provider.createUri(root, preview.head, path),
        provider.createUri(root, preview.tree, path), path + ' · ' + action + ' Preview');
    if (!await vscode.window.showInformationMessage(title, 'Back to preview')) return;
  }
  if (cherryPick && preview.dirty) throw new Error('Commit or stash local changes before cherry-picking.');
  const confirm = preview.conflicted ? action + ' with conflicts' : action;
  if (await vscode.window.showWarningMessage(title + '?', {
    modal: true, detail: summary + '\n' + warning + (preview.conflicted ? '\nYou will need to resolve conflicts before completing this operation.' : '')
  }, confirm)) return preview;
}
