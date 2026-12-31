import * as path from 'node:path';
import * as vscode from 'vscode';
import type { CommitAnalysisService } from '../../application/analysis/CommitAnalysisService';
import type { ConflictFileContext, ConflictFileResolutionSuggestion } from '../../core/models';
import type { GitRepository } from '../../core/ports/GitRepository';

interface ConflictPick extends vscode.QuickPickItem {
  filePath: string;
}

interface OpenConflictFile {
  filePath: string;
  fileUri: vscode.Uri;
  fileExisted: boolean;
  documentIsFile: boolean;
  document: vscode.TextDocument;
  initialContent: string;
  initialVersion: number;
  context: ConflictFileContext;
}

const PROJECT_GUIDANCE_LIMIT = 16_000;
const MAX_BATCH_GUIDANCE = 32_000;

export function registerConflictCommands(
  repository: GitRepository,
  commitAnalysis: CommitAnalysisService,
  onRepositoryChanged: () => void,
  subscriptions: vscode.ExtensionContext['subscriptions']
): void {
  subscriptions.push(vscode.commands.registerCommand('repoFlow.resolveConflictWithAI', async () => {
    let repoRoot: string;
    try {
      const activeUri = vscode.window.activeTextEditor?.document.uri;
      const preferredPath = activeUri?.scheme === 'file' ? activeUri.fsPath : undefined;
      repoRoot = await repository.resolveRepositoryRoot(preferredPath);
    } catch {
      void vscode.window.showErrorMessage('Git Graph Explorer: No Git repository found.');
      return;
    }

    let status: Awaited<ReturnType<GitRepository['getLocalChanges']>>;
    try {
      status = await repository.getLocalChanges(repoRoot);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      void vscode.window.showErrorMessage(`Git Graph Explorer: ${message}`);
      return;
    }
    if (status.conflicted.length === 0) {
      void vscode.window.showInformationMessage('Git Graph Explorer: No conflicted files found.');
      return;
    }

    let selectedPaths = status.conflicted.map((file) => file.path);
    if (status.conflicted.length > 1) {
      const selected = await vscode.window.showQuickPick(
        status.conflicted.map((file): ConflictPick => ({
          label: file.path,
          description: `${file.indexStatus}${file.workTreeStatus}`,
          filePath: file.path,
          picked: true
        })),
        {
          title: `Select conflict files (${status.conflicted.length} found)`,
          placeHolder: 'All conflicted files are selected. Remove any files you do not want to include.',
          ignoreFocusOut: true,
          canPickMany: true
        }
      );
      if (!selected?.length) return;
      selectedPaths = selected.map((file) => file.filePath);
    }

    try {
      const documents = await Promise.all(selectedPaths.map(async (filePath): Promise<Omit<OpenConflictFile, 'context'>> => {
        const fileUri = getRepositoryFileUri(repoRoot, filePath);
        const fileExisted = await fileExists(fileUri);
        const openDocument = vscode.workspace.textDocuments.find((candidate) => candidate.uri.toString() === fileUri.toString());
        const document = openDocument ?? (fileExisted
          ? await vscode.workspace.openTextDocument(fileUri)
          : await vscode.workspace.openTextDocument({ language: 'plaintext', content: '' }));
        const initialContent = document.getText();
        return {
          filePath,
          fileUri,
          fileExisted,
          documentIsFile: document.uri.toString() === fileUri.toString(),
          document,
          initialContent,
          initialVersion: document.version
        };
      }));
      const contexts = await repository.getConflictFileContexts(repoRoot, selectedPaths);
      const contextByPath = new Map(contexts.map((context) => [context.filePath, context]));
      const conflictFiles: OpenConflictFile[] = documents.map((file) => {
        const context = contextByPath.get(file.filePath);
        if (!context) throw new Error(`Git did not return conflict stages for '${file.filePath}'.`);
        assertTextConflict(context, file.initialContent);
        return { ...file, context };
      });

      const guidanceByFile = await Promise.all(conflictFiles.map((file) => readProjectGuidance(repoRoot, file.filePath)));
      const projectGuidance = [...new Set(guidanceByFile.filter(Boolean))].join('\n\n').slice(0, MAX_BATCH_GUIDANCE);
      const modelSelection = vscode.workspace.getConfiguration('repoFlow.commitAnalysis').get<string>('modelSelection', 'auto');

      const suggestion = await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: `Analyzing ${conflictFiles.length} conflict file${conflictFiles.length === 1 ? '' : 's'} with Copilot...`,
          cancellable: false
        },
        () => commitAnalysis.suggestConflictResolutions(
          conflictFiles.map(({ context, initialContent }) => ({ context, worktreeContent: initialContent })),
          projectGuidance,
          modelSelection
        )
      );
      const suggestionByPath = new Map<string, ConflictFileResolutionSuggestion>(suggestion.files.map((file) => [file.filePath, file]));
      for (const file of conflictFiles) {
        const fileSuggestion = suggestionByPath.get(file.filePath);
        if (!fileSuggestion) throw new Error(`Copilot did not return a suggestion for '${file.filePath}'. No files were changed.`);
        if (fileSuggestion.action === 'write' && fileSuggestion.resolvedContent.includes('\0')) {
          throw new Error(`Copilot returned binary content for '${file.filePath}'. No files were changed.`);
        }
      }

      const previewDocuments = new Map<string, vscode.TextDocument>();
      for (const file of conflictFiles) {
        const fileSuggestion = suggestionByPath.get(file.filePath)!;
        const previewDocument = await vscode.workspace.openTextDocument({
          language: file.document.languageId,
          content: fileSuggestion.resolvedContent
        });
        previewDocuments.set(file.filePath, previewDocument);
        await vscode.commands.executeCommand(
          'vscode.diff',
          file.document.uri,
          previewDocument.uri,
          `${fileSuggestion.action === 'delete' ? 'AI deletion' : 'AI suggestion'}: ${path.basename(file.filePath)}`,
          { preview: false }
        );
      }

      const selectedSuggestions = await vscode.window.showQuickPick(
        suggestion.files.map((file): ConflictPick => ({
          label: file.filePath,
          description: `${file.action === 'delete' ? 'Delete file · ' : ''}${file.summary}`,
          detail: file.checks.length > 0 ? `Suggested checks: ${file.checks.join('; ')}` : undefined,
          filePath: file.filePath,
          picked: true
        })),
        {
          title: 'Select AI Suggestions to Apply',
          placeHolder: 'All suggestions are selected. Remove any file you do not want to apply.',
          ignoreFocusOut: true,
          canPickMany: true
        }
      );
      if (!selectedSuggestions?.length) return;
      const applyPaths = selectedSuggestions.map((file) => file.filePath);
      const applyPathSet = new Set(applyPaths);
      const filesToApply = conflictFiles.filter((file) => applyPathSet.has(file.filePath));

      let latestContexts: ConflictFileContext[];
      try {
        latestContexts = await repository.getConflictFileContexts(repoRoot, selectedPaths);
      } catch {
        void vscode.window.showWarningMessage(
          'The Git conflicts for the selected suggestions changed while they were being reviewed. Run the command again.'
        );
        return;
      }
      if (
        conflictFiles.some((file) => file.document.version !== file.initialVersion || file.document.getText() !== file.initialContent)
        || conflictContextsChanged(conflictFiles.map((file) => file.context), latestContexts)
        || await anyFileExistenceChanged(conflictFiles)
      ) {
        void vscode.window.showWarningMessage(
          'A file or Git conflict for a selected suggestion changed while it was being reviewed. Run the command again to avoid overwriting newer work.'
        );
        return;
      }

      const appliedFiles: Array<{ filePath: string; action: 'write' | 'delete'; content?: string }> = [];
      const applyErrors: string[] = [];
      for (const file of filesToApply) {
        const fileSuggestion = suggestionByPath.get(file.filePath);
        if (!fileSuggestion) continue;
        try {
          if (fileSuggestion.action === 'delete') {
            if (file.documentIsFile && file.document.isDirty && !await file.document.save()) {
              throw new Error('VS Code could not save the open document before deletion.');
            }
            if (await fileExists(file.fileUri)) await vscode.workspace.fs.delete(file.fileUri);
            appliedFiles.push({ filePath: file.filePath, action: 'delete' });
            continue;
          }

          const previewDocument = previewDocuments.get(file.filePath);
          if (!previewDocument) throw new Error('Could not read the suggested replacement.');
          const content = previewDocument.getText();
          if (file.documentIsFile) {
            const edit = new vscode.WorkspaceEdit();
            edit.replace(
              file.document.uri,
              new vscode.Range(file.document.positionAt(0), file.document.positionAt(file.document.getText().length)),
              content
            );
            if (!await vscode.workspace.applyEdit(edit)) throw new Error('VS Code could not apply the file edit.');
            if (!await file.document.save()) throw new Error('VS Code could not save the file.');
            appliedFiles.push({ filePath: file.filePath, action: 'write', content: file.document.getText() });
          } else {
            await vscode.workspace.fs.createDirectory(vscode.Uri.file(path.dirname(file.fileUri.fsPath)));
            await vscode.workspace.fs.writeFile(file.fileUri, Buffer.from(content, 'utf8'));
            appliedFiles.push({ filePath: file.filePath, action: 'write', content });
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          applyErrors.push(`${file.filePath}: ${message}`);
        }
      }

      onRepositoryChanged();
      if (applyErrors.length > 0) {
        void vscode.window.showWarningMessage(`Some suggestions could not be applied: ${applyErrors.join(' · ')}`);
      }

      const unresolvedMarkers = appliedFiles
        .filter((file) => file.action === 'write' && hasConflictMarkers(file.content ?? ''))
        .map((file) => file.filePath);
      if (unresolvedMarkers.length > 0) {
        void vscode.window.showWarningMessage(
          `Conflict markers remain in: ${unresolvedMarkers.join(', ')}. Review those files before staging.`
        );
      }

      const resolvedPaths = appliedFiles.filter((file) => !unresolvedMarkers.includes(file.filePath)).map((file) => file.filePath);
      if (resolvedPaths.length > 0) {
        await offerResolvedFileActions(repository, repoRoot, resolvedPaths, onRepositoryChanged);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      void vscode.window.showErrorMessage(`Git Graph Explorer: ${message}`);
    }
  }));
}

