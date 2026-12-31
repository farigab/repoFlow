import { ViewState } from './ViewState';
import { RepositoryListSkeleton } from './DialogSkeletons';
import { useEffect, useRef, useState } from 'react';
import type { BranchSummary, WorktreeEntry } from '../../../src/core/models';
import { vscode } from '../vscode';
import { Check, Copy, ExternalLink, FolderOpen, Lock, LockOpen, Pencil, Trash2, TriangleAlert, X, type LucideIcon } from 'lucide-react';
import { RepoDialog } from './RepoDialog';

interface WorktreeModalProps {
    repoRoot: string;
    entries: WorktreeEntry[] | undefined;
    listError?: string;
    onRetry: () => void;
    branches: BranchSummary[];
    busy: boolean;
    worktreeError: { message: string; path?: string; canForce?: boolean } | null;
    onClose: () => void;
}

type AddMode = 'existing' | 'new' | 'detached';

/** Shortens an absolute path for display — shows last 3 segments. */
function shortenPath(p: string): string {
    const sep = p.includes('\\') ? '\\' : '/';
    const parts = p.split(sep).filter(Boolean);
    if (parts.length <= 3) return p;
    return `\u2026${sep}${parts.slice(-3).join(sep)}`;
}

/** Computes a default sibling path: /parent/repoName-branchName */
function buildDefaultPath(repoRoot: string, branch: string): string {
    const sep = repoRoot.includes('\\') ? '\\' : '/';
    const safeBranch = branch.replace(/[/\\:*?"<>|]/g, '-');
    const lastSep = Math.max(repoRoot.lastIndexOf('/'), repoRoot.lastIndexOf('\\'));
    if (lastSep <= 0) return repoRoot + sep + safeBranch;
    const parent = repoRoot.slice(0, lastSep);
    const repoName = repoRoot.slice(lastSep + 1);
    return `${parent}${sep}${repoName}-${safeBranch}`;
}

interface WorktreeActionProps {
    icon: LucideIcon;
    label: string;
    disabled: boolean;
    onClick: () => void;
}

function WorktreeAction({ icon: Icon, label, disabled, onClick }: WorktreeActionProps) {
    return (
        <button className="icon-action" type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick}>
            <Icon aria-hidden="true" />
        </button>
    );
}

export function WorktreeModal({ repoRoot, entries: items, listError, onRetry, branches, busy, worktreeError, onClose }: WorktreeModalProps) {
    const entries = items ?? [];
    const [addMode, setAddMode] = useState<AddMode>('existing');
    const [selectedBranch, setSelectedBranch] = useState('');
    const [newBranchName, setNewBranchName] = useState('');
    const [commitHash, setCommitHash] = useState('');
    const [worktreePath, setWorktreePath] = useState('');
    const [isPathManuallyEdited, setIsPathManuallyEdited] = useState(false);
    const [pendingRemovePath, setPendingRemovePath] = useState<string | null>(null);
    const [renamingPath, setRenamingPath] = useState<string | null>(null);
    const [renameValue, setRenameValue] = useState('');
    const renameInputRef = useRef<HTMLInputElement>(null);
    const [dismissedError, setDismissedError] = useState<WorktreeModalProps['worktreeError']>(null);

    const localBranches = branches.filter((b) => !b.remote);

    // Set initial branch selection
    useEffect(() => {
        const local = branches.filter((b) => !b.remote);
        if (local.length > 0 && !selectedBranch) {
            const first = local[0].shortName;
            setSelectedBranch(first);
            if (!worktreePath) {
                setWorktreePath(buildDefaultPath(repoRoot, first));
                setIsPathManuallyEdited(false);
            }
        }
    }, [branches, selectedBranch, worktreePath, repoRoot]);

    // Update path suggestion when the effective branch changes (not for detached mode)
    const effectiveBranch = addMode === 'existing' ? selectedBranch : addMode === 'new' ? newBranchName.trim() : '';
    useEffect(() => {
        if (effectiveBranch && !isPathManuallyEdited) {
            setWorktreePath(buildDefaultPath(repoRoot, effectiveBranch));
        }
    }, [effectiveBranch, repoRoot, isPathManuallyEdited]);

    // Focus rename input when it appears
    useEffect(() => {
        if (renamingPath) {
            setTimeout(() => renameInputRef.current?.focus(), 0);
        }
    }, [renamingPath]);

    const forceConfirmPath = worktreeError?.canForce && worktreeError !== dismissedError ? worktreeError.path : null;
    const hasDraft = Boolean(newBranchName.trim() || commitHash.trim() || (isPathManuallyEdited && worktreePath.trim()) || pendingRemovePath || renamingPath);

    const handleAdd = () => {
        const destPath = worktreePath.trim();
        if (!destPath) return;

        if (addMode === 'detached') {
            const hash = commitHash.trim();
            if (!hash) return;
            vscode.postMessage({ type: 'addWorktreeAtCommit', payload: { repoRoot, worktreePath: destPath, commitHash: hash } });
            setCommitHash('');
        } else {
            const branch = addMode === 'existing' ? selectedBranch : newBranchName.trim();
            if (!branch) return;
            vscode.postMessage({ type: 'addWorktree', payload: { repoRoot, branch, createNew: addMode === 'new', worktreePath: destPath } });
            setNewBranchName('');
        }
    };

    const handleRemoveRequest = (path: string) => setPendingRemovePath(path);

    const handleRemoveConfirm = (path: string, force: boolean) => {
        setPendingRemovePath(null);
        vscode.postMessage({ type: 'removeWorktree', payload: { repoRoot, path, force } });
    };

    const handleOpenInWindow = (path: string) => {
        vscode.postMessage({ type: 'openWorktreeInWindow', payload: { repoRoot, path } });
    };

    const handleRevealInOs = (path: string) => {
        vscode.postMessage({ type: 'revealWorktreeInOs', payload: { repoRoot, path } });
    };

    const handleCopyPath = (path: string) => {
        vscode.postMessage({ type: 'copyWorktreePath', payload: { repoRoot, path } });
    };

    const handleModeChange = (mode: AddMode) => {
        setAddMode(mode);
        setIsPathManuallyEdited(false);
    };

    const handleToggleLock = (path: string, locked: boolean) => {
        vscode.postMessage({ type: locked ? 'unlockWorktree' : 'lockWorktree', payload: { repoRoot, path } });
    };

    const handleStartRename = (entry: WorktreeEntry) => {
        setRenamingPath(entry.path);
        setRenameValue(entry.path);
    };

    const handleRenameConfirm = (oldPath: string) => {
        const newPath = renameValue.trim();
        if (!newPath || newPath === oldPath) { setRenamingPath(null); return; }
        setRenamingPath(null);
        vscode.postMessage({ type: 'moveWorktree', payload: { repoRoot, path: oldPath, newPath } });
    };

    const addBranchValid = addMode === 'detached'
        ? commitHash.trim().length > 0 && worktreePath.trim().length > 0
        : (addMode === 'existing' ? !!selectedBranch : newBranchName.trim().length > 0) && worktreePath.trim().length > 0;

    return (
        <RepoDialog
            title="Worktree manager"
            context={!items ? 'Worktrees' : `${entries.length} worktree${entries.length === 1 ? '' : 's'}`}
            onClose={onClose}
            onCancel={null}
            dismissOnBackdrop={!hasDraft}
            action={
                <button type="button" className="dialog-primary" onClick={handleAdd} disabled={busy || !addBranchValid}>
                    {busy ? 'Working…' : 'Add worktree'}
                </button>
            }
        >
            <section className="dialog-section">
                <h3 className="dialog-caption">{entries.length === 1 ? 'Current' : 'Worktrees'}</h3>
                {!items ? (listError ? <ViewState error message={listError} action={onRetry} /> : <RepositoryListSkeleton list="worktrees" />) : !entries.length && <ViewState message="No linked worktrees. Add one below to create a new checkout." />}
                <ul>
                    {entries.map((entry) => {
                        const branch = entry.branch?.replace('refs/heads/', '');
                        const force = forceConfirmPath === entry.path;
                        const renaming = renamingPath === entry.path;
                        return (
                            <li key={entry.path} className="worktree-entry">
                                <div className="worktree-entry__top">
                                    {branch && <code title={branch}>{branch}</code>}
                                    {entry.isMain && <span className="dialog-tag">MAIN</span>}
                                    {!branch && <span className="dialog-tag">detached</span>}
                                    {entry.locked && <span className="dialog-tag">locked</span>}
                                    <code className="worktree-entry__hash">{entry.head.slice(0, 8)}</code>
                                </div>
                                <code className="worktree-entry__path" title={entry.path}>{shortenPath(entry.path)}</code>
                                <small className="worktree-entry__status">
                                    {!entry.dirty && 'Clean'}
                                    {entry.dirty && !entry.staged && !entry.unstaged && 'Uncommitted changes'}
                                    {entry.staged > 0 && <span>{entry.staged} staged</span>}
                                    {entry.unstaged > 0 && <span>{entry.unstaged} unstaged</span>}
                                    {entry.ahead > 0 && <span>{entry.ahead} ahead</span>}
                                    {entry.behind > 0 && <span>{entry.behind} behind</span>}
                                </small>
                                {renaming ? (
                                    <div className="worktree-rename">
                                        <input
                                            ref={renameInputRef} type="text" className="technical" aria-label="New worktree path"
                                            value={renameValue} onChange={(e) => setRenameValue(e.target.value)}
                                            onKeyDown={(e) => {
                                                if (e.key === 'Enter') handleRenameConfirm(entry.path);
                                                if (e.key === 'Escape') {
                                                    e.preventDefault();
                                                    setRenamingPath(null);
                                                }
                                            }}
                                            disabled={busy} spellCheck={false}
                                        />
                                        <WorktreeAction icon={Check} label="Confirm move" disabled={busy} onClick={() => handleRenameConfirm(entry.path)} />
                                        <WorktreeAction icon={X} label="Cancel move" disabled={busy} onClick={() => setRenamingPath(null)} />
                                    </div>
                                ) : pendingRemovePath === entry.path || force ? (
                                    <div className="dialog-actions">
                                        <span className="dialog-warning" role="alert">{force ? 'Uncommitted changes will be lost. Force remove?' : 'Remove this worktree?'}</span>
                                        <button type="button" disabled={busy} onClick={() => {
                                            setPendingRemovePath(null);
                                            if (force) setDismissedError(worktreeError);
                                        }}>Cancel</button>
                                        <button type="button" className="dialog-danger" disabled={busy} onClick={() => handleRemoveConfirm(entry.path, force)}>
                                            {force ? 'Force remove' : 'Remove'}
                                        </button>
                                    </div>
                                ) : (
                                    <div className="worktree-actions">
                                        <WorktreeAction icon={ExternalLink} label="Open in new window" disabled={busy || entry.isMain} onClick={() => handleOpenInWindow(entry.path)} />
                                        <WorktreeAction icon={FolderOpen} label="Reveal in file manager" disabled={busy} onClick={() => handleRevealInOs(entry.path)} />
                                        <WorktreeAction icon={Copy} label="Copy path" disabled={busy} onClick={() => handleCopyPath(entry.path)} />
                                        <WorktreeAction
                                            icon={entry.locked ? LockOpen : Lock}
                                            label={entry.locked ? 'Unlock worktree' : 'Lock worktree'}
                                            disabled={busy || entry.isMain}
                                            onClick={() => handleToggleLock(entry.path, entry.locked)}
                                        />
                                        <WorktreeAction icon={Pencil} label="Move or rename worktree" disabled={busy || entry.isMain} onClick={() => handleStartRename(entry)} />
                                        <WorktreeAction icon={Trash2} label="Remove worktree" disabled={busy || entry.isMain || entry.locked} onClick={() => handleRemoveRequest(entry.path)} />
                                    </div>
                                )}
                            </li>
                        );
                    })}
                </ul>
            </section>

            <section className="dialog-section">
                <h3 className="dialog-caption">Add worktree</h3>
                <div className="worktree-modes" role="group" aria-label="Branch mode">
                    {(['existing', 'new', 'detached'] as const).map((mode) => (
                        <label className="dialog-choice" key={mode}>
                            <input type="radio" name="addMode" value={mode} checked={addMode === mode} onChange={() => handleModeChange(mode)} />
                            {{ existing: 'Existing branch', new: 'New branch', detached: 'Commit hash' }[mode]}
                        </label>
                    ))}
                </div>
                <label className="dialog-field">
                    {addMode === 'detached' ? 'Commit hash or tag' : 'Branch'}
                    {addMode === 'existing' ? (
                        <select value={selectedBranch} onChange={(e) => setSelectedBranch(e.target.value)} disabled={busy}>
                            {!localBranches.length && <option value="">No local branches</option>}
                            {localBranches.map((b) => <option key={b.name} value={b.shortName}>{b.shortName}</option>)}
                        </select>
                    ) : (
                        <input
                            type="text" className="technical" spellCheck={false} disabled={busy}
                            placeholder={addMode === 'new' ? 'New branch name' : 'Commit hash or tag'}
                            value={addMode === 'new' ? newBranchName : commitHash}
                            onChange={(e) => addMode === 'new' ? setNewBranchName(e.target.value) : setCommitHash(e.target.value)}
                        />
                    )}
                </label>
                <label className="dialog-field">
                    Path (new directory)
                    <input
                        type="text" className="technical" placeholder="Absolute path for the new worktree"
                        value={worktreePath} title={worktreePath} disabled={busy} spellCheck={false}
                        onChange={(e) => {
                            setWorktreePath(e.target.value);
                            setIsPathManuallyEdited(true);
                        }}
                        onKeyDown={(e) => { if (e.key === 'Enter' && addBranchValid) handleAdd(); }}
                    />
                </label>
                {worktreeError && !worktreeError.canForce && (
                    <p className="dialog-warning" role="alert"><TriangleAlert aria-hidden="true" />{worktreeError.message}</p>
                )}
                <small>Git will create this directory.{addMode === 'detached' && ' HEAD will be detached.'}</small>
            </section>
        </RepoDialog>
    );
}
