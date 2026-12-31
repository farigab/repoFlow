import type { MergePreview } from '../../core/models/MergePreview';
import * as vscode from 'vscode';
import type { GitRepository } from '../../core/ports/GitRepository';
import { GitContentProvider } from '../diff/GitContentProvider';

export async function chooseMerge(repo: GitRepository, root: string, source: string): Promise<MergePreview | undefined> {
  const preview = await vscode.window.withProgress({ location: vscode.ProgressLocation.Window, title: 'Previewing merge…' },
    () => repo.previewMerge(root, source));
  const from = source.startsWith('refs/') ? source.replace(/^refs\/(?:heads|remotes)\//, '') : preview.incoming.slice(0, 8);
  const to = preview.target || 'Detached HEAD';
  if (!preview.commits) {
    void vscode.window.showInformationMessage(to + ' already contains ' + from + '.');
    return;
  }
  const conflicts = preview.files.filter(file => file.conflict).length;
  const outcome = preview.conflicted ? 'Conflicts detected' + (conflicts ? ' · ' + conflicts + ' files' : '') :
    preview.fastForward ? 'Fast-forward possible' : 'No conflicts detected';
  const summary = outcome + ' · ' + preview.commits + ' incoming commits · ' + preview.files.length + ' changed files';
  const warning = preview.dirty ? 'Uncommitted changes are excluded from this preview.' : 'Preview uses committed changes only.';
  const entries = preview.files.map(file => ({
    label: (file.conflict ? '$(warning) ' : '$(file) ') + file.path,
    description: file.conflict ? 'Conflict' : ({ A: 'Added', D: 'Deleted', M: 'Modified', T: 'Type changed' } as Record<string, string>)[file.status] ?? file.status,
    file
  }));
  const title = 'Merge Preview · ' + from + ' → ' + to;
  for (;;) {
    const pick = await vscode.window.showQuickPick([
      { label: '$(git-merge) Continue to merge…', description: preview.incoming.slice(0, 8), detail: warning, file: undefined },
      ...entries
    ], { title, placeHolder: summary + ' · Select a file to compare', matchOnDescription: true });
    if (!pick) return;
    if (!pick.file) break;
    const provider = new GitContentProvider(repo);
    const path = pick.file.path;
    await vscode.commands.executeCommand('vscode.diff', provider.createUri(root, preview.head, path),
        provider.createUri(root, preview.tree, path), path + ' · Merge Preview');
    if (!await vscode.window.showInformationMessage(title, 'Back to preview')) return;
  }
  const confirm = preview.conflicted ? 'Merge with conflicts' : 'Merge';
  if (await vscode.window.showWarningMessage(title + '?', {
    modal: true, detail: summary + '\n' + warning + (preview.conflicted ? '\nYou will need to resolve conflicts before completing the merge.' : '')
  }, confirm)) return preview;
}
