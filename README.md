# Git Graph Explorer

Explore Git history, review changes, and handle everyday repository work from an interactive graph inside VS Code.

![Git Graph Explorer showing the commit graph and repository tools](media/repoFlow.gif)

## Highlights

- **Browse history:** Follow local and remote branches, tags, commit subjects, authors, dates, and file changes in one graph. Search by message, hash, author, branch, or date range.
- **Review commits:** Open commit details and changed files, then compare revisions in VS Code's native diff editor.
- **Work with branches:** Create, check out, merge, delete, and compare branches from the graph and Branches view.
- **Manage the working tree:** Stage, unstage, or discard files; review staged, unstaged, and conflicted changes; commit or amend without leaving the panel.
- **Use Git worktrees:** Add worktrees from a branch or commit, open them in another VS Code window, and lock, move, or remove them.
- **Edit history with a recovery path:** Reorder, squash, fix up, reword, edit, or drop commits. Preview the result, check conflicts in a disposable worktree, then review each applied commit as the rebase runs. Save or restore local history snapshots.
- **Inspect line history:** View Git Blame annotations and commit details alongside the code.
- **Get commit summaries:** Ask a GitHub Copilot model to explain a selected commit or its changes.
- **Review conflict suggestions:** Ask Copilot to resolve multiple text conflicts together, including delete/modify and rename cases Git reports as conflicted paths. Inspect each diff, apply only the suggestions you accept, then mark files resolved and continue a merge or rebase.
- **Run remote actions:** Fetch, pull, and push through Git. Automatic fetch is enabled by default while the VS Code window is focused.

## Open the graph

1. Open a folder that contains a Git repository in VS Code.
2. Select the Git Graph Explorer branch icon in the Source Control title bar, or run **Git Graph Explorer: Open Graph** from the Command Palette (`Ctrl+Shift+P`).
3. If the workspace has multiple repositories, choose the repository to display.
4. Select a commit to inspect it, or use the toolbar and context menu for repository actions.

## Commands

| Command | Action |
| --- | --- |
| **Git Graph Explorer: Open Graph** | Open the interactive graph. |
| **Git Graph Explorer: Refresh** | Reload repository history and status. |
| **Git Graph Explorer: Fetch** | Fetch refs from the configured remote. |
| **Git Graph Explorer: Pull** | Pull from the configured upstream. |
| **Git Graph Explorer: Push** | Push the current branch. |
| **Git Graph Explorer: Create Branch** | Create a branch from a selected source. |
| **Git Graph Explorer: Commit Changes** | Commit or amend staged changes. |
| **Git Graph Explorer: Compare Branches** | Compare two branches. |
| **Git Graph Explorer: Undo Last Operation** | Choose a recent operation from the reflog. |
| **Git Graph Explorer: Analyze Conflict with AI** | Ask Copilot for reviewed suggestions for selected conflicted files. |

The graph also includes context actions for checkout, cherry-pick, branch creation, rebase planning, and copying a commit hash.

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `repoFlow.autoFetch.enabled` | `true` | Check remote refs while the VS Code window is focused. |
| `repoFlow.autoFetch.intervalSeconds` | `120` | Seconds between automatic fetch checks; the minimum is 30. |
| `repoFlow.commitAnalysis.modelSelection` | `auto` | Choose a GitHub Copilot model for commit analysis and conflict assistance, or let the extension select one. |

## Requirements

- Visual Studio Code 1.110 or later.
- Git installed and available in `PATH`.
- A Git repository open in the workspace.
- GitHub Copilot access to use commit analysis and AI conflict assistance.

## Privacy

Git Graph Explorer runs repository operations through the local Git CLI. Fetch, pull, push, and automatic fetch contact the remotes configured in Git and use Git's own credential handling. The extension does not send repository data to a RepoFlow service.

Commit analysis and conflict assistance are optional. When requested, selected commit details and a limited portion of its diff, or the selected conflicted files with their Git stages and applicable `AGENTS.md` / `.github/copilot-instructions.md` guidance, are sent to the selected GitHub Copilot model through VS Code's language model API, subject to your Copilot settings and terms. Conflict suggestions are shown as diffs and are only written to files you select. You can then explicitly mark those files resolved and continue the merge or rebase.

Binary conflicts are not sent to the model and must be resolved manually.

## Feedback

Report issues or suggest improvements on the [GitHub repository](https://github.com/farigab/repoFlow/issues).
