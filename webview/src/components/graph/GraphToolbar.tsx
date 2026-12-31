import { useEffect, useRef, useState } from 'react';

interface GraphToolbarProps {
    reviewCount: number;
    activityCount: number;
    githubAccount?: string;
    onOpenGithub: () => void;
    onSearch: () => void;
    onOpenSettings: () => void;
    onOpenPR: () => void;
    onBrowserPR: () => void;
    onOpenDeleteBranches: () => void;
    onOpenStashModal: () => void;
    onOpenWorktreeModal: () => void;
    onOpenBranchCompareModal: () => void;
    onOpenUndoModal: () => void;
    onOpenRebasePlanner: () => void;
}

export function GraphToolbar({
    activityCount, reviewCount, githubAccount,
    onOpenGithub,
    onSearch,
    onOpenSettings,
    onOpenPR, onBrowserPR,
    onOpenDeleteBranches,
    onOpenStashModal,
    onOpenWorktreeModal,
    onOpenBranchCompareModal,
    onOpenUndoModal,
    onOpenRebasePlanner
}: GraphToolbarProps) {
    const githubLabel = githubAccount ? `GitHub: connected as @${githubAccount} · ${reviewCount} awaiting your review · ${activityCount} PRs with new activity` : 'Connect to GitHub';
    const [moreActionsOpen, setMoreActionsOpen] = useState(false);
    const moreActionsRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const onPointerDown = (event: globalThis.MouseEvent) => {
            if (!moreActionsRef.current) return;
            if (!moreActionsRef.current.contains(event.target as Node)) {
                setMoreActionsOpen(false);
            }
        };

        window.addEventListener('mousedown', onPointerDown);
        return () => window.removeEventListener('mousedown', onPointerDown);
    }, []);

    const runMenuAction = (action: () => void): void => {
        setMoreActionsOpen(false);
        action();
    };

    return (
        <div className="panel__header-actions" ref={moreActionsRef}>
            <button id="github-history" type="button" className="panel__settings-btn" onClick={onOpenGithub} title={githubLabel} aria-label={githubLabel}>
                <i className="codicon codicon-github" data-connected={Boolean(githubAccount)} aria-hidden="true" />
                {githubAccount && activityCount > 0 && <span className="activity-dot" />}
                {githubAccount && reviewCount > 0 && <span className="review-count" aria-hidden="true">{reviewCount}</span>}
            </button>
            <button type="button" className="panel__settings-btn" onClick={onSearch} title="Find in history" aria-label="Find in history">
                <i className="codicon codicon-search" aria-hidden="true" />
            </button>
            <button
                type="button"
                className="panel__settings-btn graph-toolbar__wide-action"
                id="new-pull-history"
                onClick={onOpenPR}
                title="New pull request"
                aria-label="New pull request"
            >
                <i className="codicon codicon-git-pull-request-create" aria-hidden="true" />
            </button>
            <button
                type="button"
                className="panel__settings-btn graph-toolbar__wide-action"
                onClick={onOpenWorktreeModal}
                title="Worktree Manager"
                aria-label="Worktree Manager"
            >
                <i className="codicon codicon-repo-clone" aria-hidden="true" />
            </button>
            <button
                type="button"
                className="panel__settings-btn graph-toolbar__wide-action"
                onClick={onOpenStashModal}
                title="Git Stash"
                aria-label="Git Stash"
            >
                <i className="codicon codicon-archive" aria-hidden="true" />
            </button>
            <button
                type="button"
                className="panel__settings-btn"
                onClick={() => setMoreActionsOpen((open) => !open)}
                title="More Actions"
                aria-label="More Actions"
                aria-expanded={moreActionsOpen}
            >
                <i className="codicon codicon-ellipsis" aria-hidden="true" />
            </button>
            {moreActionsOpen ? (
                <div className="panel-actions-menu">
                    <button type="button" className="graph-toolbar__compact-action" onClick={() => runMenuAction(onOpenPR)}>
                        <i className="codicon codicon-git-pull-request-create" aria-hidden="true" /> New pull request
                    </button>
                    <button type="button" onClick={() => runMenuAction(onBrowserPR)}>
                        <i className="codicon codicon-link-external" aria-hidden="true" /> Open Pull Request in Browser
                    </button>
                    <button type="button" className="graph-toolbar__compact-action" onClick={() => runMenuAction(onOpenWorktreeModal)}>
                        <i className="codicon codicon-repo-clone" aria-hidden="true" /> Worktree Manager
                    </button>
                    <button type="button" className="graph-toolbar__compact-action" onClick={() => runMenuAction(onOpenStashModal)}>
                        <i className="codicon codicon-archive" aria-hidden="true" /> Git Stash
                    </button>
                    <button type="button" onClick={() => runMenuAction(onOpenBranchCompareModal)}>
                        <i className="codicon codicon-git-compare" aria-hidden="true" /> Compare Branches
                    </button>
                    <button type="button" onClick={() => runMenuAction(onOpenUndoModal)}>
                        <i className="codicon codicon-history" aria-hidden="true" /> Undo Last Operation
                    </button>
                    <button type="button" onClick={() => runMenuAction(onOpenRebasePlanner)}>
                        <i className="codicon codicon-git-merge" aria-hidden="true" /> Interactive Rebase
                    </button>
                    <button type="button" onClick={() => runMenuAction(onOpenDeleteBranches)}>
                        <i className="codicon codicon-trash" aria-hidden="true" /> Delete Local Branches
                    </button>
                    <button type="button" onClick={() => runMenuAction(onOpenSettings)}>
                        <i className="codicon codicon-settings-gear" aria-hidden="true" /> Repository Settings
                    </button>
                </div>
            ) : null}
        </div>
    );
}
