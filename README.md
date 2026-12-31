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

## Working with changes

- **Git Ignore Manager** is available in the Explorer context menu and History's More Actions menu. In Local Changes, use the ignore icon on an untracked file. Preview a file, directory, extension or custom pattern before adding it to the repository's root `.gitignore`. Use **Open .gitignore** to edit or remove rules. Tracked files stay in the index.
- **Merge Preview** runs before a merge from Branches or the History commit menu. It requires Git with `merge-tree --write-tree --stdin` support. Review the incoming commit count, affected files and predicted conflicts. Select a file to compare the committed HEAD with the simulated result, or choose **Continue to merge** and confirm. Uncommitted changes are excluded and may still prevent a merge. Canceling leaves the index, working files and branch untouched.

- Use checkboxes or Ctrl/Cmd-click to select files and Shift-click for a range. Drag between **Staged** and **Unstaged**, or use the selection buttons. Choose **By folder** to stage a directory and its descendants, or **By file type** for a suffix. **Diff stats** counts tracked changes on demand.
- **Quick Switch** uses the previous local branch. A dirty checkout offers to stash tracked and untracked files. The stash stays saved until you apply it. **Branch Health** uses local refs and flags branches whose latest commit is at least 90 days old.
- **Cherry-pick Multiple** lists up to 500 non-merge commits outside the current branch. Review their application order before confirming. **Save Checkpoint** stores HEAD in the existing history backups, not your working files. **Commit Activity** shows the last year of local and remote branch activity.
- Open **File Timeline** or **Line History** from the editor context menu to browse revisions in Explorer. **Compare with Clipboard** compares the selection or the whole file in the native diff editor.
- Smart Commit warns about staged paths such as `.env` or private key filenames and blocks Copilot drafts containing those paths. This filename check cannot detect every secret.

- In **Local Changes**, open a file's diff with its diff icon. Select changed lines and use VS Code's **Stage Selected Ranges** or **Unstage Selected Ranges**. Use **Commit** to open Smart commit. Enter a free-form message or choose a Conventional Commit type and scope. Reuse a recent subject or review a Copilot draft before applying it.
- In **History**, right-click a commit and choose **Select for comparison**, then right-click a second commit and choose **Compare with…**. **Compare Branches** shows unique commits on each side and changed files.
- Right-click in a tracked file and open **Git Graph Explorer** for file history, line history, previous revision, full-file blame or a GitHub permalink. Permalinks point to HEAD. Push the commit before sharing.
- Use the built-in **Graph** in Source Control alongside **Branches**. Toggle favorites from a commit or local branch's context menu. Open **Favorites and Recent**, **Tags** or **Extension Settings** from History's overflow menu. Publishing tags, switching branches and deleting local tags require confirmation.

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `repoFlow.autoFetch.enabled` | `true` | Check remote refs while the VS Code window is focused. |
| `repoFlow.autoFetch.intervalSeconds` | `120` | Seconds between automatic fetch checks; the minimum is 30. |
| `repoFlow.safety.protectedBranches` | `[]` | Block direct commits, deletions and force pushes from this extension for names such as `main` or `release/*`. This does not enforce server rules or control other Git clients. |
| `repoFlow.safety.checkpoints` | `true` | Save committed history before reset, amend, drop and multi-pick. The ten latest backups are shared with rebase recovery. |
| `repoFlow.commitAnalysis.modelSelection` | `auto` | Choose a GitHub Copilot model for commit analysis and conflict assistance, or let the extension select one. |

## Requirements

- Visual Studio Code 1.110 or later.
- Git installed and available in `PATH`.
- A Git repository open in the workspace.
- GitHub Copilot access to use commit analysis and AI conflict assistance.

## Privacy

Git Graph Explorer runs repository operations through the local Git CLI. Fetch, pull, push, and automatic fetch contact the remotes configured in Git and use Git's own credential handling. The extension does not send repository data to a RepoFlow service.

## History tools

- **Focus Mode** under **More Actions** follows the first parent of each commit on a local or remote branch. The checkout stays unchanged. Choose **Exit focus** to restore full History.
- Drag the divider between History and the sidebar, or focus it and press the arrow keys. Hold Shift for larger steps. Double-click or press Enter to reset. Horizontal and vertical layouts remember their sizes independently.
- Scroll positions are remembered within the Webview. Background refreshes keep the selected commit open. Running Git operations appear individually with their action labels.