async function offerResolvedFileActions(
  repository: GitRepository,
  repoRoot: string,
  filePaths: string[],
  onRepositoryChanged: () => void
): Promise<void> {
  const markResolved = await vscode.window.showInformationMessage(
    `AI changes are ready for ${filePaths.length} file${filePaths.length === 1 ? '' : 's'}. Mark these files resolved in Git?`,
    'Mark Resolved'
  );
  if (markResolved !== 'Mark Resolved') return;

  const stageErrors: string[] = [];
  for (const filePath of filePaths) {
    try {
      await repository.stageFile(repoRoot, filePath);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      stageErrors.push(`${filePath}: ${message}`);
    }
  }
  onRepositoryChanged();

  if (stageErrors.length > 0) {
    void vscode.window.showErrorMessage(`Git Graph Explorer could not mark every file resolved: ${stageErrors.join(' · ')}`);
    return;
  }

  let status: Awaited<ReturnType<GitRepository['getLocalChanges']>>;
  try {
    status = await repository.getLocalChanges(repoRoot);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    void vscode.window.showErrorMessage(`Git Graph Explorer: ${message}`);
    return;
  }

  if (status.conflicted.length > 0) {
    void vscode.window.showInformationMessage(
      `Marked ${filePaths.length} file${filePaths.length === 1 ? '' : 's'} resolved. ${status.conflicted.length} conflict${status.conflicted.length === 1 ? '' : 's'} remain; resolve and stage them before continuing.`
    );
    return;
  }

  if (status.specialState !== 'merging' && status.specialState !== 'rebasing') {
    void vscode.window.showInformationMessage(`Marked ${filePaths.length} file${filePaths.length === 1 ? '' : 's'} resolved in Git.`);
    return;
  }

  const operation = status.specialState === 'merging' ? 'merge' : 'rebase';
  const continueLabel = status.specialState === 'merging' ? 'Continue Merge' : 'Continue Rebase';
  const continueOperation = await vscode.window.showInformationMessage(
    `All conflicts are marked resolved. Continue the ${operation}?`,
    continueLabel
  );
  if (continueOperation !== continueLabel) return;

  try {
    await repository.continueOperation(repoRoot, status.specialState);
    onRepositoryChanged();
    void vscode.window.showInformationMessage(`Git ${operation} continued.`);
  } catch (error) {
    onRepositoryChanged();
    const message = error instanceof Error ? error.message : String(error);
    void vscode.window.showErrorMessage(`Git Graph Explorer: ${message}`);
  }
}

