import { cleanupCandidates } from '../../infrastructure/git/BranchCleanup';
import * as vscode from 'vscode';
import { GitCommandRunner } from '../../infrastructure/git/GitCommandRunner';
import { GitContentProvider } from '../diff/GitContentProvider';
import type { GitRepository } from '../../core/ports/GitRepository';
import type { CommitAnalysisService } from '../../application/analysis/CommitAnalysisService';
import { assertCommitHash } from '../../shared/gitInputValidation';
import type { PayloadFor } from './GitGraphMessageTypes';

export async function historyTool(input: PayloadFor<'historyTool'>, repository: GitRepository,
  analysis: CommitAnalysisService, output: vscode.OutputChannel, refresh: () => Promise<void>) {
  const root = await repository.resolveRepositoryRoot();
  if (root !== input.repoRoot) throw new Error('Repository changed. Refresh History.');
  const runner = new GitCommandRunner(output);
  const git = (...args: string[]) => runner.run(root, args, { trimOutput: false, logCommand: false, env: { LC_ALL: 'C' } });
  if (input.tool === 'browse') {
    const hash = assertCommitHash(input.hash ?? '');
    const files = (await git('ls-tree', '-r', '--name-only', '-z', hash)).split('\0').filter(Boolean);
    const choice = await vscode.window.showQuickPick(files, { title: 'Time Machine · ' + hash.slice(0, 8), placeHolder: 'Open a read-only file at this commit' });
    if (!choice) return;
    const uri = new GitContentProvider(repository).createUri(root, hash, choice);
    await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri), { preview: true });
    return;
  }
  if (input.tool === 'message') {
    const diff = await git('diff', '--cached', '--no-ext-diff', '--no-textconv');
    if (!diff.trim()) { void vscode.window.showInformationMessage('Stage changes before drafting a commit message.'); return; }
    const examples = await git('log', '-12', '--format=%s').catch(() => '');
    const message = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Drafting commit message with Copilot…' },
      () => analysis.draftCommit(examples.slice(0, 2000), diff.slice(0, 18000)));
    const draft = await vscode.window.showInputBox({ title: 'Commit message · Enter to copy', value: message, valueSelection: [message.length, message.length] });
    if (draft) { await vscode.env.clipboard.writeText(draft); void vscode.window.showInformationMessage('Commit message copied.'); }
    return;
  }
  if (input.tool !== 'cleanup') return;
  const entries = await cleanupCandidates(git);
  if (!entries.length) { void vscode.window.showInformationMessage('No local cleanup candidates found.'); return; }
  const picks = await vscode.window.showQuickPick(entries, { title: 'Branch Cleanup', canPickMany: true, placeHolder: 'Only merged local branches can be deleted' });
  if (!picks?.length) return;
  if (picks.some(item => !item.safe)) { void vscode.window.showWarningMessage('Select only branches merged into HEAD. Nothing was deleted.'); return; }
  if (!await vscode.window.showWarningMessage('Delete ' + picks.length + ' local branches?', { modal: true, detail: picks.map(item => item.label).join('\n') }, 'Delete locally')) return;
  const fresh = await cleanupCandidates(git);
  if (picks.some(item => !fresh.some(row => row.safe && row.label === item.label && row.hash === item.hash))) throw new Error('Branches changed. Run Branch Cleanup again.');
  try { await git('branch', '-d', '--', ...picks.map(item => item.label)); }
  finally { repository.clearTransientCaches(); await refresh(); }
}