- **Git Bisect** in **More Actions** starts with HEAD as bad. Choose a known good ancestor, test each checkout, then use **Git Bisect** in the status banner to mark it good, bad or skipped. Reset to return to the original checkout.
- **Cherry-pick Preview** in a commit's context menu simulates a single commit and opens file comparisons in VS Code. Apply from a clean checkout. Merge commits requiring a mainline parent and multiple-commit sequences are outside this preview.
- **Submodule Manager** in **More Actions** lists top-level submodules. Open an initialized module in another window, synchronize its configured URL or check out the revision recorded by the parent repository.

In **History**, press **Alt+/** to search commands. Use **↑**, **↓**, **Home** and **End** to navigate focused commit rows, files and pull requests. Drag the divider to save separate side-by-side and stacked layouts.

- **Time Machine** opens a searchable list of files at a commit. Right-click a commit or use the history icon in its details. Open a text file read-only without changing branches.
- **More Actions → Delete Local Branches → Branch Cleanup** identifies local branches merged into HEAD, inactive for at least 90 days, or missing an upstream. It excludes checked-out branches and common long-lived branch names. Only merged candidates can be deleted, after confirmation.
- In **Smart commit**, choose **Draft with Copilot** to suggest a message based on recent commit subjects and the first 18,000 characters of the staged diff. Review the suggestion before applying it.
- **Undo Center** searches the HEAD reflog and previews files before a confirmed hard reset. Reset can discard uncommitted work.

History keeps a bounded preview of the last repository's initial graph in VS Code workspace storage for reuse within 24 hours. It omits remote URLs, Git configuration values, author emails and working files. Hovering over a commit or PR title briefly preloads its details.

## GitHub and pull requests

- **Merge readiness** shows open PRs associated with the base branch. This is a hint about stacked PRs. **Auto-merge** depends on repository settings and permissions. Enabling it can merge the PR immediately when requirements pass.
- **Releases** lists releases and creates drafts or publishes from an existing tag after confirmation. Optionally rewrite GitHub-generated notes with Copilot.
- On failed runs, choose **Analyze failure** and a job to preview an excerpt before sending it to Copilot. Check the excerpt for secrets. Only the final 18,000 characters of the downloaded preview (up to two million characters) are analyzed.

Open **GitHub** beside the search button in **History** to connect through VS Code and browse open pull requests. Choose a repository and remote, search by title or number, or filter by author and direct review requests. The extension reads GitHub.com remotes from the built-in Git extension. Lists are shown in groups of 30. Pin a PR to keep it above the most recently updated results for that account and repository. The list shows viewed files alongside CI and review status. Returning from a PR restores your filters, search, page, focus and scroll position.

**Actions** lists workflow runs. Open a job log in VS Code, request a rerun or cancel a run after confirmation. **Issues** lists open issues and lets you create a linked branch on GitHub from the default branch. These actions require appropriate repository permissions. **Notifications** shows this session's review requests and activity on your PRs for the monitored repository. **Saved filters** stores the current state, author/reviewer filter and search in workspace storage for the connected account.

In a PR, expand **Merge readiness** for conflicts, checks, review decisions and unresolved discussions. In a native PR diff, use the checkmark to mark the file viewed and the arrows to move between files.

Choose **Workspace** to browse open PRs across GitHub remotes and filter your own PRs or review requests. **Review PR with Copilot** reviews available text patches in batches. GitHub can truncate patches or omit binary content. The extension sends the available text patches to the configured model and displays results locally without posting comments.

The GitHub composer and discussion editor save up to 40 recent drafts per account in workspace storage. Publishing removes the corresponding draft. Disconnecting clears that account's drafts in this workspace. New comments, approvals and CI failures on your own PRs in the active History repository trigger VS Code notifications after the initial sync.

Choose **New pull request** in History to open the GitHub composer directly. If you are signed out, connect first. Select two published branches in the same repository, check the comparison, and edit the Markdown description. Choose **Create as draft** for a draft. The extension sends the title, description and branch names to GitHub when you click the creation button.

Select a PR title to read the description, discussion and file changes. List badges show CI status, conversation comments and approvals. The branch tree shows open PR numbers for matching branches. Filter changed files by path or switch between tree and list views. Select a file to open a read-only VS Code diff of its GitHub revisions (UTF-8 text up to 5 MB per side). Use the chevron for an inline patch. The comparison preview shows up to 300 files with up to 12,000 characters per patch.

In **Files**, check a file to sync its viewed status with GitHub. **Show unreviewed only** and **Unresolved** narrow the list without changing the overall progress. Filter by change type, expand or collapse folders, and use the copy action for repository-relative paths. Use Up/Down or Home/End on file rows and Enter to open. In a PR diff, use **Previous PR File** and **Next PR File** (Alt+Shift+Up/Down) to follow the filtered list. Use the gutter on a GitHub diff hunk to post a line comment. The sparkle action sends only the selected path and patch preview to Copilot.

Raster images open in a side-by-side comparison (10 MB per side). For SVG, select the filename for the XML diff or the image icon for the visual comparison.

The composer checks for duplicate pull requests and autosaves edits in workspace storage per account and repository. Choose reviewers, labels and assignees before publishing. These are applied after creation, subject to repository permissions. **Draft with Copilot** sends the current title and description, commit subjects and a limited diff to the configured Copilot model. Review the suggestion before applying it.

The GitHub badge counts direct review requests on the current History repository (origin, or the first GitHub remote). While the graph is visible and VS Code has focus, checks start at two-minute intervals and slow to four and then eight minutes when activity stays unchanged. Notifications start after the initial sync. A dot marks new activity on open PRs, including comments and approvals. Open a PR to clear its indicator or use **Mark read** to clear all indicators. Use the status buttons to search open, merged or closed pull requests.

Search filters loaded PRs immediately. After a 350 ms pause, the extension can load one more page automatically. Choose **Search more** to continue. Discussion, files and checks load when you open their tabs. If GitHub rejects a **Viewed** change, the previous state returns.

Git commands taking at least one second appear in **Output → Git Graph Explorer** as `[slow git]` with the operation and duration. These timing entries omit command arguments and paths.

Git auto-fetch follows its own settings. To inspect GitHub request counts, cache hits and shared requests, open **Output** and select **Git Graph Explorer**. Look for entries marked `[performance]`.

The webview reuses recent PR lists and statistics for 30 seconds. It keeps first pages in memory for up to five minutes while refreshing them in the background. Use **Refresh** to request fresh data immediately. Disconnecting or switching accounts clears cached pages and unread indicators. Pin preferences are stored separately by account and repository in the webview state.

In PR details, **Review & discussion** supports approvals, change requests, comments, mentions and replies to review threads. **Checks** shows check output and links to logs when available. **Check out PR** fetches the reviewed commit into a separate local branch and requires a clean working tree. Merge actions require confirmation and use the reviewed commit SHA. GitHub applies repository rules and permissions.

**Review with Copilot** sends a limited text diff from the selected GitHub comparison to your configured model for an optional review before publishing. Suggestions stay in the composer.

GitHub authentication uses the repo scope, which includes write access to private repositories. The extension host requests pull requests from GitHub and the view loads the account avatar from GitHub. The token stays in the extension host. Disconnecting clears the list and disables automatic reconnection until you connect again. To sign out of VS Code, use Accounts.

Commit analysis and conflict assistance are optional. When requested, selected commit details and a limited portion of its diff, or the selected conflicted files with their Git stages and applicable `AGENTS.md` / `.github/copilot-instructions.md` guidance, are sent to the selected GitHub Copilot model through VS Code's language model API, subject to your Copilot settings and terms. Conflict suggestions are shown as diffs and are only written to files you select. You can then explicitly mark those files resolved and continue the merge or rebase.

Binary conflicts are not sent to the model and must be resolved manually.

## Feedback

Report issues or suggest improvements on the [GitHub repository](https://github.com/farigab/repoFlow/issues).

## Reliability and verification

Git Graph Explorer rejects concurrent writes to the same working directory while leaving history reads and other repositories available. This guard covers extension operations only. Branch switches made outside the extension are detected through the checkout's HEAD file, including linked worktrees. Focus and terminal events provide additional checks.

The GitHub list keeps the last available data during a temporary failure and retries after 3, 10 and 30 seconds while visible and online. Returning online can resume failed reads. The extension does not replay mutations or automatically retry rate-limited responses.

Run `npm ci` and `npm run verify` with Node 22 and Chrome, Chromium or Edge installed. Set `CHROME_PATH` to the browser executable if necessary. The verification workflow runs lint, TypeScript, Git tests, browser tests of the built Webview, packaging and validation of `out-test/repoflow.vsix`. The browser tests use a simulated VS Code message bridge and GitHub responses. The Windows publishing script publishes that same verified file only after all steps succeed.