async function fileExists(uri: vscode.Uri): Promise<boolean> {
  try {
    await vscode.workspace.fs.stat(uri);
    return true;
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error
      ? (error as { code?: unknown }).code
      : undefined;
    if (code === 'FileNotFound' || code === 'ENOENT') return false;
    throw error;
  }
}

async function anyFileExistenceChanged(files: OpenConflictFile[]): Promise<boolean> {
  const currentExistence = await Promise.all(files.map((file) => fileExists(file.fileUri)));
  return files.some((file, index) => currentExistence[index] !== file.fileExisted);
}

function getRepositoryFileUri(repoRoot: string, filePath: string): vscode.Uri {
  const absolutePath = path.resolve(repoRoot, ...filePath.split('/'));
  const relativePath = path.relative(repoRoot, absolutePath);
  if (!relativePath || isOutsideRepository(relativePath)) {
    throw new Error('Git returned a path outside the selected repository.');
  }
  return vscode.Uri.file(absolutePath);
}

function isOutsideRepository(relativePath: string): boolean {
  return relativePath === '..'
    || relativePath.startsWith(`..${path.sep}`)
    || path.isAbsolute(relativePath);
}

function conflictContextsChanged(original: ConflictFileContext[], latest: ConflictFileContext[]): boolean {
  if (original.length !== latest.length) return true;
  const latestByPath = new Map(latest.map((context) => [context.filePath, context]));
  return original.some((context) => {
    const current = latestByPath.get(context.filePath);
    return !current
      || context.operation !== current.operation
      || context.currentBranch !== current.currentBranch
      || context.operationCommit?.hash !== current.operationCommit?.hash
      || context.operationCommit?.reference !== current.operationCommit?.reference
      || context.base !== current.base
      || context.ours !== current.ours
      || context.theirs !== current.theirs;
  });
}

