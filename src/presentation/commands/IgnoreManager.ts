import * as path from 'node:path';
import * as fs from 'node:fs/promises';
import * as vscode from 'vscode';
import type { GitRepository } from '../../core/ports/GitRepository';
import type { GitCommandRunner } from '../../infrastructure/git/GitCommandRunner';
import { withGitWrite } from '../../infrastructure/git/GitWrites';
import { appendIgnore, ignoreChoices, readIgnore } from '../../infrastructure/git/IgnoreRules';

export async function manageIgnore(repo: GitRepository, runner: GitCommandRunner, refresh: () => void, uri?: vscode.Uri): Promise<void> {
  if (uri && uri.scheme !== 'file') throw new Error('Select a local file or folder.');
  const folder = uri && (await fs.lstat(uri.fsPath)).isDirectory();
  const root = await repo.resolveRepositoryRoot(uri && (folder ? uri.fsPath : path.dirname(uri.fsPath)));
  const target = vscode.Uri.file(path.join(root, '.gitignore'));
  const previous = await readIgnore(root);
  const open = async () => {
    const doc = await vscode.workspace.openTextDocument(target);
    await vscode.window.showTextDocument(doc, { preview: false });
  };
  const edit = async () => {
    if (previous === undefined) {
      if (!await vscode.window.showInformationMessage('Create .gitignore in ' + root + '?', { modal: true }, 'Create')) return;
      await fs.writeFile(target.fsPath, '', { flag: 'wx' });
      refresh();
    }
    return open();
  };
  let rule: string;
  if (!uri) {
    const pick = await vscode.window.showQuickPick(['Open .gitignore', 'Ignore a file…', 'Ignore a folder…', 'Add a pattern…'],
      { title: 'Git Ignore Manager · ' + path.basename(root), placeHolder: 'Manage rules in ' + root });
    if (!pick) return;
    if (pick === 'Open .gitignore') return edit();
    if (pick !== 'Add a pattern…') {
      const directory = pick === 'Ignore a folder…';
      const [selected] = await vscode.window.showOpenDialog({ defaultUri: vscode.Uri.file(root), canSelectFiles: !directory,
        canSelectFolders: directory, canSelectMany: false, openLabel: 'Choose' }) ?? [];
      if (!selected) return;
      const relative = path.relative(root, selected.fsPath);
      if (!relative || relative.startsWith('..' + path.sep) || relative === '..' || path.isAbsolute(relative)) throw new Error('Choose a path inside this repository.');
      return manageIgnore(repo, runner, refresh, selected);
    }
    const pattern = await vscode.window.showInputBox({ title: 'New .gitignore pattern', placeHolder: 'Examples: *.log, /build/, !important.log',
      validateInput: text => !text.trim() || /^[#]/.test(text) || /[\r\n\0]/.test(text) ? 'Enter one Git ignore pattern.' : undefined });
    if (!pattern) return;
    rule = pattern;
  } else {
    const relative = path.relative(root, uri.fsPath);
    if (path.isAbsolute(relative)) throw new Error('Choose a path inside this repository.');
    if (relative === '.gitignore') return edit();
    const file = relative.split(path.sep).join('/');
    const choices = ignoreChoices(file, !!folder);
    const selected = await vscode.window.showQuickPick([...choices, { label: 'Open .gitignore', description: '' }],
      { title: 'Git Ignore Manager · ' + path.basename(root), placeHolder: 'Choose a repository ignore rule' });
    if (!selected) return;
    if (!selected.description) return edit();
    rule = selected.description;
  }
  const detail = [target.fsPath, '', rule, '', 'Already tracked files will stay tracked. No files will be removed from the index.'].join('\n');
  if (!await vscode.window.showInformationMessage('Add this rule to .gitignore?', { modal: true, detail }, 'Add rule')) return;
  const added = await withGitWrite(root, 'editing .gitignore', async () => {
    if (vscode.workspace.textDocuments.some(doc => doc.uri.toString() === target.toString() && doc.isDirty)) {
      throw new Error('Save your changes to .gitignore first.');
    }
    return appendIgnore(root, rule, previous);
  });
  if (added) { repo.clearTransientCaches(); refresh(); }
  const result = added ? 'Added ' + rule + ' to .gitignore.' : 'This rule already exists in .gitignore.';
  if (await vscode.window.showInformationMessage(result, 'Open .gitignore')) await open();
}
