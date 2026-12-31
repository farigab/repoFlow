# Changelog

## 1.4.8 - 2026-12-31

### History and navigation

- **Added:** Choose **Focus** beside the branch summary or **Focus Mode** in the History command palette to follow the first-parent history of a local or remote branch without checking it out. The status bar shows the focused branch. Select its name to switch focus or use **×** to restore the full graph.
- **Changed:** History, Local Changes, commit details and GitHub views remember scroll positions during navigation. The pull request list also remembers the current page.
- **Changed:** Resize the History split with a pointer or arrow keys. Horizontal and vertical layouts remember their sizes independently. Double-click the divider or press Enter to reset it.

### Performance and feedback

- **Changed:** Background refreshes keep the selected commit open, even outside the visible history, and avoid fetching its details again.
- **Added:** Concurrent Git operations have individual progress indicators. File actions show the affected path and batch staging shows the file count.
- **Added:** Visual regression tests compare History and Local Changes in light and dark themes. Automated tests also cover first-parent history, selection during refresh, concurrent progress, scroll restoration and panel sizing.

## Included commits - 1.4.8

- [3c497f8](https://github.com/farigab/repoFlow/commit/3c497f82b26500383494dd133c95c517fabfb16b) - feat: move Focus Mode to the History branch status bar
- [ae3beab](https://github.com/farigab/repoFlow/commit/ae3beabfcdcac31dc73855740b0b19941839570f) - chore: prepare 1.4.8 and document included changes
- [de3cf28](https://github.com/farigab/repoFlow/commit/de3cf28d95d1b066a99e89422a6e79afecbc1274) - feat: add branch focus, preserve navigation and show individual Git operations

## 1.4.7 - 2026-12-30

### GitHub and pull requests

- **Added:** Browse releases, draft or publish from an existing tag, and optionally rewrite GitHub release notes with Copilot.
- **Added:** Review an excerpt from a failed GitHub Actions job before sending it to Copilot for analysis.
- **Changed:** The PR list remembers filters and search terms during the session. Each PR remembers its last tab. The refresh icon now sits beside **Open on GitHub**.

- **Added:** Actions, issues, linked branches, saved filters, activity notifications, merge readiness and a mark-viewed action in native PR diffs.
- **Added:** Browse open PRs across repositories in the **Workspace** dashboard. VS Code notifies you about comments, approvals and failed checks on your PRs in the active repository.
- **Added:** Composer and discussion drafts survive restarts. Disconnecting clears the current account's drafts in this workspace.

- **Added:** Pin PRs to the top of a repository, track viewed files from the list, and see new comments, approvals, and review requests after the initial sync. Open a PR to mark its activity as read.
- **Changed:** Returning from a PR restores filters, search, page, focus, and scroll position. Recent lists stay available while refreshing or retrying a temporary network failure.
- **Added:** Connect through VS Code from the GitHub button beside Search in History. The button turns green when connected. RepoFlow restores the session silently and remembers when you disconnect.
- **Added:** The GitHub badge counts direct review requests for the current repository. History checks for new requests every two to eight minutes while visible and focused. Branch tooltips show matching open PR numbers.
- **Added:** Choose a repository and remote, switch between **Open**, **Merged**, and **Closed**, and search by title or number. Filter by author or review request, copy links, or open PRs in the browser. Results show the most recently updated PRs first in pages of 30.
- **Fixed:** Switching repositories or remotes refreshes the PR list without reopening GitHub. Refreshing the same repository keeps the current list visible.

### Creating pull requests

- **Changed:** The **New pull request** shortcut in History opens the GitHub composer directly. The separate browser form has been removed.
- **Added:** The composer loads repository templates, supports Markdown editing and preview, and warns when the source and target branches match. RepoFlow remembers the selected template.
- **Added:** The GitHub composer compares published branches, flags duplicate PRs, and lets you select reviewers, assignees, and labels.
- **Added:** Ask Copilot to draft a title and description or review the proposed changes before publishing. You can inspect suggestions before applying them.

### Reviewing and merging

- **Added:** Enable or disable auto-merge with confirmation where supported. Merge readiness shows related open PRs on the base branch to help identify dependencies.
- **Changed:** Review progress shows both the viewed file count and percentage.

- **Added:** Review all available text patches with Copilot. Large reviews ask for confirmation before sending multiple batches.
- **Changed:** Large file lists render rows on demand. Use the arrow keys, Home and End to navigate PR titles and commit files.

- **Added:** See CI status, comment counts, and approvals in the PR list. Open a PR to read its description, inspect check output and logs, join discussions, mention users, reply to threads, approve, or request changes.
- **Added:** Browse changed files as a tree or list with file icons, change counts, and inline patches. Filter by path or change type, expand or collapse folders, copy paths, and ask Copilot to review a single patch.
- **Added:** Sync viewed files with GitHub, track review progress, and filter for unreviewed files or unresolved conversations.
- **Added:** Open read-only VS Code diffs and comment on changed lines. Navigate file rows with the arrow keys, Home, and End. Use Alt+Shift+Up or Alt+Shift+Down in a diff to follow the filtered file list.
- **Fixed:** SVG files open as XML diffs by default. Use the image action to compare them visually. Raster images open side by side.
- **Added:** Check out a PR on a separate local branch or confirm a merge using a repository-supported method. Merge requests verify the reviewed commit before proceeding.

### Local changes

- **Fixed:** Clicking **Uncommitted changes** again closes **Local Changes**, even after viewing a commit. A Webview test covers opening, closing and reopening the panel.
- **Added:** Open **Git Ignore Manager** from Explorer, History or an untracked file in Local Changes. Preview file, folder, extension or custom rules before adding them to the root `.gitignore`. Tracked files stay in the index.
- **Added:** Select files with checkboxes, Ctrl/Cmd-click or Shift-click. Drag selections between Staged and Unstaged, stage or unstage folders, group by file type and inspect tracked line changes on demand.
- **Added:** Smart Commit warns about potentially sensitive filenames and blocks Copilot drafts when these paths are staged. Discard All summarizes staged, unstaged and conflicted files.

### History tools

- **Added:** Start **Git Bisect** from More Actions or the Command Palette. Mark revisions as good, bad or skipped from the History banner, copy the first bad commit hash and reset to the original checkout.
- **Added:** **Cherry-pick Preview** shows the changes and potential conflicts of a single non-merge commit in the native diff editor. Applying the commit requires a clean checkout and a matching target revision.
- **Added:** **Submodule Manager** lists top-level submodules and their recorded revision status. Initialize or update a module, sync its URL or open it in another VS Code window.
- **Added:** Explore a year of commit activity by day, compare a file or selection with the clipboard, and browse file or line revisions in the Explorer timeline.
- **Changed:** History groups related menu actions and shows shortcut hints. Repository settings include category search and a link to extension preferences.

- **Added:** Native range staging from Local Changes, Smart commit, revision comparison, file and line history, full-file blame, previous revision and GitHub permalinks.
- **Added:** Press Alt+/ to search the **Command Palette**. Browse files at a commit with **Time Machine** without checking it out.
- **Changed:** Copilot commit message drafting is now available only in **Smart commit** via **Draft with Copilot**. Removed the duplicate action from the History menu and command palette.
- **Added:** **Branch Cleanup** finds merged or inactive local branches and branches without an upstream. Only branches merged into HEAD and not checked out in a worktree are eligible for deletion after confirmation.
- **Changed:** **Undo Center** filters recent operations and previews files. Reset verifies that the reflog entry still points to the confirmed commit.

### Branches, conflicts, and rebase

- **Added:** **Merge Preview** shows incoming commits, fast-forward availability, changed files and potential conflicts before merging a branch or commit. Inspect the simulated result in the native diff editor. The extension rechecks both revisions before merging.
- **Added:** Branch Health highlights inactive, merged, diverged and untracked branches. Quick Switch returns to the previous local branch. Checkout can stash changes, including untracked files, for manual recovery.
- **Added:** Cherry-pick multiple commits in parent-first order and save manual checkpoints. Automatic checkpoints preserve committed history before resets, amends, drops and multi-commit cherry-picks.
- **Added:** Configure protected branch names or prefixes to block direct commits, deletions and force pushes from the extension.
- **Changed:** Removed branch group and folder counts. Only outgoing and incoming commit counts appear beside branch names.

- **Changed:** Branch comparison highlights commits unique to each side.
- **Changed:** Branch creation now offers **Feature** (`feature/`) and **Custom** in place of **Feat** and **Other**.
- **Added:** Delete nested local branches from a folder after confirmation. The current branch and remote branches are preserved.
- **Added:** Ask Copilot to suggest resolutions for multiple text conflicts during a merge or rebase. Review each diff, apply selected changes, mark files resolved, and continue the operation. Binary conflicts remain manual.
- **Fixed:** Restored progress reporting for standalone rebases.

### Reliability and performance

- **Fixed:** The extension now compiles decorators for ES2022 to prevent an activation failure in VS Code. VSIX validation now checks the packaged JavaScript entry point for syntax errors.
- Git Graph Explorer blocks overlapping writes in the same checkout while allowing reads and operations in other repositories. The busy indicator stays visible until all active operations finish.
- History detects branch switches from the terminal, including in linked worktrees and during background fetches. It also checks HEAD when the window regains focus.
- The GitHub PR list keeps existing results during temporary outages and retries after 3, 10 and 30 seconds. Failed reads can resume when connectivity returns. The extension respects rate limits and never automatically replays writes.
- Stage All and Unstage All update the index in one batch and skip unresolved conflicts.
- Inline blame loads 512 lines at a time. Bounded caches and releasing graph data when History closes reduce memory use in large repositories.

- History reuses graph connections when loading more commits or adding new commits in a straight line.
- Views share cached history and commit details, combine concurrent branch and status reads, and cancel obsolete requests when no other view needs them.
- Local Changes renders only nearby rows in file groups with more than 100 entries.
- The webview loads GitHub, Smart Commit and the model picker on demand. Copilot model discovery starts when you open the picker.
- **Output > Git Graph Explorer** flags Git commands taking at least one second with `[slow git]` and their duration.

### Interface and maintenance

- **Changed:** Unified typography, spacing, headers, menus, dialogs and keyboard focus styles across the Webview. More Actions now groups commands by task and respects the available window height.
- **Fixed:** Local Changes no longer clips the More Actions menu in narrow layouts.
- **Added:** Git integration tests cover bisect, single-commit previews and submodule operations. A Webview test checks access to repository tools with Local Changes open.
- Added browser tests for large file lists, multi-selection, Smart Commit, GitHub reconnection and rate limits.
- CI and the Windows publishing script run automated checks and validate the VSIX manifest, bundled assets and license files. The publishing script uploads the exact package that passed validation.

- **Removed:** The redundant Mini Graph view and its extra Git history queries. **Branches** and the built-in VS Code **Graph** remain available in Source Control.

- **Added:** Local branch and commit favorites, recent repositories and branches, tag management, compact spacing and controls for notifications and prefetching.
- **Changed:** Filter Local Changes by path, collapse file groups and open files in the editor. Theme icons and compact actions make long lists easier to scan.
- **Changed:** Review discussion cards show the author and file context. Preview Markdown before posting and use **Hide bots** to focus on human replies.
- **Changed:** Git Blame loads commit statistics on hover, reuses cached results and includes a **Copy SHA** action.
- **Changed:** Simplified History actions, model selection, PR assignments, stash states, repository settings, branch management and blame hovers. Time Machine is available from commit details and the commit context menu.

- **Changed:** History restores a cached preview, remembers panel sizes and indicates background sync. Hovering over a commit or PR title preloads its details.

- **Changed:** History refreshes in the background. Staging and unstaging refresh only local changes. Fetching unchanged references keeps the current graph in place. Automatic fetch prioritizes the active repository.
- **Changed:** GitHub limits concurrent requests to four, shares duplicate reads, and revalidates cached responses with ETags. Check **Output > Git Graph Explorer** for request counts and cache hits.
- **Changed:** PR search filters loaded results immediately and limits automatic pagination. Use **Search more** to continue. Discussion, files and checks load on demand. Marking a file as viewed updates immediately and rolls back if synchronization fails.
- **Changed:** History renders the visible commit range and surrounding rows, preserves the scroll position across updates, and cancels superseded log requests. GitHub also cancels obsolete reads.
- **Changed:** Skeletons wait 150 ms before appearing. Empty states use consistent icons and actions, and failed reads offer inline retries.
- **Changed:** Loading placeholders follow the layout of History, commit details, AI analysis, pull request forms and reviews, branch comparisons, and rebase plans and previews. They adapt to panel width and respect reduced-motion preferences.
- **Fixed:** Stash, Worktrees, and Undo show their list layouts while Git responds and only display an empty state after a successful lookup.
- **Changed:** Updated dependencies and CI workflows, added a security policy and Dependabot merge automation, and addressed CodeQL findings.

## Included commits - 1.4.7

- [b6cf523](https://github.com/farigab/repoFlow/commit/b6cf523a8d471bf9da5835926ec8914fe497e8a4) - feat: add Git Bisect, cherry-pick previews and submodule management, and unify Webview styles
- [aa54646](https://github.com/farigab/repoFlow/commit/aa5464699a7f95f9b52cc0eedbe1e8035c61514a) - fix: restore extension activation and toggle Local Changes on repeated clicks
- [65a64fd](https://github.com/farigab/repoFlow/commit/65a64fdc356c9ccb2d1493220802973cd5dbfd81) - feat: manage Git ignore rules and preview merges before applying them
- [5b0a60c](https://github.com/farigab/repoFlow/commit/5b0a60c61ba9999573adce5c04873b52c9ab54ab) - feat: guard Git writes, recover GitHub reads and verify Webview and VSIX builds
- [fd5b1d8](https://github.com/farigab/repoFlow/commit/fd5b1d898dc84720eea30d5bcb11184f3d8edfe9) - feat: expand branch safety, batch staging, history and GitHub workflows
- [7366956](https://github.com/farigab/repoFlow/commit/7366956f83bcd9221c5d50ed21de1dc1a1515611) - perf: reuse graph layouts, share Git reads and load webview features on demand
- [73b1237](https://github.com/farigab/repoFlow/commit/73b12374006ddac3ca1b73161b41c5e59d5acbc4) - refactor: keep Copilot commit message drafting in Smart Commit only
- [a358956](https://github.com/farigab/repoFlow/commit/a35895657a9e3cc5c691b3fb65e96a8b3861c721) - docs: record Mini Graph removal in the 1.4.7 changelog
- [962c92f](https://github.com/farigab/repoFlow/commit/962c92f8a81444cdd52bdf93abefcdf39b5c418f) - fix: remove redundant Mini Graph from Source Control
- [2848f98](https://github.com/farigab/repoFlow/commit/2848f986071a98146d644c273c39853352e846dc) - fix: add missing Mini Graph view icon
- [21747d4](https://github.com/farigab/repoFlow/commit/21747d48aa6fadf4a67d2b7ebb610ea153113772) - feat: expand Git history, smart commits and GitHub workflows
- [b489ba2](https://github.com/farigab/repoFlow/commit/b489ba2aab70906a42b6d54afbe16bfcda723694) - feat: refine local changes, PR discussions, repository tools and Git blame
- [198fab4](https://github.com/farigab/repoFlow/commit/198fab480bb895cfed5b0c2f7b8521ee245f1578) - fix automerge
- [b73eef5](https://github.com/farigab/repoFlow/commit/b73eef5db592aca8bde59c7917cf7febf2b4315c) - Merge pull request #43 from farigab/dependabot/npm_and_yarn/npm_and_yarn-eecaf74772
- [107e989](https://github.com/farigab/repoFlow/commit/107e98920d99a74e53e8a8a2e0dee1f6589887d4) - auto merge
- [e56ce70](https://github.com/farigab/repoFlow/commit/e56ce706891e45ec52d0c1e3fc207ea2f58c3f5c) - feat: add history tools, workspace PR dashboard and Copilot reviews
- [a61c380](https://github.com/farigab/repoFlow/commit/a61c380a5a8cec912a64ae0c64172229481fb9f1) - perf: streamline history refreshes, GitHub requests and loading states
- [8bbc805](https://github.com/farigab/repoFlow/commit/8bbc805dd0107915cd8d61f3f6f57e2135d787b6) - feat: conexão com github API
- [09a773e](https://github.com/farigab/repoFlow/commit/09a773e3ba4ca6c4a8278d3b5fc829588b90cf8d) - deps: bump minimatch
- [c01e683](https://github.com/farigab/repoFlow/commit/c01e68396fb710337d8ba5742c24b4cab0469c3f) - feat(pr): remember template selection
- [8580546](https://github.com/farigab/repoFlow/commit/85805462efed03e492eab5b3812e00902326b37e) - feat(pr): add repository templates and Markdown preview
- [33c4625](https://github.com/farigab/repoFlow/commit/33c46250cc2d9199233067823e41d435f9195267) - auto-merge
- [96a9052](https://github.com/farigab/repoFlow/commit/96a90522eb9788c8251b1e0d08331753b1956d2a) - security.md
- [ae927bf](https://github.com/farigab/repoFlow/commit/ae927bffd196654d1c41540092bedea6faf3acf3) - fix dependencies
- [2cd7609](https://github.com/farigab/repoFlow/commit/2cd760941b5f2c7698faf8cb53dc536b50b230df) - Restore standalone rebase progress reporting
- [061da94](https://github.com/farigab/repoFlow/commit/061da9447938963f1bdca0c10106e90cc576eada) - Fix CodeQL security findings
- [40e440d](https://github.com/farigab/repoFlow/commit/40e440dedc5e46b3507315c378da25c6b68452dc) - ajuste no yml
- [36f7d49](https://github.com/farigab/repoFlow/commit/36f7d496b76b643843820ae7e25a14abf6eb6fe6) - fixed possibly null
- [00ed4a3](https://github.com/farigab/repoFlow/commit/00ed4a31af184c50a4393e378943725fe83e1b60) - Merge branch 'main' of https://github.com/farigab/repoFlow
- [fb29d64](https://github.com/farigab/repoFlow/commit/fb29d6458cadd757172d3ae1fac32695de7bc611) - Merge pull request #42 from farigab/dependabot/npm_and_yarn/npm_and_yarn-678b280d76
- [2fd3ecc](https://github.com/farigab/repoFlow/commit/2fd3ecc1993d61a05a6accdaf375aa5b9d32bf2a) - deps: bump cross-spawn

## 1.4.5 - 2026-12-20

- **Changed:** Planned rebases now use a visual per-commit review with changed-file summaries and direct diff access, plus Continue, Skip, and Abort actions; conflicts and edit stops resume in the same guided session.
- **Changed:** The rebase review file list is more compact and easier to scan, with file names, paths, statuses, and change counts aligned consistently.

## 1.4.1 - 2026-12-20

- **Changed:** Refreshed the extension icon and hero artwork with a paper-and-watercolor treatment in sage, muted blue, lavender, and terracotta.
- **Fixed:** Rebase plans now accept merge commits preserved with the **Merge** action.

## 1.4.0 - 2026-12-20

- **Changed:** The commit graph now keeps lanes aligned, presents commit metadata in clearer columns, and adapts its layout to narrow panels.
- **Changed:** Commit details use file-type icons and follow the active VS Code file icon theme for supported image-based icons.
- **Changed:** Git Blame inline annotations and hovers present commit, author, date, and change statistics more clearly.
- **Fixed:** Automatic fetch now checks every Git repository in a multi-repository workspace and continues when one repository's fetch fails.
- **Added:** Local changes can be staged, unstaged, or discarded in bulk, with typed confirmation before discarding all changes.
- **Changed:** File details now include path filtering and controls to expand or collapse folders in bulk.
- **Changed:** The webview and dialogs follow VS Code theme colors and typography, including hover and disabled button states.
- **Changed:** Product labels, command titles, icons, and the loading screen now use the Git Graph Explorer name and branding.
- **Changed:** The graph command, sidebar, webview tab, and status bar now consistently use VS Code's native Git branch icon.
- **Changed:** The Marketplace listing uses the Git Graph Explorer brand image configured in `media/icon.png`; the listing updates when this version is published.
- **Changed:** Operation notices use VS Code notification colors and show a themed progress icon. The minimum supported VS Code version is now 1.110.
- **Changed:** The graph sidebar now prioritizes commit subjects, keeps search and secondary actions usable in narrow panels, and moves remaining actions into its menu.

## Included commits - 1.4.0

- [07d72a1](https://github.com/farigab/repoFlow/commit/07d72a1) - fix: use consistent git branch icon
- [7f73023](https://github.com/farigab/repoFlow/commit/7f73023a5a7b23b92094d57eea9f63cc8fe7d947) - feat: align graph, blame, and file theme icons
- [aa35ac5](https://github.com/farigab/repoFlow/commit/aa35ac531d6d8034f7c7fbb052588099f07743ec) - fix: improve auto-fetch and rebase selection
- [38bd03a](https://github.com/farigab/repoFlow/commit/38bd03ad9191cd35fb5b91a0dcca825d1e8ad239) - feat: add bulk actions and theme branding
- [3cb9ce8](https://github.com/farigab/repoFlow/commit/3cb9ce8708682bc8668b51a0b79c53b308895418) - fix: use native VS Code product icons
- [d87f2ed](https://github.com/farigab/repoFlow/commit/d87f2edd1092be71de1b1a9288cc3a9ab0f1b5c7) - fix: improve graph sidebar in narrow panels

## 1.3.7 - 2026-12-20

- **Changed:** Extension modals now share a consistent fixed-header, scrollable-body, and fixed-footer layout, with responsive layouts for narrow VS Code panels and improved keyboard focus handling.
- **Changed:** Stash, branch comparison, undo, branch deletion, repository settings, and rebase dialogs now use clearer list sizing, inline guidance, and action placement.
- **Fixed:** The rebase preview now scrolls inside its panel instead of being clipped by the footer, and changed files stay aligned in readable rows.
- **Fixed:** The rebase preview content now keeps its height and remains visible while the preview body scrolls.
- **Changed:** The conflict check stays available beside the commit timeline, even when the preview includes many commits.
- **Changed:** The rebase planner now gives commit actions a consistent column, clearer spacing, and a more balanced preview pane across wide and narrow panels.

## Included commits - 1.3.7

- [4c52804](https://github.com/farigab/repoFlow/commit/4c528049123feafe31f3de9000bf3b97b899e66d) - feat: redesign repository dialogs with responsive layouts
- [a9afb9b](https://github.com/farigab/repoFlow/commit/a9afb9b55cd9fb6733d42121d6f7a58203311317) - chore: release extension 1.3.7
- [dfc6af2](https://github.com/farigab/repoFlow/commit/dfc6af2d451e71fae4e1e002734a243470ac2b3c) - style: align extension modal layouts
- [a59a9d7](https://github.com/farigab/repoFlow/commit/a59a9d70ce413f671d1fd1245f8da64e1fcc397a) - fix: prevent rebase preview clipping
- [31f51fd](https://github.com/farigab/repoFlow/commit/31f51fde068e52cc0dbc91986062d2b461100256) - style: refine rebase planner layout
- [d85f76c](https://github.com/farigab/repoFlow/commit/d85f76c2592cfb6977083584e21ad1aeeb5fa62f) - style: simplify extension interface
- [b79cb00](https://github.com/farigab/repoFlow/commit/b79cb00c079fadc841cf57caaf84adc33ce1e146) - fix: restore visible rebase preview
- [601bb1d](https://github.com/farigab/repoFlow/commit/601bb1d9b3f3a031c9dad7354648084081b23078) - fix: keep rebase conflict check visible

## 1.3.6 - 2026-12-20

- **Added:** Rebase changed files open in VS Code's native side-by-side diff view against the selected base.
- **Added:** Rebase plans can be checked for conflicts in a disposable worktree before rewriting the current branch. The check reports conflicting paths and leaves the original branch untouched.
- **Changed:** Edit pauses now include an **Amend commit** terminal action alongside Continue, and preflight checks continue through Edit pauses to inspect later commits.
- **Added:** Saved histories can be selected from the repository status banner. Restoring one also saves the current history, so users can switch back.
- **Changed:** Rebase progress includes the commit subject, and preflight results explain that the check stops at the first conflicting commit.
- **Added:** Conflict files can be opened and marked resolved from the status banner; the banner identifies the commit being replayed and reveals Continue after all conflicts are staged.
- **Added:** Rebase backups show their source branch and creation time, can be deleted with confirmation, and are automatically limited to the 10 most recent snapshots.
- **Changed:** Rebase plans are checked for stale or incomplete commit lists, empty results, invalid squash/fixup sequences, and accidental merge flattening. The planner layout now adapts to narrow and short windows.
- **Added:** Git integration tests now cover multiline reword, squash, fixup, drop, edit/continue, merge preservation, and conflict preflight cleanup.
- **Commits:** [Extension `e120b1e`](https://github.com/farigab/repoFlow/commit/e120b1e0c9addc6a7157a38d1937cbce69cbc4fe) · [Desktop app `54d09a1`](https://github.com/farigab/repoflow-app/commit/54d09a1299f9202bb84ec291819009b874a1a9d1) — `feat: improve rebase recovery guidance`.

## 1.3.5 - 2026-12-20

- **Added:** Interactive rebase planning with commit reordering, squash, fixup, drop, reword (including multiline messages), and edit/pause workflows.
- **Added:** Rebase previews now show changed files that open directly in the native VS Code editor when clicked.
- **Added:** Rebase plans can be preflighted for conflicts in a disposable worktree, with the first conflicting commit and files identified before changing the current branch.
- **Added:** Every rebase saves a local history backup that can be restored from the repository status banner; active replays report their current commit and progress.
- **Added:** Merge commits are preserved during rebases, with incompatible reordering and combine actions disabled while preserving merge topology.
- **Added:** Repository status now offers a confirmed `--force-with-lease` push for safely publishing rewritten history.
- **Changed:** Repository status and branch comparison surfaces explain divergence and make conflict resolution actions easier to reach.

## 1.3.4 - 2026-12-15

- **Changed:** Commit graph lanes are more compact when many branches and merges are visible.
- **Fixed:** Commit Details now remains scrollable in short webviews, and receives more space by default in the stacked layout.

## 1.3.3 - 2026-11-03

- **Changed:** The extension's display name is now Git Graph Explorer.

## 1.3.2 - 2026-11-03

- **Added:** Opening the Git graph in a workspace with multiple repositories now prompts you to choose which repository to display.
- **Fixed:** RepoFlow now detects Git repositories nested inside workspace folders and refreshes the branch list when switching the selected repository.

## Included commits - 1.3.2

- [efa2510](https://github.com/farigab/repoFlow/commit/efa2510) - feat: add support for multiple Git repositories and improve graph view handling

## 1.3.1 - 2026-05-13

- **Fixed:** Branch comparison now reports changed files from the selected branch tips, so file lists stay populated even when merge-base comparisons would be empty.
- **Added:** Changed files in the Compare Branches modal can now be opened directly in the native VS Code side-by-side diff view.
- **Changed:** The Compare Branches result view now has clearer loading feedback, explicit empty states, summary metrics, and a more polished changed-files list.
- **Fixed:** The build script now resolves entry points from the repository root, making local builds more reliable across Windows shells and sandboxed environments.
- **Changed:** Git operation parser tests are now included in the default test script.

## Included commits - 1.3.1

- fix: improve branch comparison changed files and native diffs

## 1.3.0 - 2026-05-07

- **Fixed:** Opening commit diffs from Git blame now tracks the file path as it existed in the blamed commit and follows renames/root history, avoiding empty or incorrect diffs when the file changed name over time.
- **Changed:** Added test coverage for blame parsing so historical filenames from `git blame --porcelain` are preserved and used by the diff flow.

## Included commits - 1.3.0

- [4cd51ea](https://github.com/farigab/repoFlow/commit/4cd51ea) - feat: enhance blame functionality with file path tracking and update tests

## 1.2.9 - 2026-05-07

- **Changed:** CommitDetails component was refactored for improved tab navigation and a cleaner UI layout.
- **Changed:** The resizable split layout now supports top and bottom boundary adjustments for improved responsiveness across different panel sizes.

## Included commits - 1.2.9

- [91dac99](https://github.com/farigab/repoFlow/commit/91dac99) - feat: enhance resizable layout with top and bottom adjustments for improved responsiveness
- [e039c3f](https://github.com/farigab/repoFlow/commit/e039c3f) - feat: refactor CommitDetails component for improved tab navigation and UI layout

## 1.2.8 - 2026-05-07

- **Added:** Commit Details now includes on-demand AI commit analysis powered by GitHub Copilot models, with executive/technical review modes, analysis caching, diff truncation handling, and inline actions to copy the result or open it as a commit note.
- **Added:** RepoFlow now lets users choose the model used for commit analysis, including an `Auto` option and an in-app model picker modal that shows provider, family, version, description, and the currently selected model.
- **Changed:** The Commit Details sidebar was refined to better support long AI reviews, including internal scrolling plus collapsible analysis and changed-files sections to reduce layout pressure.

## Included commits - 1.2.8

- [36e956f](https://github.com/farigab/repoFlow/commit/36e956f) - feat: add model selection for commit analysis and UI enhancements
- [312adeb](https://github.com/farigab/repoFlow/commit/312adeb) - feat: enhance commit analysis with mode selection and UI improvements
- [746efcf](https://github.com/farigab/repoFlow/commit/746efcf) - feat: implement commit analysis feature with AI integration and UI enhancements

## 1.2.7 - 2026-05-02

- **Added:** Git blame hover actions now support opening commit diffs directly, with stricter validation around commit and file inputs before invoking Git operations.
- **Added:** The graph webview now has a dedicated toolbar and repository status banner, plus a refactored graph UI structure with focused components and updated styling.
- **Changed:** Git command execution, operation parsing, and input validation were split into dedicated utilities with expanded automated test coverage and CI checks.

## Included commits - 1.2.7

- [04b1f56](https://github.com/farigab/repoFlow/commit/04b1f56) - feat(blame): enhance GitBlameController with commit diff functionality and validation
- [e1a2d52](https://github.com/farigab/repoFlow/commit/e1a2d52) - feat(graph): add GraphToolbar and RepoStatusBanner components with styles
- [6257dc7](https://github.com/farigab/repoFlow/commit/6257dc7) - feat: Add Git input validation utilities and tests

## 1.2.6 - 2026-05-02

- **Added:** Repository Settings now supports configuring `core.hooksPath` directly from the UI.
- **Added:** Git Hooks management in Repository Settings, including actions to open the hooks folder, create/open common hooks (`pre-commit`, `commit-msg`, `pre-push`), create/open custom hooks by name, and show which hook scripts already exist.

## Included commits - 1.2.6

- [a701efdc](https://github.com/farigab/repoFlow/commit/a701efdc) - feat: add Git hooks configuration and management features in settings

## 1.2.5 - 2026-05-01

- **Fixed:** Manual and automatic fetch now share a coordinator that deduplicates concurrent fetches and suppresses watcher-triggered graph refreshes caused by the fetch itself, avoiding repeated `Refreshing Git graph...` cycles after a single fetch.

## Included commits - 1.2.5

- [edc83528](https://github.com/farigab/repoFlow/commit/edc83528) - feat: implement GitFetchCoordinator for managing fetch operations and integrate with various components

## 1.2.4 - 2026-05-01

- **Fixed:** Discarding a newly staged file (`A`) now correctly removes it from index/worktree via `git rm --force`, instead of attempting `restore` against `HEAD`.
- **Fixed:** Branch creation no longer suppresses real failures; when both create and switch fail, the error is propagated to the UI.
- **Fixed:** Stash flows (`stash/apply/pop`) now stop follow-up steps when the main action fails, preventing misleading UI state updates.
- **Fixed:** Symbolic remote branches such as `origin/HEAD` no longer appear as operable branches in the tree.
- **Fixed:** The `RepoFlow: Commit Changes` command now handles commit errors with consistent user-facing feedback.
- **Fixed:** `revealCommit` is now sent only when the target commit exists in the current snapshot, avoiding attempts to reveal commits that are not loaded.
- **Fixed:** Git blame hover content now escapes commit metadata before rendering Markdown and only trusts the `repoFlow.revealCommit` command link, preventing untrusted commit messages, authors, or emails from injecting unexpected Markdown commands.
- **Fixed:** Searching the graph for a hash-like value now resolves the commit directly instead of only filtering the currently loaded page, so older commits outside the initial limit can still be found.
- **Fixed:** Checking out a remote branch from the Branches view now preserves the selected remote ref and avoids switching to a same-named local branch that tracks a different remote.
- **Added:** Branch comparison flow with ahead/behind counts, commit lists on both sides, and changed-file summary (including additions/deletions) for selected base/target branches.
- **Added:** "Undo Last Operation" flow based on reflog, allowing a reset to previous `HEAD@{n}` positions from both command and webview flows.
- **Added:** Stash preview now opens native VS Code side-by-side diffs per file (with file picker and "open all" option), so stash changes can be reviewed before `apply`, `pop`, or `drop`.
- **Added:** Automatic background fetch while the VS Code window is focused (`repoFlow.autoFetch.enabled` / `repoFlow.autoFetch.intervalSeconds`), so RepoFlow detects remote-only updates (including GitHub web merges) without manual fetch.
- **Changed:** Graph header actions were reorganized to reduce visual clutter by grouping secondary actions under a "More Actions" menu.

## Included commits - 1.2.4

- [453a991](https://github.com/farigab/repoFlow/commit/453a991) - feat: add branch comparison and undo functionality with corresponding UI components
- [fe4d80d](https://github.com/farigab/repoFlow/commit/fe4d80d) - feat: add error handling to commitChanges command and improve commit reveal logic
- [b1981db](https://github.com/farigab/repoFlow/commit/b1981db) - feat: enhance discardFile method to handle staged additions and improve error handling in Git operations
- [8ec60e3](https://github.com/farigab/repoFlow/commit/8ec60e3) - feat: enhance stash functionality and UI improvements
- [64291ef](https://github.com/farigab/repoFlow/commit/64291ef) - fix: update changelog with new fixes for Git blame, commit search, and remote branch checkout
- [4b3301f](https://github.com/farigab/repoFlow/commit/4b3301f) - fix: enhance branch checkout handling and error messaging

## 1.2.3 - 2026-04-23

- **Fixed:** Prevent passing a stray pathspec `.` to `git merge` when merging from the Branches view. The extension now sanitizes branch names and rejects obviously invalid inputs before invoking Git, avoiding errors like `git -C <repo> merge teste .`.
- **Changed:** `repoFlow.branches.merge` now passes explicit ref names (`refs/heads/<name>` or `refs/remotes/<remote>/<name>`) to the repository layer to avoid ambiguity between branch names and pathspecs.
- **Changed:** `GitCliRepository.merge` trims and sanitizes the supplied source ref and throws a friendly error for invalid values.

## Included commits - 1.2.3

- [fcf7720](https://github.com/farigab/repoFlow/commit/fcf7720) — fix: sanitize merge inputs and avoid passing pathspec '.' to `git merge`

## 1.2.2 - 2026-04-22

- **Fixed:** Creating a branch from a remote ref (e.g. `origin/name`) could leave HEAD on the previous branch causing subsequent commits to land on the wrong branch (e.g. `develop`). `createBranch` now ensures the new branch is checked out and sets upstream when appropriate.
- **Fixed:** Remote detection no longer relies on the presence of `/` in the ref (local branch names commonly contain slashes). The implementation now verifies `refs/remotes/<ref>` so names like `hotfix/teste` are not misclassified as remote.
- **Added:** `Amend Last Commit` support in the commit flows. The `RepoFlow: Commit Changes` command and the commit prompt in the graph webview now offer an "Amend Last Commit" action; when chosen the extension runs `git commit --amend -m "<message>"` so users can update the latest commit from the UI.
- **Changed:** The `GitStagingPort.commit` signature now accepts an optional `amend?: boolean` and the `GitCliRepository` implementation supports the `--amend` flag.

## Included commits - 1.2.2

- [59088e1](https://github.com/farigab/repoFlow/commit/59088e1) — feat: add support for amending commits and prompt user for commit action
- [abaeb66](https://github.com/farigab/repoFlow/commit/abaeb66) — feat: enhance branch creation logic to handle remote branches and existing branches

## 1.2.1 - 2026-04-20

- **Refactor:** Cleaned up `provideHover` in `GitBlameController`: hoisted shared `lineLength`/`range` computation, removed dead `dateLine` ternary (guaranteed non-empty after the uncommitted early-return), and fixed a double blank line that appeared in the tooltip when a commit had no author email.

## Included commits - 1.2.1

- [3cc75e3](https://github.com/farigab/repoFlow/commit/3cc75e3) — refactor: improve hover message handling for uncommitted changes in GitBlameController

## 1.2.0 — 2026-04-20

- **Changed:** Show author email in Commit Details (webview). The Commit Details panel now displays the author's email beneath their name.

## Included commits - 1.2.0

- [29629bf](https://github.com/farigab/repoFlow/commit/29629bf) — feat: display author email in Commit Details panel

## 1.1.9 — 2026-04-20

- **Changed:** Refactor `buildRepoSummary` to simplify summary construction and reduce cognitive complexity.
- **Fixed:** Deleting a remote branch that no longer exists no longer surfaces an unhandled git error. The extension now prunes local remote-tracking refs (runs `git fetch --all --prune`) and shows a friendly message so the Branches view refreshes and stale remote refs are removed.
- **Refactor:** Simplified `parseWorktreeStatusV2` (reduced cognitive complexity) and updated the branch-ab regex to use `\d`.
- **Refactor:** Simplified `parseBlameOutput` by extracting metadata parsing into `readBlameMeta`, inverted a negated condition for clarity, and lowered overall complexity.
- **Fixed:** Implemented a best-effort `openFile` fallback in `GitCliRepository` so callers that use the view port will open files in the editor; failures are logged to the extension output.
- **Chore:** Minor lint/code-style tweaks.

## Included commits - 1.1.9

- [08c5417](https://github.com/farigab/repoFlow/commit/08c54170915d7e6a25d3af498bb0c2572a796c16) — refactor: streamline repo summary construction by modularizing helper functions
- [3ac30be](https://github.com/farigab/repoFlow/commit/3ac30beb859a10f2c736927b3ecc5c67ffd7db13) — refactor: enhance error handling in deleteRemoteBranch function and improve path escaping

## 1.1.8 — 2026-04-19

- **Added:** Centralized Git watchers and registration for repository events; improved command registration for repo-level actions.
- **Changed:** Refactor of model imports and module structure to reduce coupling and simplify component wiring.
- **Fixed:** Add watcher for `COMMIT_EDITMSG` to improve detection of special Git states (merge/rebase/cherry-pick).

## Included commits - 1.1.8

- [1dda154](https://github.com/farigab/repoFlow/commit/1dda154) — feat: implement Git watchers and command registration for improved repository management
- [7b7b801](https://github.com/farigab/repoFlow/commit/7b7b801) — fix: add file system watcher for COMMIT_EDITMSG to enhance Git state tracking
- [a914a7a](https://github.com/farigab/repoFlow/commit/a914a7a) — refactor: simplify BranchTreeItem initialization and enhance display logic
- [64b4474](https://github.com/farigab/repoFlow/commit/64b4474) — Refactor model imports and restructure codebase

## 1.1.7

- **Create Branch** option to repository actions and improve status bar summary
- Improve branch deletion functionality with support for force option and enhanced UI interactions

## 1.1.6

- Fixed **Show in RepoFlow** from blame now reliably opens the commit detail panel: a useEffect that syncs the selected commit with the graph snapshot was unconditionally clearing requestedCommitHashRef whenever selectedCommitHash was undefined. Because a graphSnapshot message can arrive between the revealCommit and commitDetail messages, the ref was being wiped out before the detail payload arrived, causing the guard to reject the message and leave the panel empty. The ref is now managed exclusively by user-action handlers (handleSelectCommit, handleSelectUncommitted, revealCommit, and the detail panel's onClose).

## 1.1.5

- **Branch ahead/behind indicators**: the branch tree view now shows `↑N` (commits to push) and `↓N` (commits to pull) as secondary text beside each branch that has an upstream. Both arrows appear together when diverged (e.g. `↑2 ↓1`). Falls back to `→ upstream` when in sync.

## 1.1.4

- adjust commit detail message handling for smoother UI updates

## 1.1.3

- **feat: Delete remote branch support**: added `deleteRemoteBranch` method to the `GitRepository` interface and implemented it in `GitCliRepository`, enabling remote branch deletion directly from the branch tree view.

## 1.1.2

- **Fixed checking out a remote branch no longer enters detached HEAD**: when checking out a remote branch (e.g. `origin/feat/changes`) from the branch tree, git now receives only the local name (`feat/changes`), correctly creating or switching to the local tracking branch instead of pointing to a bare commit.
- **Fixed `feat/` subfolders (and similar) now appear correctly under the Remote group**: the branch tree hierarchical grouping is now recursive. Branches such as `origin/feat/changes` produce the full hierarchy **Remote → origin → feat → changes** at any nesting depth.

## 1.1.1

- **Branch Tree View in Source Control**: a new collapsible **BRANCHES** section now appears in the Source Control sidebar (below REPOSITORIES / CHANGES), displaying all local and remote branches organised hierarchically by prefix.
  - Branches with a `/` in their name (e.g. `feat/login`, `hotfix/crash`) are automatically grouped under a named folder (`feat`, `hotfix`, etc.).
  - Branches without a prefix remain flat at the root of the Local or Remote group.
  - The currently checked-out branch is highlighted with a green icon and a `●` badge.
  - Upstream tracking info (e.g. `ahead 2 · behind 1`) is shown as secondary text beside each branch.
  - **Inline Checkout** button on every branch row.
  - **Right-click context menu** with Checkout, Merge into current, and Delete (with confirmation dialog).
  - A **Refresh** button in the view title bar forces an immediate update.
  - The tree refreshes automatically whenever `.git/refs/**` changes — the same watcher that drives the commit graph.

## 1.1.0

- UI enhancements

## 1.0.9

- **Repo status banner**: a persistent strip below the graph header always shows the current branch, upstream divergence (ahead/behind) and any in-progress special state (MERGING, REBASING, CHERRY-PICKING, REVERTING, BISECTING, detached HEAD).
- **Banner action buttons**: contextual buttons appear directly in the banner — no need to open a terminal:
  - *MERGING / CHERRY-PICKING / REVERTING* → **Continue** / **Abort**
  - *REBASING* → **Continue** / **Skip** / **Abort**
  - Branch *behind upstream* → **Pull** (shows commit count and upstream name)
  - Branch *ahead of upstream* → **Push**
  - **Fetch** button always visible in the banner
- **Conflict file list**: when a merge or rebase leaves conflicts, the banner expands to list each conflicted file as a clickable button that opens the file in the editor for resolution.
- **Last fetch indicator**: the banner displays how long ago the last `git fetch` ran (e.g. `fetched 2h ago`) derived from the `.git/FETCH_HEAD` mtime, with the exact timestamp on hover.
- **Status bar item**: a live status bar entry (bottom-left) shows the current branch, ahead/behind counts and any special state — updated automatically whenever HEAD, the index or refs change, even when the graph panel is closed.
- **Status bar quick-pick**: clicking the status bar item opens a contextual quick-pick with the same actions (Continue/Skip/Abort, Pull, Push, Fetch, Open Graph), so common operations are one click away from anywhere in VS Code.
- **Auto-detection of special states**: `MERGE_HEAD`, `CHERRY_PICK_HEAD`, `REVERT_HEAD`, `BISECT_LOG`, `rebase-merge/` and `rebase-apply/` are watched via `FileSystemWatcher` so the UI reacts within ~250 ms of any state change.
- **Upstream branch tracking**: `git status --porcelain=2` now also reads the `# branch.upstream` header so the exact upstream ref (e.g. `origin/main`) is shown in all summaries.

## 1.0.8

- **Local & remote source branches**: the source branch picker now lists both local and remote (origin) branches, grouped by separator, so you can create a branch from any ref.

## 1.0.7

- **Create Branch button in SCM title bar**: new branch creation button (`+`) now appears next to the "Open Graph" button in Source Control, with visibility synced to the native Git provider.
- **Branch source selection**: the "Create Branch" flow now prompts you to pick a source branch before choosing the type and name, and passes it as `fromRef` to `git branch`.
- **Commit Changes button in SCM title bar**: added icon for the commit command.

## 1.0.6

- UI adjustments: removed icon headers from modals.

## 1.0.5

- **Worktree dirty indicator**: each worktree row now shows an amber `●` badge when there are uncommitted changes — no need to open the worktree to check its status.
- **Detailed worktree status**: staged file count, unstaged/untracked count, commits ahead and commits behind upstream are shown as inline pills per worktree entry.
- **Reveal in Explorer**: new button per worktree row that opens the worktree directory in the OS file explorer.
- **Copy path to clipboard**: new button per worktree row that copies the absolute worktree path, ready to paste in a terminal.
- **Lock / Unlock worktree**: lock icon button toggles `git worktree lock / unlock` on each row, preventing accidental removal. Locked worktrees have the remove button disabled.
- **Move / Rename worktree**: edit icon button expands an inline path input that calls `git worktree move` on confirm, allowing renaming or relocating without recreating the worktree.
- **Detached HEAD worktree**: third creation mode "Commit hash" in the Add Worktree form — creates a detached-HEAD checkout of a specific commit or tag via `git worktree add --detach`.
- **Worktree head badges in the commit graph**: commits that are the current HEAD of a linked (non-main) worktree now display an amber hexagon outline directly on their graph node, similar to how GitLens marks worktree positions.

- Added **Worktree Manager**: create, list, open and remove git worktrees directly from the graph panel.
  - Supports checking out an existing branch or creating a new one in a separate worktree.
  - Each linked worktree can be opened in a new VS Code window with one click.
  - Removing a worktree with uncommitted changes shows an inline force-remove confirmation.
  - Errors (invalid path, branch already checked out, etc.) are displayed inline in the modal.

## 1.0.3

- Fixed alignment issue in the commit graph where commit nodes were slightly misaligned with their corresponding rows.

## 1.0.2

- Fixed "Show in RepoFlow" from Git blame not highlighting the commit in the history when the panel was opened for the first time.
- Fixed "Show in RepoFlow" not scrolling to old commits that were outside the initially loaded 200-commit window — the graph now automatically expands until the target commit is found.

## Initial Version

- Interactive Git history graph with commit details and native VS Code diff integration.
- Built-in Git actions for fetch, pull, push, branch creation, and commit directly from the extension interface.
- Working tree panel for staging, unstaging, and discarding file changes.
- Redesigned search bar with embedded icon, options grouped in a segmented control, match counter, and navigation arrows.
- Modal for deleting local branches with multi-select capability and two-step confirmation.
- Display of uncommitted files in the commit graph.
- Interactive panels for Commit Details and Commit History with responsive behavior and automatic reopening.
- Custom webview for the Git graph with support for branch, remote, and working tree actions.
- Unit tests for graph layout and Git status/log parsing.