function assertTextConflict(
  context: Awaited<ReturnType<GitRepository['getConflictFileContext']>>,
  worktreeContent: string
): void {
  const contents = [worktreeContent, context.base, context.ours, context.theirs].filter((value): value is string => value !== undefined);
  if (contents.some((content) => content.includes('\0'))) {
    throw new Error(`'${context.filePath}' appears to be a binary conflict. Resolve it with a binary-aware tool.`);
  }
}

function hasConflictMarkers(content: string): boolean {
  return /^(?:<{7}(?: .*)?|\|{7}(?: .*)?|={7,}|>{7}(?: .*)?)$/m.test(content);
}

async function readProjectGuidance(repoRoot: string, filePath: string): Promise<string> {
  const directories: string[] = [];
  const fileDirectory = path.dirname(path.resolve(repoRoot, ...filePath.split('/')));
  const normalizedRoot = path.resolve(repoRoot);
  let currentDirectory = fileDirectory;
  while (currentDirectory === normalizedRoot || !isOutsideRepository(path.relative(normalizedRoot, currentDirectory))) {
    directories.push(currentDirectory);
    if (currentDirectory === normalizedRoot) break;
    currentDirectory = path.dirname(currentDirectory);
  }

  const candidates = [path.join(repoRoot, '.github', 'copilot-instructions.md')];
  candidates.push(...directories.reverse().map((directory) => path.join(directory, 'AGENTS.md')));
  const uniqueCandidates = [...new Set(candidates)];
  const sections: string[] = [];
  let remaining = PROJECT_GUIDANCE_LIMIT;

  for (const guidancePath of uniqueCandidates) {
    if (remaining <= 0) break;
    try {
      const content = await vscode.workspace.fs.readFile(vscode.Uri.file(guidancePath));
      const text = Buffer.from(content).toString('utf8').trim();
      if (!text) continue;
      const excerpt = text.slice(0, remaining);
      sections.push(`--- ${path.relative(repoRoot, guidancePath)} ---\n${excerpt}`);
      remaining -= excerpt.length;
    } catch {
      continue;
    }
  }

  return sections.join('\n\n');
}
