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

The graph also includes context actions for checkout, cherry-pick, branch creation, rebase planning, and copying a commit hash.

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `repoFlow.autoFetch.enabled` | `true` | Check remote refs while the VS Code window is focused. |
| `repoFlow.autoFetch.intervalSeconds` | `120` | Seconds between automatic fetch checks; the minimum is 30. |
| `repoFlow.commitAnalysis.modelSelection` | `auto` | Choose a GitHub Copilot model for commit analysis, or let the extension select one. |

## Requirements

- Visual Studio Code 1.110 or later.
- Git installed and available in `PATH`.
- A Git repository open in the workspace.
- GitHub Copilot access to use commit analysis.

## Privacy

Git Graph Explorer runs repository operations through the local Git CLI. Fetch, pull, push, and automatic fetch contact the remotes configured in Git and use Git's own credential handling. The extension does not send repository data to a RepoFlow service.

Commit analysis is optional. When requested, the selected commit details and a limited portion of its diff are sent to the GitHub Copilot model through VS Code's language model API, subject to your Copilot settings and terms.

## Feedback

Report issues or suggest improvements on the [GitHub repository](https://github.com/farigab/repoFlow/issues).
