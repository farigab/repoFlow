# Git Graph Explorer

**Git Graph Explorer** is a Visual Studio Code extension that brings an interactive Git history graph directly into your editor — with native diff integration, worktree manager and Git actions built in, so you never have to leave VS Code.

![Git Graph Explorer in action](https://raw.githubusercontent.com/farigab/repoFlow/main/media/repoFlow.gif)

## Features

### Interactive Git Graph

Visualize your entire commit history as a branching graph. Each node shows the commit hash, author, date and refs (local branches, remote branches and tags).

If the opened workspace contains multiple Git repositories, Git Graph Explorer asks which repository to show when you open the graph.

### Native Diff Integration

Click any file in a commit to open a native VS Code diff tab, labeled as `file (commitA ↔ commitB)`. No external tools required.

### Commit Details

Select any commit to see a full breakdown: changed files, additions/deletions per file, total stats and the full commit message.

### Branch Management

Create, delete, checkout and merge branches directly from the graph — no terminal needed.

### Remote Actions

Fetch, pull and push directly from the Git Graph Explorer panel or using the Command Palette.

### Working Tree Panel

Stage, unstage and discard individual files. View staged, unstaged and conflicted files side by side. Commit with a message without leaving the panel.

### Worktree Manager

Manage multiple simultaneous checkouts of the same repository without switching branches. Open the **Worktree Manager** from the graph toolbar to:

- **List** all linked worktrees with their branch, HEAD hash and path.
- **Add** a worktree by checking out an existing branch or creating a new one — the target directory path is pre-filled with a sensible default and is fully editable.
- **Open in new window** — opens any linked worktree as a separate VS Code workspace in a new window instantly.
- **Remove** a worktree with inline confirmation. If the worktree has uncommitted changes, a force-remove prompt is shown inline before proceeding.

### Search & Filters

Filter the graph by commit message, hash, author, branch or date range.

### Commit Context Menu

Right-click any commit to: checkout, cherry-pick, create a branch from it, open the interactive rebase planner with that commit as the base, copy the hash or open it in the terminal.

The interactive rebase planner is also available from the graph's **More Actions** menu. It supports reordering commits, squash, fixup, reword, edit and drop, with a live history preview. Changed files open in VS Code's native side-by-side diff against the selected base. Run **Check for conflicts** to replay the plan in a disposable worktree before changing the current branch; it identifies the first conflicting commit and files, then can be run again after resolution. Git Graph Explorer saves local history snapshots before rewriting or restoring history. Use **Restore saved history** in the repository status banner to choose a snapshot; each restore also saves the current history so you can switch back. Active replays show the current commit subject and progress. Edit pauses the rebase with an **Amend commit** terminal action and Continue in the repository status banner.

---

## Requirements

- Git must be installed and available in `PATH`.
- A folder with a valid Git repository must be open in VS Code.

---

## Commands

| Command | Description |
| --- | --- |
| `Git Graph Explorer: Open Graph` | Opens the Git Graph Explorer panel |
| `Git Graph Explorer: Refresh` | Reloads the graph |
| `Git Graph Explorer: Fetch` | Fetches from remote |
| `Git Graph Explorer: Pull` | Pulls from remote |
| `Git Graph Explorer: Push` | Pushes to remote |
| `Git Graph Explorer: Create Branch` | Creates a new branch |
| `Git Graph Explorer: Commit Changes` | Commits staged changes |

All commands are also accessible from the Command Palette (`Ctrl+Shift+P`).

---

## Getting Started

1. Open a Git repository in VS Code.
2. Click the **Git Graph Explorer** icon in the Source Control title bar, or run `Git Graph Explorer: Open Graph` from the Command Palette.
3. Browse commits, click to see details, and use the toolbar for branch and remote actions.

---

## Privacy

Git Graph Explorer uses the local Git CLI only. No data is sent to any remote service and no credentials are stored or read by the extension.
