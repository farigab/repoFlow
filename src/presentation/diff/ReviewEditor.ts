import * as vscode from 'vscode';
import type { GitHubRemote, PullAction, ReviewThread } from '../../shared/protocol';

export type DiffInput = Extract<PullAction, { action: 'fileDiff' }>;
type Side = 'LEFT' | 'RIGHT';
interface Revision {
  repo: GitHubRemote; input: DiffInput; side: Side; ranges: vscode.Range[];
  threads: vscode.CommentThread[];
}
export type LineComment = { repo: GitHubRemote; input: DiffInput; side: Side; line: number; text: string; reply?: number };

function hunkRanges(patch: string, side: Side) {
  const ranges: vscode.Range[] = [];
  for (const match of patch.matchAll(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm)) {
    const offset = side === 'LEFT' ? 1 : 3;
    const start = Number(match[offset]) - 1;
    const count = Number(match[offset + 1] ?? 1);
    if (start >= 0 && count) ranges.push(new vscode.Range(start, 0, start + count - 1, 0));
  }
  return ranges;
}

export class ReviewEditor {
  readonly images = new Map<vscode.WebviewPanel, { repo: GitHubRemote; input: DiffInput }>();
  private readonly revisions = new Map<string, Revision>();
  private readonly controller = vscode.comments.createCommentController('repoFlowPR', 'GitHub pull requests');
  private readonly replies = new WeakMap<vscode.CommentThread, number>();

  register(context: vscode.ExtensionContext, navigate: (repo: GitHubRemote, input: DiffInput) => Promise<void>,
    mark: (repo: GitHubRemote, input: DiffInput) => Promise<void>,
    post: (comment: LineComment) => Promise<{ id: number; author: string }>) {
    this.controller.commentingRangeProvider = {
      provideCommentingRanges: document => this.revisions.get(document.uri.toString())?.ranges
    };
    const active = () => {
      const tab = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
      const uri = tab instanceof vscode.TabInputTextDiff ? tab.modified : vscode.window.activeTextEditor?.document.uri;
      const image = [...this.images].find(([panel]) => panel.active)?.[1];
      return image ?? (uri && this.revisions.get(uri.toString()));
    };
    const move = async (delta: number) => {
      const revision = active();
      if (!revision) return;
      const { repo, input } = revision;
      const index = input.sequence.findIndex(file => file.filename === input.file.filename);
      const file = input.sequence[index + delta];
      if (!file) {
        void vscode.window.setStatusBarMessage(delta > 0 ? 'Last file in review' : 'First file in review', 1800);
        return;
      }
      await navigate(repo, { ...input, file });
    };
    context.subscriptions.push(this.controller,
      vscode.commands.registerCommand('repoFlow.markViewed', async () => {
        const revision = active();
        if (!revision?.input.number) { void vscode.window.showInformationMessage('Open a published PR file to mark it viewed.'); return; }
        await mark(revision.repo, revision.input);
      }),
      vscode.commands.registerCommand('repoFlow.previousPRFile', () => move(-1)),
      vscode.commands.registerCommand('repoFlow.nextPRFile', () => move(1)),
      vscode.commands.registerCommand('repoFlow.postPRComment', async ({ thread, text }: vscode.CommentReply) => {
        const revision = this.revisions.get(thread.uri.toString());
        if (!revision || !thread.range || !text.trim()) return;
        const { input, repo, side } = revision;
        const reply = this.replies.get(thread);
        try {
          const result = await post({ input, repo, side, line: thread.range.end.line + 1, text, reply });
          if (!reply) {
            this.replies.set(thread, result.id);
            revision.threads.push(thread);
          }
          thread.comments = [...thread.comments, { body: text, author: { name: result.author }, mode: vscode.CommentMode.Preview }];
        } catch (error) {
          void vscode.window.showErrorMessage(error instanceof Error ? error.message : 'Could not post the comment.');
        }
      }));
  }

  bind(uri: vscode.Uri, repo: GitHubRemote, input: DiffInput, side: Side, patch: string, threads: ReviewThread[]) {
    this.release(uri);
    const revision: Revision = { repo, input, side, ranges: input.number ? hunkRanges(patch, side) : [], threads: [] };
    this.revisions.set(uri.toString(), revision);
    for (const item of threads) {
      if (item.path !== input.file.filename || item.diffSide !== side || !item.line || item.isOutdated || !item.comments.length) continue;
      const line = item.line - 1;
      const thread = this.controller.createCommentThread(uri, new vscode.Range(line, 0, line, 0), item.comments.map(comment => ({
        body: comment.body, author: { name: comment.author?.login ?? 'ghost' }, mode: vscode.CommentMode.Preview
      })));
      thread.state = vscode.CommentThreadState.Unresolved;
      thread.collapsibleState = vscode.CommentThreadCollapsibleState.Collapsed;
      this.replies.set(thread, item.comments[0].databaseId);
      revision.threads.push(thread);
    }
  }

  release(uri: vscode.Uri) {
    const key = uri.toString();
    this.revisions.get(key)?.threads.forEach(thread => thread.dispose());
    this.revisions.delete(key);
  }

  clear() {
    for (const revision of this.revisions.values()) revision.threads.forEach(thread => thread.dispose());
    this.revisions.clear();
    for (const panel of this.images.keys()) panel.dispose();
    this.images.clear();
  }
}
