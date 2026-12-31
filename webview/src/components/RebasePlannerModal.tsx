import { useReadError, ViewState } from './ViewState';
import { PlanSkeleton, PreviewSkeleton } from './DialogSkeletons';
import { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, TriangleAlert } from 'lucide-react';
import type { BranchCompareResult, BranchSummary, CommitSummary, DiffRequest } from '../../../src/core/models';
import { validateRebasePlan } from '../../../src/core/RebasePlanValidation';
import { RepoDialog } from './RepoDialog';

export type RebaseAction = 'pick' | 'squash' | 'fixup' | 'reword' | 'edit' | 'drop' | 'merge';
export interface RebasePlanItem { hash: string; action: RebaseAction; message?: string; }

interface RebasePlannerModalProps {
    repoRoot: string;
    branches: BranchSummary[];
    currentBranch?: string;
    upstream?: string;
    initialBaseRef?: string;
    commits: CommitSummary[];
    mergeCommitCount: number;
    previewFiles: BranchCompareResult['files'];
    loadedBaseRef?: string;
    busy: boolean;
    hasLocalChanges: boolean;
    onLoad: (baseRef: string) => void;
    onStart: (baseRef: string, plan: RebasePlanItem[]) => void;
    onOpenFile: (filePath: string) => void;
    onOpenDiff: (request: Omit<DiffRequest, 'repoRoot'>) => void;
    preflightResult: { baseRef: string; planKey: string; conflicts: string[]; conflictCommit?: { hash: string; subject: string }; error?: string } | null;
    onCheckConflicts: (baseRef: string, plan: RebasePlanItem[]) => void;
    onClose: () => void;
}

