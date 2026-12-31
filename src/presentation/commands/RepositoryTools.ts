import * as vscode from 'vscode';
import { join } from 'node:path';
import type { GitCommandRunner } from '../../infrastructure/git/GitCommandRunner';
import { bisectState, bisectStep, submoduleList, updateModule } from '../../infrastructure/git/RepositoryTools';

const window = vscode.window;

export async function manageBisect(git: GitCommandRunner, root: string, refresh: () => void) {
  const state = await bisectState(git, root);
  const short = state.head.slice(0, 8);
  const title = 'Git Bisect · ' + (state.branch || short);
  if (!state.log) {
    const history = await git.run(root, ['log', '-501', '--format=%H%x09%s', state.head]);
    const rows = history.split('\n').slice(1).map(line => {
      const [hash, ...subject] = line.split('\t');
      return { label: subject.join(' '), description: hash.slice(0, 8), hash };
    });
    if (!rows.length) throw new Error('Git Bisect needs at least two commits.');
    const choice = await window.showQuickPick([...rows, { label: '$(edit) Enter an older commit hash…', hash: '', description: '' }],
      { title, placeHolder: 'HEAD (' + short + ') is bad. Select the last known good commit.', matchOnDescription: true });
    if (!choice) return;
    const good = choice.hash || await window.showInputBox({ title, prompt: 'Full hash of a known good ancestor' });
    if (!good || !await window.showWarningMessage('Start Git Bisect?', { modal: true,
      detail: 'Good ' + good.slice(0, 8) + ' → Bad ' + short + '\nGit will switch revisions. Test each checkout and reopen Git Bisect to mark it.' }, 'Start')) return;
    try { await bisectStep(git, root, state, 'start', good); }
    finally { refresh(); }
  } else {
    const result = state.result;
    const choices = result ? [{ label: '$(copy) Copy first bad commit', action: 'copy' as const }] : [
      { label: '$(pass) Good', description: 'The issue is absent', action: 'good' as const },
      { label: '$(error) Bad', description: 'The issue is present', action: 'bad' as const },
      { label: '$(debug-step-over) Skip', description: 'Cannot test this revision', action: 'skip' as const }
    ];
    const pick = await window.showQuickPick([...choices, { label: '$(discard) Reset bisect', description: 'Return to the original checkout', action: 'reset' as const }],
      { title, placeHolder: result ? 'First bad commit · ' + result : 'Tested ' + short + '? Mark this revision.' });
    if (!pick) return;
    if (pick.action === 'copy') return vscode.env.clipboard.writeText(result!);
    if (pick.action === 'reset' && !await window.showWarningMessage('End bisect and restore the original checkout?', { modal: true }, 'Reset')) return;
    try { await bisectStep(git, root, state, pick.action); }
    finally { refresh(); }
    if (pick.action === 'reset') return;
  }
  const next = await bisectState(git, root);
  const hash = next.result || next.head;
  const subject = await git.run(root, ['show', '-s', '--format=%s', hash]);
  const message = (next.result ? 'First bad commit' : 'Test this revision') + ' · ' + hash.slice(0, 8) + ' · ' + subject;
  void window.showInformationMessage(message, 'Git Bisect').then(selected => {
    if (selected) return vscode.commands.executeCommand('repoFlow.bisect', root);
  });
}

export async function manageSubmodules(git: GitCommandRunner, root: string, refresh: () => void) {
  const modules = await submoduleList(git, root);
  if (!modules.length) {
    void window.showInformationMessage('This repository has no submodules.');
    return;
  }
  const item = await window.showQuickPick(modules.map(row => ({ ...row, label: '$(file-submodule) ' + row.path,
    description: row.status, detail: row.hash.slice(0, 12) })), { title: 'Submodule Manager', placeHolder: 'Select a submodule', matchOnDescription: true });
  if (!item) return;
  if (item.flag === 'U') throw new Error('Resolve the submodule conflict before updating.');
  const update = item.flag === '-' ? 'Initialize and update' : 'Update to recorded commit';
  const sync = 'Sync URL from .gitmodules';
  const open = 'Open in new window';
  const choice = await window.showQuickPick(item.flag === '-' ? [update] : [open, update, sync], { title: item.path + ' · ' + item.status });
  if (!choice) return;
  if (choice === open) {
    await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(join(root, item.path)), true);
    return;
  }
  if (!await window.showWarningMessage(choice + '?', { modal: true, detail: item.path + '\n' +
    (choice === sync ? 'This replaces the configured remote URL.' : 'Git may fetch from the configured remote and check out a detached HEAD.') }, 'Continue')) return;
  try {
    await window.withProgress({ location: vscode.ProgressLocation.Notification, title: choice + ' · ' + item.path },
      () => updateModule(git, root, item, choice === sync));
    window.setStatusBarMessage('Updated ' + item.path, 3000);
  } finally { refresh(); }
}
