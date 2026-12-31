import { ViewState } from './ViewState';
import { RepositoryListSkeleton } from './DialogSkeletons';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { GraphSnapshot, StashEntry, StashFile, WorkingTreeFile } from '../../../src/core/models';
import { vscode } from '../vscode';
import { Trash2 } from 'lucide-react';
import { RepoDialog } from './RepoDialog';

interface StashModalProps {
    snapshot: GraphSnapshot;
    stashes: StashEntry[] | undefined;
    listError?: string;
    onRetry: () => void;
    onClose: () => void;
}

type ActiveTab = 'list' | 'create';
type LocalFileBucket = 'conflict' | 'staged' | 'unstaged';

interface LocalSelectableFile extends WorkingTreeFile {
    buckets: LocalFileBucket[];
}

const shortDateFormatter = new Intl.DateTimeFormat('en-US', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
});

function formatDate(input: string): string {
    try {
        return shortDateFormatter.format(new Date(input));
    } catch {
        return input;
    }
}

function splitPath(filePath: string): { dir: string; name: string } {
    const index = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'));
    return index === -1
        ? { dir: '', name: filePath }
        : { dir: filePath.slice(0, index + 1), name: filePath.slice(index + 1) };
}

function fileStatus(status: string): string {
    return status.trim().toUpperCase()[0] ?? '?';
}

function isUntracked(file: WorkingTreeFile): boolean {
    return file.indexStatus === '?' || file.workTreeStatus === '?';
}

function addLocalFile(target: Map<string, LocalSelectableFile>, file: WorkingTreeFile, bucket: LocalFileBucket): void {
    const existing = target.get(file.path);
    if (!existing) {
        target.set(file.path, { ...file, buckets: [bucket] });
        return;
    }

    if (!existing.buckets.includes(bucket)) {
        existing.buckets.push(bucket);
    }
    if (existing.indexStatus === '.' && file.indexStatus !== '.') {
        existing.indexStatus = file.indexStatus;
    }
    if (existing.workTreeStatus === '.' && file.workTreeStatus !== '.') {
        existing.workTreeStatus = file.workTreeStatus;
    }
    existing.conflicted = existing.conflicted || file.conflicted;
}

function buildLocalFiles(snapshot: GraphSnapshot): LocalSelectableFile[] {
    const files = new Map<string, LocalSelectableFile>();
    snapshot.localChanges.conflicted.forEach((file) => addLocalFile(files, file, 'conflict'));
    snapshot.localChanges.staged.forEach((file) => addLocalFile(files, file, 'staged'));
    snapshot.localChanges.unstaged.forEach((file) => addLocalFile(files, file, 'unstaged'));
    return [...files.values()].sort((left, right) => left.path.localeCompare(right.path));
}

function unique(paths: string[]): string[] {
    return [...new Set(paths)];
}

function selectedOrAll(entry: StashEntry, selected: Record<string, string[]>): string[] {
    return selected[entry.ref] ?? entry.files.map((file) => file.path);
}

function payloadPathsForStashEntry(entry: StashEntry, selectedPaths: string[]): string[] | undefined {
    if (entry.files.length === 0 || selectedPaths.length === entry.files.length) {
        return undefined;
    }
    return selectedPaths;
}

function FilePathText({ path: filePath, originalPath }: { path: string; originalPath?: string }) {
    const { dir, name } = splitPath(filePath);
    return (
        <span className="stash-file__path" title={originalPath ? `${originalPath} → ${filePath}` : filePath}>
            <strong>{name}</strong>
            {dir ? <span>{dir}</span> : null}
            {originalPath ? <span className="stash-file__rename">from {originalPath}</span> : null}
        </span>
    );
}