export function RebasePlannerModal({ repoRoot, branches, currentBranch, upstream, initialBaseRef, commits, mergeCommitCount, previewFiles, loadedBaseRef, busy, hasLocalChanges, onLoad, onStart, onOpenFile, onOpenDiff, preflightResult, onCheckConflicts, onClose }: RebasePlannerModalProps) {
    const options = useMemo(() => {
        const available = branches.filter((branch) => branch.name.startsWith('refs/remotes/') || !branch.remote);
        if (initialBaseRef && !available.some((branch) => branch.shortName === initialBaseRef || branch.name === initialBaseRef)) {
            available.push({ name: initialBaseRef, shortName: initialBaseRef, remote: false, current: false, targetHash: initialBaseRef });
        }
        return available;
    }, [branches, initialBaseRef]);
    const defaultBase = options.find((branch) => branch.shortName === upstream || branch.name === upstream)?.shortName
        ?? options.find((branch) => branch.shortName === 'main' || branch.shortName === 'master')?.shortName
        ?? '';
    const [baseRef, setBaseRef] = useState(initialBaseRef ?? defaultBase);
    const [plan, setPlan] = useState<RebasePlanItem[]>([]);
    const [dragHash, setDragHash] = useState<string>();
    const [searchQuery, setSearchQuery] = useState('');
    const [revealHash, setRevealHash] = useState<string>();
    const [revealedCommitHash, setRevealedCommitHash] = useState<string>();
    const [displayOrder, setDisplayOrder] = useState<'oldest' | 'newest'>('oldest');

    useEffect(() => {
        if (baseRef) onLoad(baseRef);
    }, [baseRef, onLoad]);

    useEffect(() => {
        if (loadedBaseRef === baseRef) {
            setPlan(commits.map((commit) => ({ hash: commit.hash, action: commit.parentHashes.length > 1 ? 'merge' : 'pick' })));
        }
    }, [baseRef, commits, loadedBaseRef]);

    useEffect(() => {
        if (!revealHash || searchQuery) return;
        const target = document.querySelector<HTMLElement>(`[data-rebase-commit="${revealHash}"]`);
        target?.focus({ preventScroll: true });
        target?.scrollIntoView({ block: 'center' });
        setRevealHash(undefined);
    }, [revealHash, searchQuery, plan]);

    const commitByHash = useMemo(() => new Map(commits.map((commit) => [commit.hash, commit])), [commits]);
    const read = useReadError('loadRebasePlan', repoRoot, baseRef);
    const planReady = loadedBaseRef === baseRef;
    const planIssue = planReady ? validateRebasePlan(plan, commits) : undefined;
    const hasPlanEdits = planReady && (baseRef !== (initialBaseRef ?? defaultBase) || JSON.stringify(plan) !== JSON.stringify(commits.map((commit) => ({ hash: commit.hash, action: commit.parentHashes.length > 1 ? 'merge' : 'pick' }))));
    const preservesMerges = plan.some((item) => item.action === 'merge');
    const planKey = JSON.stringify(plan);
    const currentPreflight = preflightResult?.baseRef === baseRef && preflightResult.planKey === planKey ? preflightResult : null;
    const keptCount = plan.filter((item) => ['pick', 'reword', 'edit', 'merge'].includes(item.action)).length;
    const previewItems = useMemo(() => {
        const rows: Array<{ key: string; label: string; combined: boolean; sourceCommits: Array<{ hash: string; shortHash: string; subject: string }> }> = [];
        for (const item of plan) {
            if (item.action === 'drop') continue;
            const commit = commitByHash.get(item.hash);
            if (!commit) continue;
            const source = { hash: commit.hash, shortHash: commit.shortHash, subject: commit.subject };
            if (item.action === 'squash' || item.action === 'fixup') {
                const previous = rows[rows.length - 1];
                if (previous) { previous.combined = true; previous.sourceCommits.push(source); }
                continue;
            }
            rows.push({ key: item.hash, label: item.action === 'merge' ? `Merge: ${commit.subject}` : commit.subject, combined: false, sourceCommits: [source] });
        }
        return rows;
    }, [commitByHash, plan]);
    const normalizedQuery = searchQuery.trim().toLowerCase();
    const displayedPlan = displayOrder === 'oldest' ? plan : [...plan].reverse();
    const visiblePlan = displayedPlan
        .map((item, displayIndex) => ({ item, displayIndex, planIndex: plan.findIndex((candidate) => candidate.hash === item.hash), commit: commitByHash.get(item.hash) }))
        .filter(({ item, commit }) => {
            if (!normalizedQuery) return true;
            return `${commit?.subject ?? ''} ${commit?.authorName ?? ''} ${commit?.shortHash ?? item.hash}`.toLowerCase().includes(normalizedQuery);
        });

    const updateAction = (hash: string, action: RebaseAction) => {
        setPlan((current) => {
            const next = current.map((item) => item.hash === hash ? {
                ...item,
                action,
                message: action === 'reword' ? (item.message?.trim() || commitByHash.get(hash)?.subject || '') : item.message
            } : item);
            let hasKeptPrevious = false;
            return next.map((item) => {
                if (item.action === 'drop') return item;
                if (item.action === 'squash' || item.action === 'fixup') {
                    if (!hasKeptPrevious) return { ...item, action: 'pick' };
                    return item;
                }
                hasKeptPrevious = true;
                return item;
            });
        });
    };

    const updateMessage = (hash: string, message: string) => {
        setPlan((current) => current.map((item) => item.hash === hash ? { ...item, message } : item));
    };

    const moveItem = (hash: string, targetHash: string) => {
        setPlan((current) => {
            const sourceIndex = current.findIndex((item) => item.hash === hash);
            const targetIndex = current.findIndex((item) => item.hash === targetHash);
            if (sourceIndex < 0 || targetIndex < 0 || current[sourceIndex].action === 'merge' || current[targetIndex].action === 'merge') return current;
            const start = Math.min(sourceIndex, targetIndex);
            const end = Math.max(sourceIndex, targetIndex);
            if (current.slice(start, end + 1).some((item) => item.action === 'merge')) return current;
            const display = displayOrder === 'oldest' ? [...current] : [...current].reverse();
            const from = display.findIndex((item) => item.hash === hash);
            const to = display.findIndex((item) => item.hash === targetHash);
            if (from < 0 || to < 0 || from === to) return current;
            const next = [...display];
            const [item] = next.splice(from, 1);
            next.splice(to, 0, item);
            if (displayOrder === 'newest') next.reverse();
            if (next[0]?.action === 'squash' || next[0]?.action === 'fixup') next[0] = { ...next[0], action: 'pick' };
            return next;
        });
    };

    const moveBy = (displayIndex: number, offset: number) => {
        const nextIndex = displayIndex + offset;
        if (nextIndex < 0 || nextIndex >= displayedPlan.length) return;
        moveItem(displayedPlan[displayIndex].hash, displayedPlan[nextIndex].hash);
    };

    const handleRevealCommit = (hash: string) => {
        setSearchQuery('');
        setRevealedCommitHash(hash);
        setRevealHash(hash);
    };

    return (
        <RepoDialog
            className="rebase-planner"
            title="Plan your rebase"
            context={<>History editor · <code>{currentBranch ?? 'current branch'}</code></>}
            description="Choose a base and shape the commit stack, then review each applied commit as the rebase runs."
            onClose={onClose}
            dismissOnBackdrop={!hasPlanEdits}
            busy={busy}
            hint={
                <small role={planIssue ? 'alert' : undefined}>
                    {planIssue ?? 'After starting, the rebase pauses after each commit so you can review and continue. Merge commits keep their topology.'}
                </small>
            }
            action={
                <button
                    type="button" className="dialog-primary"
                    disabled={busy || hasLocalChanges || !planReady || Boolean(planIssue) || !baseRef}
                    onClick={() => onStart(baseRef, plan)}
                >
                    Start rebase
                </button>
            }
        >
            <div className="rebase-planner__base">
                <label htmlFor="rebase-base">Rebase onto</label>
                <select id="rebase-base" className="technical" value={baseRef} onChange={(e) => { setPlan([]); setBaseRef(e.target.value); }} disabled={busy}>
                    {options.map((branch) => (
                        <option key={branch.name} value={branch.shortName}>{branch.shortName}{branch.current ? ' · current' : ''}</option>
                    ))}
                </select>
                {upstream && <span className="dialog-tag" title={upstream}>Tracking {upstream}</span>}
            </div>
            <div className="rebase-planner__workspace">
                <section className="rebase-planner__stack">
                    <div className="rebase-planner__heading">
                        <div>
                            <h3 className="dialog-caption">Commit sequence</h3>
                            <strong>{planReady ? `${plan.length} commits to replay` : read.error ? 'Commits unavailable' : 'Loading commits…'}</strong>
                        </div>
                        <select aria-label="Commit display order" value={displayOrder} onChange={(e) => setDisplayOrder(e.target.value as 'oldest' | 'newest')}>
                            <option value="oldest">Oldest → newest</option>
                            <option value="newest">Newest → oldest</option>
                        </select>
                    </div>
                    <input
                        type="search" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Filter by message, author or hash" aria-label="Filter commits"
                    />
                    <div className="rebase-planner__list">
                        {!planReady && baseRef && (read.error ? <ViewState error message={read.error} action={() => { read.reset(); onLoad(baseRef); }} /> : <PlanSkeleton />)}
                        {planReady && !plan.length && <ViewState message="No commits found between this base and the current branch." />}
                        {planReady && plan.length > 0 && !visiblePlan.length && <ViewState message="No commits match this filter." action={() => setSearchQuery('')} label="Clear filter" />}
                        {planReady && visiblePlan.map(({ item, displayIndex, planIndex, commit }) => {
                            if (!commit) return null;
                            const grouped = item.action === 'squash' || item.action === 'fixup';
                            const locked = busy || item.action === 'merge';
                            const invalidGroup = grouped && !plan.slice(0, planIndex).some((previous) => previous.action !== 'drop');
                            return (
                                <article
                                    key={item.hash}
                                    data-rebase-commit={item.hash}
                                    tabIndex={-1}
                                    className={`rebase-commit${grouped ? ' rebase-commit--grouped' : ''}${item.action === 'drop' ? ' rebase-commit--dropped' : ''}${dragHash === item.hash ? ' rebase-commit--dragging' : ''}${revealedCommitHash === item.hash ? ' rebase-commit--revealed' : ''}`}
                                    aria-current={revealedCommitHash === item.hash ? 'location' : undefined}
                                    draggable={!busy && item.action !== 'merge'}
                                    onDragStart={() => setDragHash(item.hash)}
                                    onDragEnd={() => setDragHash(undefined)}
                                    onDragOver={(event) => event.preventDefault()}
                                    onDrop={(event) => { event.preventDefault(); if (dragHash) moveItem(dragHash, item.hash); setDragHash(undefined); }}
                                >
                                    <div className="rebase-commit__content">
                                        <strong title={commit.subject}>{commit.subject}</strong>
                                        <small>{commit.authorName}{commit.parentHashes.length > 1 ? ' · merge commit' : ''}</small>
                                    </div>
                                    <code>{commit.shortHash}</code>
                                    <div className="rebase-commit__controls">
                                        <select
                                            aria-label={`Action for ${commit.subject}`}
                                            value={item.action}
                                            onChange={(event) => updateAction(item.hash, event.target.value as RebaseAction)}
                                            disabled={locked || invalidGroup}
                                        >
                                            {item.action === 'merge' ? <option value="merge">Merge preserved</option> : null}
                                            <option value="pick">Keep commit</option>
                                            {!preservesMerges ? <option value="squash">Squash into earlier</option> : null}
                                            {!preservesMerges ? <option value="fixup">Fixup into earlier</option> : null}
                                            <option value="reword">Reword commit</option>
                                            <option value="edit">Edit commit</option>
                                            <option value="drop">Drop commit</option>
                                        </select>
                                        <div className="rebase-commit__move">
                                            <button
                                                type="button" className="icon-action" title="Move up" aria-label="Move up"
                                                disabled={locked || displayIndex === 0 || displayedPlan[displayIndex - 1]?.action === 'merge'}
                                                onClick={() => moveBy(displayIndex, -1)}
                                            >
                                                <ArrowUp aria-hidden="true" />
                                            </button>
                                            <button
                                                type="button" className="icon-action" title="Move down" aria-label="Move down"
                                                disabled={locked || displayIndex === displayedPlan.length - 1 || displayedPlan[displayIndex + 1]?.action === 'merge'}
                                                onClick={() => moveBy(displayIndex, 1)}
                                            >
                                                <ArrowDown aria-hidden="true" />
                                            </button>
                                        </div>
                                    </div>
                                    {item.action === 'reword' ? (
                                        <div className="rebase-commit__extra">
                                            <label htmlFor={`reword-${item.hash}`}>New commit message</label>
                                            <textarea id={`reword-${item.hash}`} value={item.message ?? commit.subject} onChange={(event) => updateMessage(item.hash, event.target.value)} disabled={busy} rows={3} maxLength={2000} />
                                            <span>Replaces the complete commit message.</span>
                                        </div>
                                    ) : null}
                                    {item.action === 'squash' ? <div className="rebase-commit__extra">Combines with an earlier commit and keeps both messages.</div> : null}
                                    {item.action === 'fixup' ? <div className="rebase-commit__extra">Combines with an earlier commit and discards this message.</div> : null}
                                    {item.action === 'edit' ? <div className="rebase-commit__extra">Pauses after this commit. Amend it, then choose Continue in the status banner.</div> : null}
                                </article>
                            );
                        })}
                    </div>
                </section>

                <aside className="rebase-planner__preview">
                    <details open>
                        <summary className="dialog-caption">Live preview · Resulting history</summary>
                        {!planReady && baseRef && !read.error && <PreviewSkeleton />}
                        {planReady && previewItems.map((item) => (
                            <div key={item.key} className="rebase-preview__commit">
                                <span title={item.label}>{item.combined ? 'Combined commit group' : item.label}</span>
                                <div>
                                    {item.sourceCommits.map((source) => (
                                        <button
                                            key={source.hash} type="button" className="text-action"
                                            title={`Go to ${source.subject}`} onClick={() => handleRevealCommit(source.hash)}
                                        >
                                            <code>{source.shortHash}</code>
                                        </button>
                                    ))}
                                </div>
                            </div>
                        ))}
                    </details>
                    {planReady && <div className="rebase-preview__summary">
                        <span><strong>{keptCount}</strong> result commits</span>
                        <span><strong>{plan.filter((item) => item.action === 'squash' || item.action === 'fixup').length}</strong> combined</span>
                        <span><strong>{plan.filter((item) => item.action === 'drop').length}</strong> dropped</span>
                    </div>}
                    {hasLocalChanges && (
                        <p className="dialog-warning"><TriangleAlert aria-hidden="true" />Finish any operation and commit or stash local changes before rebasing.</p>
                    )}
                    {planReady && mergeCommitCount > 0 && (
                        <small>{mergeCommitCount} merge commit{mergeCommitCount > 1 ? 's' : ''} will be preserved. Merges stay in place and combining is disabled.</small>
                    )}
                    {planReady && <details className="rebase-preview__files">
                        <summary>{previewFiles.length} changed file{previewFiles.length === 1 ? '' : 's'} in this branch</summary>
                        <ul>
                            {previewFiles.map((file) => (
                                <li key={`${file.status}:${file.path}`}>
                                    <span className="dialog-tag">{file.status}</span>
                                    <button
                                        type="button" className="text-action"
                                        onClick={() => onOpenDiff({ commitHash: 'HEAD', parentHash: baseRef, filePath: file.path, originalPath: file.originalPath })}
                                        aria-label={`Compare ${file.path} with ${baseRef}`}
                                    >
                                        <code>{file.path}</code>
                                    </button>
                                    <small>+{file.additions} −{file.deletions}</small>
                                </li>
                            ))}
                        </ul>
                        <small>File changes reflect the current branch compared with the selected base.</small>
                    </details>}
                    <div className="rebase-preflight">
                        <button type="button" disabled={busy || !planReady || hasLocalChanges || Boolean(planIssue)} onClick={() => onCheckConflicts(baseRef, plan)}>
                            Check for conflicts
                        </button>
                        {currentPreflight?.error && <small role="alert">{currentPreflight.error}</small>}
                        {currentPreflight && !currentPreflight.error && !currentPreflight.conflicts.length && <small role="status">No conflicts found in the temporary replay.</small>}
                        {currentPreflight && currentPreflight.conflicts.length > 0 && (
                            <>
                                <p className="dialog-warning" role="alert">
                                    First conflict at {currentPreflight.conflictCommit?.subject ?? 'commit'}
                                    {currentPreflight.conflictCommit && ` (${currentPreflight.conflictCommit.hash.slice(0, 8)})`}.
                                </p>
                                {currentPreflight.conflicts.map((path) => (
                                    <button type="button" className="text-action" key={path} onClick={() => onOpenFile(path)}><code>{path}</code></button>
                                ))}
                                <small>Preflight stops at the first conflicting commit. Resolve it and run the check again to inspect later commits.</small>
                            </>
                        )}
                    </div>
                    <small>Rewriting shared history may require a force-with-lease push.</small>
                </aside>
            </div>
        </RepoDialog>
    );
}
