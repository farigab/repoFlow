import { ActivityCalendar } from './ActivityCalendar';
import { RepoDialog } from '../RepoDialog';
import { vscode } from '../../vscode';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

interface GraphToolbarProps {
    repoRoot: string; hash?: string; syncing: boolean;
    reviewCount: number;
    activityCount: number;
    githubAccount?: string;
    onOpenGithub: () => void;
    onSearch: () => void;
    onOpenSettings: () => void;
    onOpenPR: () => void;
    onOpenDeleteBranches: () => void;
    onOpenStashModal: () => void;
    onOpenWorktreeModal: () => void;
    onOpenBranchCompareModal: () => void;
    onOpenUndoModal: () => void;
    onOpenRebasePlanner: () => void;
}

export function GraphToolbar({
    repoRoot, hash, syncing, activityCount, reviewCount, githubAccount,
    onOpenGithub,
    onSearch,
    onOpenSettings,
    onOpenPR,
    onOpenDeleteBranches,
    onOpenStashModal,
    onOpenWorktreeModal,
    onOpenBranchCompareModal,
    onOpenUndoModal,
    onOpenRebasePlanner
}: GraphToolbarProps) {
    const [palette, setPalette] = useState(false);
    const [query, setQuery] = useState('');
    const showPalette = () => { setQuery(''); setPalette(true); };
    useEffect(() => {
        const key = (e: KeyboardEvent) => {
            if (e.altKey && e.key === '/' && !document.querySelector('[aria-modal="true"]')) {
                e.preventDefault();
                showPalette();
            }
        };
        window.addEventListener('keydown', key);
        return () => window.removeEventListener('keydown', key);
    }, []);
    const tools = [
        { name: 'Branch Cleanup', icon: 'git-branch', run: () => vscode.postMessage({ type: 'historyTool', payload: { repoRoot, tool: 'cleanup' } }) },
        ...(hash ? [{ name: 'Time Machine · ' + hash.slice(0, 8), icon: 'history', run: () => vscode.postMessage({ type: 'historyTool', payload: { repoRoot, tool: 'browse', hash } }), disabled: false }] : []),
    ];
    const [calendar, setCalendar] = useState(false);
    const launch = (tool: 'focus' | 'exitFocus' | 'bisect' | 'submodules' | 'ignore' | 'quickSwitch' | 'health' | 'checkpoint' | 'multiPick' | 'heatmap' | 'tags' | 'bookmarks' | 'settings') => vscode.postMessage({ type: 'workspaceTool', payload: { root: repoRoot, tool } });
    const shortcuts: [string, () => void][] = [
        ['Focus Mode', () => launch('focus')],
        ['Quick Switch', () => launch('quickSwitch')],
        ['Branch Health', () => launch('health')],
        ['Save Commit Checkpoint', () => launch('checkpoint')],
        ['Cherry-pick Multiple Commits', () => launch('multiPick')],
        ['Commit Activity', () => setCalendar(true)],
        ['Git Bisect', () => launch('bisect')],
        ['Submodule Manager', () => launch('submodules')],
        ['Git Ignore Manager', () => launch('ignore')],
        ['Tags', () => launch('tags')], ['Favorites and Recent', () => launch('bookmarks')], ['Extension Settings', () => launch('settings')],
        ['GitHub', onOpenGithub], ['Find in History', onSearch], ['New Pull Request', onOpenPR],
        ['Worktree Manager', onOpenWorktreeModal],
        ['Git Stash', onOpenStashModal], ['Compare Branches', onOpenBranchCompareModal],
        ['Undo Center', onOpenUndoModal], ['Interactive Rebase', onOpenRebasePlanner],
        ['Delete Local Branches', onOpenDeleteBranches], ['Repository Settings', onOpenSettings]
    ];
    const commands = [...tools, ...shortcuts.map(([name, run]) => ({ name, run, disabled: false, icon: 'chevron-right' }))]
        .filter(item => item.name.toLowerCase().includes(query.toLowerCase().trim()));
    const githubLabel = githubAccount ? `GitHub: connected as @${githubAccount} · ${reviewCount} awaiting your review · ${activityCount} PRs with new activity` : 'Connect to GitHub';
    const [moreActionsOpen, setMoreActionsOpen] = useState(false);
    const moreActionsRef = useRef<HTMLDivElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        const menu = menuRef.current;
        const toolbar = moreActionsRef.current;
        if (!moreActionsOpen || !menu || !toolbar) return;
        const position = () => {
            const rect = toolbar.getBoundingClientRect();
            menu.style.top = (rect.bottom + 4) + 'px';
            menu.style.right = Math.max(6, Math.min(window.innerWidth - rect.right, window.innerWidth - menu.offsetWidth - 6)) + 'px';
            menu.style.maxHeight = Math.max(48, window.innerHeight - rect.bottom - 14) + 'px';
        };
        menu.showPopover();
        position();
        const observer = new ResizeObserver(position);
        observer.observe(toolbar.closest('.graph') ?? toolbar);
        const escape = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                setMoreActionsOpen(false);
                toolbar.querySelector<HTMLButtonElement>('[aria-label="More Actions"]')?.focus();
            }
        };
        window.addEventListener('keydown', escape);
        window.addEventListener('resize', position);
        return () => {
            observer.disconnect();
            menu.hidePopover();
            window.removeEventListener('keydown', escape);
            window.removeEventListener('resize', position);
        };
    }, [moreActionsOpen]);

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
            {calendar && <ActivityCalendar root={repoRoot} close={() => setCalendar(false)} />}
            {syncing && <span role="status" aria-label="Syncing history" title="Syncing history" className="codicon codicon-sync codicon-modifier-spin" />}
            {palette && <RepoDialog showClose={false} title="Command Palette" context="History" onClose={() => setPalette(false)}>
                <section className="dialog-section rf-palette" onKeyDown={e => {
                    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
                    e.preventDefault();
                    const rows = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('input, button:enabled'));
                    const index = rows.indexOf(e.target as HTMLElement);
                    rows[(index + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length]?.focus();
                }}>
                    <input autoFocus aria-label="Search commands" placeholder="Search commands…" value={query} onChange={e => setQuery(e.target.value)}
                        onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.parentElement?.querySelector<HTMLButtonElement>('button:enabled')?.click(); }} />
                    {!commands.length && <p>No matching commands</p>}
                    {commands.map(item => <button key={item.name} disabled={item.disabled} onClick={() => { setPalette(false); item.run(); }}>
                        <i className={'codicon codicon-' + item.icon} /> {item.name}</button>)}
                </section>
            </RepoDialog>}
            <button id="github-history" type="button" className="panel__settings-btn" onClick={onOpenGithub} title={githubLabel} aria-label={githubLabel}>
                <i className="codicon codicon-github" data-connected={Boolean(githubAccount)} aria-hidden="true" />
                {githubAccount && activityCount > 0 && <span className="activity-dot" />}
                {githubAccount && reviewCount > 0 && <span className="review-count" aria-hidden="true">{reviewCount}</span>}
            </button>
            <button type="button" className="panel__settings-btn" onClick={onSearch} title="Find in history (Ctrl/Cmd+F)" aria-label="Find in history">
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
                title="More Actions · Command Palette (Alt+/)"
                aria-label="More Actions"
                aria-expanded={moreActionsOpen}
            >
                <i className="codicon codicon-ellipsis" aria-hidden="true" />
            </button>
            {moreActionsOpen ? (
                <div ref={menuRef} popover="manual" className="panel-actions-menu">
                    <button type="button" className="graph-toolbar__compact-action" onClick={() => runMenuAction(onOpenPR)}>
                        <i className="codicon codicon-git-pull-request-create" aria-hidden="true" /> New pull request
                    </button>
                    <button type="button" className="graph-toolbar__compact-action" onClick={() => runMenuAction(onOpenWorktreeModal)}>
                        <i className="codicon codicon-repo-clone" aria-hidden="true" /> Worktree Manager
                    </button>
                    <button type="button" className="graph-toolbar__compact-action" onClick={() => runMenuAction(onOpenStashModal)}>
                        <i className="codicon codicon-archive" aria-hidden="true" /> Git Stash
                    </button>
                    <div className="panel-actions-menu__group">Branches</div>
                    <button onClick={() => runMenuAction(() => launch('focus'))}><i className="codicon codicon-target" /> Focus Mode…</button>
                    <button onClick={() => runMenuAction(() => launch('quickSwitch'))}><i className="codicon codicon-arrow-swap" /> Quick Switch</button>
                    <button onClick={() => runMenuAction(() => launch('health'))}><i className="codicon codicon-pulse" /> Branch Health</button>
                    <button type="button" onClick={() => runMenuAction(onOpenBranchCompareModal)}>
                        <i className="codicon codicon-git-compare" aria-hidden="true" /> Compare Branches
                    </button>
                    <div className="panel-actions-menu__group">History</div>
                    <button onClick={() => runMenuAction(() => launch('multiPick'))}><i className="codicon codicon-git-pull-request" /> Cherry-pick Multiple…</button>
                    <button onClick={() => runMenuAction(() => launch('checkpoint'))}><i className="codicon codicon-save" /> Save Checkpoint</button>
                    <button onClick={() => runMenuAction(() => setCalendar(true))}><i className="codicon codicon-calendar" /> Commit Activity</button>
                    <button type="button" onClick={() => runMenuAction(onOpenUndoModal)}>
                        <i className="codicon codicon-history" aria-hidden="true" /> Undo Center
                    </button>
                    <button type="button" onClick={() => runMenuAction(onOpenRebasePlanner)}>
                        <i className="codicon codicon-git-merge" aria-hidden="true" /> Interactive Rebase
                    </button>
                    <button type="button" onClick={() => runMenuAction(onOpenDeleteBranches)}>
                        <i className="codicon codicon-trash" aria-hidden="true" /> Delete Local Branches
                    </button>
                    <button onClick={() => runMenuAction(() => launch('tags'))}><i className="codicon codicon-tag" /> Tags</button>
                    <button onClick={() => runMenuAction(() => launch('bookmarks'))}><i className="codicon codicon-star-empty" /> Favorites and Recent</button>
                    <div className="panel-actions-menu__group">Repository</div>
                    <button onClick={() => runMenuAction(() => launch('bisect'))}><i className="codicon codicon-debug-step-over" /> Git Bisect…</button>
                    <button onClick={() => runMenuAction(() => launch('submodules'))}><i className="codicon codicon-file-submodule" /> Submodule Manager…</button>
                    <button onClick={() => runMenuAction(() => launch('ignore'))}><i className="codicon codicon-exclude" /> Git Ignore Manager</button>
                    <button onClick={() => runMenuAction(() => launch('settings'))}><i className="codicon codicon-settings" /> Extension Settings</button>
                    <button type="button" onClick={() => runMenuAction(onOpenSettings)}>
                        <i className="codicon codicon-settings-gear" aria-hidden="true" /> Repository Settings
                    </button>
                </div>
            ) : null}
        </div>
    );
}