export function StashModal({ snapshot, stashes: items, listError, onRetry, onClose }: StashModalProps) {
    const stashes = items ?? [];
    const [activeTab, setActiveTab] = useState<ActiveTab>('list');
    const [stashMessage, setStashMessage] = useState('');
    const [includeUntracked, setIncludeUntracked] = useState(false);
    const [selectedCreateFiles, setSelectedCreateFiles] = useState<string[]>([]);
    const [selectedStashFiles, setSelectedStashFiles] = useState<Record<string, string[]>>({});
    const tabsRef = useRef<HTMLDivElement>(null);

    const localFiles = useMemo(() => buildLocalFiles(snapshot), [snapshot]);
    const localFileKey = useMemo(() => localFiles.map((file) => `${file.path}:${file.indexStatus}${file.workTreeStatus}`).join('\n'), [localFiles]);
    const untrackedPaths = useMemo(() => localFiles.filter(isUntracked).map((file) => file.path), [localFiles]);
    const eligibleCreatePaths = useMemo(
        () => localFiles.filter((file) => includeUntracked || !isUntracked(file)).map((file) => file.path),
        [includeUntracked, localFiles]
    );
    const eligibleCreateSet = useMemo(() => new Set(eligibleCreatePaths), [eligibleCreatePaths]);
    const selectedCreateSet = useMemo(() => new Set(selectedCreateFiles), [selectedCreateFiles]);
    const selectedCreateCount = selectedCreateFiles.filter((filePath) => eligibleCreateSet.has(filePath)).length;
    const allCreateSelected = eligibleCreatePaths.length > 0 && selectedCreateCount === eligibleCreatePaths.length;
    const stagedCount = snapshot.localChanges.staged.length;
    const unstagedCount = snapshot.localChanges.unstaged.length;
    const conflictedCount = snapshot.localChanges.conflicted.length;
    const hasLocalChanges = localFiles.length > 0;
    const canStash = hasLocalChanges && selectedCreateCount > 0;

    useEffect(() => {
        setSelectedCreateFiles((previous) => {
            const next = previous.filter((filePath) => eligibleCreateSet.has(filePath));
            if (next.length > 0 || eligibleCreatePaths.length === 0) {
                return next;
            }
            return eligibleCreatePaths;
        });
    }, [eligibleCreatePaths, eligibleCreateSet, localFileKey]);

    useEffect(() => {
        if (!items) return;
        setSelectedStashFiles((previous) => {
            const next: Record<string, string[]> = {};
            stashes.forEach((entry) => {
                const available = new Set(entry.files.map((file) => file.path));
                const previousSelection = previous[entry.ref];
                next[entry.ref] = previousSelection
                    ? previousSelection.filter((filePath) => available.has(filePath))
                    : entry.files.map((file) => file.path);
            });
            return next;
        });
    }, [stashes]);

    const hasCustomStashSelection = stashes.some((entry) => selectedOrAll(entry, selectedStashFiles).length !== entry.files.length);
    const hasDraft = Boolean(stashMessage.trim()) || includeUntracked || selectedCreateCount !== eligibleCreatePaths.length || hasCustomStashSelection;

    const selectTab = (tab: ActiveTab) => {
        setActiveTab(tab);
        tabsRef.current?.querySelector<HTMLButtonElement>(`#stash-tab-${tab}`)?.focus();
    };

    const handleCreateFileToggle = (filePath: string, checked: boolean) => {
        setSelectedCreateFiles((previous) => checked
            ? unique([...previous, filePath])
            : previous.filter((path) => path !== filePath)
        );
    };

    const handleCreateSelectAll = () => {
        setSelectedCreateFiles(allCreateSelected ? [] : eligibleCreatePaths);
    };

    const handleIncludeUntracked = (checked: boolean) => {
        setIncludeUntracked(checked);
        setSelectedCreateFiles((previous) => checked
            ? unique([...previous, ...untrackedPaths])
            : previous.filter((filePath) => !untrackedPaths.includes(filePath))
        );
    };

    const handleStashFileToggle = (entry: StashEntry, filePath: string, checked: boolean) => {
        setSelectedStashFiles((previous) => {
            const current = selectedOrAll(entry, previous);
            return {
                ...previous,
                [entry.ref]: checked
                    ? unique([...current, filePath])
                    : current.filter((path) => path !== filePath)
            };
        });
    };

    const handleStashSelectAll = (entry: StashEntry) => {
        setSelectedStashFiles((previous) => {
            const current = selectedOrAll(entry, previous);
            const allSelected = entry.files.length > 0 && current.length === entry.files.length;
            return {
                ...previous,
                [entry.ref]: allSelected ? [] : entry.files.map((file) => file.path)
            };
        });
    };

    const handleStash = () => {
        vscode.postMessage({
            type: 'stashChanges',
            payload: {
                repoRoot: snapshot.repoRoot,
                message: stashMessage.trim() || undefined,
                includeUntracked,
                paths: selectedCreateFiles.filter((filePath) => eligibleCreateSet.has(filePath))
            }
        });
        setStashMessage('');
        setIncludeUntracked(false);
        selectTab('list');
    };

    const handleApply = (entry: StashEntry) => {
        const selectedPaths = selectedOrAll(entry, selectedStashFiles);
        vscode.postMessage({
            type: 'applyStash',
            payload: {
                repoRoot: snapshot.repoRoot,
                ref: entry.ref,
                paths: payloadPathsForStashEntry(entry, selectedPaths)
            }
        });
    };

    const handlePreview = (entry: StashEntry) => {
        vscode.postMessage({
            type: 'previewStash',
            payload: { repoRoot: snapshot.repoRoot, ref: entry.ref }
        });
    };

    const handlePop = (entry: StashEntry) => {
        const selectedPaths = selectedOrAll(entry, selectedStashFiles);
        vscode.postMessage({
            type: 'popStash',
            payload: {
                repoRoot: snapshot.repoRoot,
                ref: entry.ref,
                paths: payloadPathsForStashEntry(entry, selectedPaths)
            }
        });
    };

    const handleDrop = (entry: StashEntry) => {
        vscode.postMessage({
            type: 'dropStash',
            payload: { repoRoot: snapshot.repoRoot, ref: entry.ref }
        });
    };

    return (
        <RepoDialog
            title="Git stash" className="stash-manager"
            context="Repository tools"
            onClose={onClose}
            dismissOnBackdrop={!hasDraft}
            action={activeTab === 'create' && hasLocalChanges && (
                <button type="submit" form="stash-form" className="dialog-primary" disabled={!canStash}>
                    Stash {selectedCreateCount > 0 ? `${selectedCreateCount} file${selectedCreateCount === 1 ? '' : 's'}` : 'files'}
                </button>
            )}
        >
            <div
                className="stash-tabs" role="tablist" aria-label="Git stash" ref={tabsRef}
                onKeyDown={(event) => {
                    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
                    event.preventDefault();
                    if (event.key === 'Home') selectTab('list');
                    else if (event.key === 'End') selectTab('create');
                    else selectTab(activeTab === 'list' ? 'create' : 'list');
                }}
            >
                {(['list', 'create'] as const).map((tab) => (
                    <button
                        type="button" key={tab} role="tab" id={`stash-tab-${tab}`}
                        aria-selected={tab === activeTab} aria-controls="stash-panel"
                        tabIndex={tab === activeTab ? 0 : -1}
                        onClick={() => selectTab(tab)}
                    >
                        <i className={'codicon codicon-' + (tab === 'list' ? 'archive' : 'add')} />
                        {tab === 'list' ? 'Saved' : 'New stash'}
                        {(tab === 'list' ? stashes.length : localFiles.length) > 0 && (
                            <span>· {tab === 'list' ? stashes.length : localFiles.length}</span>
                        )}
                    </button>
                ))}
            </div>
            <div id="stash-panel" role="tabpanel" aria-labelledby={`stash-tab-${activeTab}`}>
                {activeTab === 'list' ? (
                    <>
                        {!items ? (listError ? <ViewState error message={listError} action={onRetry} /> : <RepositoryListSkeleton list="stashes" />) : !stashes.length && <div className="stash-empty">
                            <i className="codicon codicon-archive" /><strong>No saved stashes</strong>
                            <small>Save unfinished changes here and restore them later.</small>
                            {hasLocalChanges && <button type="button" onClick={() => selectTab('create')}>New stash</button>}
                        </div>}
                        <ul>
                            {stashes.map((entry) => {
                                const selected = selectedOrAll(entry, selectedStashFiles);
                                const hasFiles = entry.files.length > 0;
                                const canApply = !hasFiles || selected.length > 0;
                                return (
                                    <li key={entry.ref} className="stash-entry">
                                        <div className="stash-entry__info">
                                            <code>{entry.ref}</code>
                                            {entry.branch && <span className="dialog-tag" title={entry.branch}>{entry.branch}</span>}
                                            <small>{formatDate(entry.date)}</small>
                                        </div>
                                        <strong>{entry.message}</strong>
                                        <div className="dialog-actions">
                                            <button type="button" onClick={() => handlePreview(entry)} title="Preview the stash patch">Preview</button>
                                            <button type="button" onClick={() => handleApply(entry)} disabled={!canApply} title="Apply selected files and keep the stash">Apply</button>
                                            <button type="button" onClick={() => handlePop(entry)} disabled={!canApply} title="Pop selected files. Partial selections keep the stash.">Pop</button>
                                            <button
                                                type="button" className="icon-action" onClick={() => handleDrop(entry)}
                                                title="Drop this stash" aria-label={`Drop ${entry.ref}`}
                                            >
                                                <Trash2 aria-hidden="true" />
                                            </button>
                                        </div>
                                        {hasFiles ? (
                                            <details open={entry.files.length <= 8}>
                                                <summary>{selected.length} of {entry.files.length} files selected</summary>
                                                <label className="dialog-choice">
                                                    <input
                                                        type="checkbox"
                                                        checked={selected.length === entry.files.length}
                                                        onChange={() => handleStashSelectAll(entry)}
                                                    />
                                                    Select all
                                                </label>
                                                {entry.files.map((file: StashFile) => (
                                                    <label key={file.path} className="stash-file">
                                                        <input
                                                            type="checkbox" checked={selected.includes(file.path)}
                                                            onChange={(e) => handleStashFileToggle(entry, file.path, e.target.checked)}
                                                        />
                                                        <span className="dialog-tag">{fileStatus(file.status)}</span>
                                                        <FilePathText path={file.path} originalPath={file.originalPath} />
                                                    </label>
                                                ))}
                                            </details>
                                        ) : (
                                            <small>File list unavailable. Apply and pop will use the whole stash.</small>
                                        )}
                                    </li>
                                );
                            })}
                        </ul>
                    </>
                ) : (
                    <form id="stash-form" onSubmit={(e) => { e.preventDefault(); if (canStash) handleStash(); }}>
                        <section className="dialog-section">
                            {!hasLocalChanges ? <div className="stash-empty">
                                <i className="codicon codicon-check-all" /><strong>Working tree is clean</strong>
                                <small>Make changes to your files to create a stash.</small>
                            </div> : <>
                                <div className="stash-changes">
                                    <strong>{localFiles.length} uncommitted change{localFiles.length === 1 ? '' : 's'}</strong>
                                    {stagedCount > 0 && <small>{stagedCount} staged</small>}
                                    {unstagedCount > 0 && <small>{unstagedCount} unstaged</small>}
                                    {conflictedCount > 0 && <small className="dialog-warning">{conflictedCount} conflicted</small>}
                                </div>
                            <div className="stash-message">
                                <label className="dialog-field">
                                    Message · optional
                                    <input
                                        type="text" placeholder="Describe what you are stashing"
                                        value={stashMessage} onChange={(e) => setStashMessage(e.target.value)} disabled={!hasLocalChanges}
                                    />
                                </label>
                                <label className="dialog-choice">
                                    <input
                                        type="checkbox" checked={includeUntracked} disabled={!untrackedPaths.length}
                                        onChange={(e) => handleIncludeUntracked(e.target.checked)}
                                    />
                                    Include untracked
                                </label>
                            </div>
                            </>}
                        </section>
                        {hasLocalChanges && (
                            <section className="dialog-section">
                                <div className="dialog-toolbar">
                                    <h3 className="dialog-caption">Files</h3>
                                    <small>{selectedCreateCount} of {eligibleCreatePaths.length} selected</small>
                                    <button className="text-action" type="button" onClick={handleCreateSelectAll} disabled={!eligibleCreatePaths.length}>
                                        {allCreateSelected ? 'Clear' : 'Select all'}
                                    </button>
                                </div>
                                <div>
                                    {localFiles.map((file) => {
                                        const untracked = isUntracked(file);
                                        const disabled = untracked && !includeUntracked;
                                        const status = file.conflicted ? 'U' : untracked ? '?' : file.indexStatus !== '.' ? file.indexStatus : file.workTreeStatus;
                                        return (
                                            <label key={file.path} className="stash-file">
                                                <input
                                                    type="checkbox" checked={selectedCreateSet.has(file.path) && !disabled} disabled={disabled}
                                                    onChange={(e) => handleCreateFileToggle(file.path, e.target.checked)}
                                                />
                                                <FilePathText path={file.path} originalPath={file.originalPath} />
                                                <span className="dialog-tag">{fileStatus(status)}</span>
                                                <span className="stash-file__tags">
                                                    {(untracked ? ['untracked'] : file.buckets).map((bucket) => (
                                                        <small key={bucket}>{bucket}</small>
                                                    ))}
                                                </span>
                                            </label>
                                        );
                                    })}
                                </div>
                            </section>
                        )}
                    </form>
                )}
            </div>
        </RepoDialog>
    );
}
