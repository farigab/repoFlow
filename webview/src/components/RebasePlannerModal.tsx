import { useEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import type { BranchCompareResult, BranchSummary, CommitSummary, DiffRequest } from '../../../src/core/models';
import { validateRebasePlan } from '../../../src/core/RebasePlanValidation';
import { useAccessibleModal } from '../hooks/useAccessibleModal';

export type RebaseAction = 'pick' | 'squash' | 'fixup' | 'reword' | 'edit' | 'drop' | 'merge';
export interface RebasePlanItem { hash: string; action: RebaseAction; message?: string; }

interface RebasePlannerModalProps {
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

export function RebasePlannerModal({ branches, currentBranch, upstream, initialBaseRef, commits, mergeCommitCount, previewFiles, loadedBaseRef, busy, hasLocalChanges, onLoad, onStart, onOpenFile, onOpenDiff, preflightResult, onCheckConflicts, onClose }: RebasePlannerModalProps) {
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
    const [displayOrder, setDisplayOrder] = useState<'oldest' | 'newest'>('oldest');
    const dialogRef = useRef<HTMLElement>(null);
    useAccessibleModal(dialogRef, onClose);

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
        target?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        setRevealHash(undefined);
    }, [revealHash, searchQuery, plan]);

    const commitByHash = useMemo(() => new Map(commits.map((commit) => [commit.hash, commit])), [commits]);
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

    const handleBackdrop = (event: MouseEvent<HTMLDivElement>) => {
        if (event.target === event.currentTarget && !busy && !hasPlanEdits) onClose();
    };

    const handleRevealCommit = (hash: string) => {
        setSearchQuery('');
        setRevealHash(hash);
    };

    return (
        <div className="modal-backdrop rebase-planner-backdrop" onClick={handleBackdrop}>
            <section ref={dialogRef} className="rebase-planner" role="dialog" aria-modal="true" aria-label="Interactive rebase planner">
                <header className="rebase-planner__header">
                    <div className="rebase-planner__heading">
                        <span className="modal__eyebrow">History editor · {currentBranch ?? 'current branch'}</span>
                        <h2>Plan your rebase</h2>
                        <p>Choose a base, shape the commit stack, then review the preview.</p>
                    </div>
                    <button type="button" className="modal__close" onClick={onClose} disabled={busy} aria-label="Close"><i className="codicon codicon-close" /></button>
                </header>

                <div className="rebase-planner__base">
                    <label htmlFor="rebase-base">Rebase onto</label>
                    <select id="rebase-base" value={baseRef} onChange={(event) => { setPlan([]); setBaseRef(event.target.value); }} disabled={busy}>
                        {options.map((branch) => <option key={branch.name} value={branch.shortName}>{branch.remote ? `↗ ${branch.shortName}` : branch.shortName}{branch.current ? ' · current' : ''}</option>)}
                    </select>
                    {upstream ? <span className="rebase-planner__upstream"><i className="codicon codicon-cloud" /> Tracking {upstream}</span> : null}
                </div>

                <div className="rebase-planner__workspace">
                    <section className="rebase-planner__stack">
                        <div className="rebase-planner__section-heading">
                            <div><span className="rebase-planner__eyebrow">Commit sequence</span><h3>{planReady ? `${plan.length} commits to replay` : 'Loading commits…'}</h3></div>
                            <label className="rebase-planner__order">
                                <span>View</span>
                                <select aria-label="Commit display order" value={displayOrder} onChange={(event) => setDisplayOrder(event.target.value as 'oldest' | 'newest')}>
                                    <option value="oldest">Oldest → newest</option>
                                    <option value="newest">Newest → oldest</option>
                                </select>
                            </label>
                        </div>
                        <label className="rebase-planner__search">
                            <i className="codicon codicon-search" aria-hidden="true" />
                            <input type="search" value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder="Filter by message, author or hash" aria-label="Filter commits" />
                            {searchQuery ? <button type="button" onClick={() => setSearchQuery('')} aria-label="Clear commit filter"><i className="codicon codicon-close" /></button> : null}
                            <span>{visiblePlan.length} / {plan.length}</span>
                        </label>
                        {planReady && plan.length === 0 ? <div className="rebase-planner__empty">No commits found between this base and the current branch.</div> : null}
                        {planReady && plan.length > 0 && visiblePlan.length === 0 ? <div className="rebase-planner__empty">No commits match this filter.</div> : null}
                        <div className="rebase-planner__list">
                            {!planReady ? Array.from({ length: 5 }, (_, index) => <div key={`rebase-skeleton-${index}`} className="rebase-commit rebase-commit--skeleton" aria-hidden="true"><span /><div /><span /></div>) : null}
                            {planReady && visiblePlan.map(({ item, displayIndex, planIndex, commit }) => {
                                if (!commit) return null;
                                const grouped = item.action === 'squash' || item.action === 'fixup';
                                return (
                                    <article
                                        key={item.hash}
                                        data-rebase-commit={item.hash}
                                        tabIndex={-1}
                                        className={`rebase-commit${grouped ? ' rebase-commit--grouped' : ''}${item.action === 'drop' ? ' rebase-commit--dropped' : ''}${dragHash === item.hash ? ' rebase-commit--dragging' : ''}`}
                                        draggable={!busy && item.action !== 'merge'}
                                        onDragStart={() => setDragHash(item.hash)}
                                        onDragEnd={() => setDragHash(undefined)}
                                        onDragOver={(event) => event.preventDefault()}
                                        onDrop={(event) => { event.preventDefault(); if (dragHash) moveItem(dragHash, item.hash); setDragHash(undefined); }}
                                    >
                                        <span className="rebase-commit__rail" aria-hidden="true"><i /></span>
                                        <span className={`rebase-commit__grab${item.action === 'merge' ? ' rebase-commit__grab--locked' : ''}`} title={item.action === 'merge' ? 'Merge commits stay in place to preserve topology' : 'Drag to reorder'}><i className={`codicon ${item.action === 'merge' ? 'codicon-lock' : 'codicon-gripper'}`} /></span>
                                        <div className="rebase-commit__content">
                                            <div className="rebase-commit__title"><strong title={commit.subject}>{commit.subject}</strong><span>{commit.shortHash}</span></div>
                                            <div className="rebase-commit__meta">{commit.authorName}{commit.parentHashes.length > 1 ? ' · merge commit' : ''}</div>
                                        </div>
                                        <div className="rebase-commit__controls">
                                            <select aria-label={`Action for ${commit.subject}`} value={item.action} onChange={(event) => updateAction(item.hash, event.target.value as RebaseAction)} disabled={busy || item.action === 'merge' || (planIndex === 0 && grouped) || (grouped && !plan.slice(0, planIndex).some((previous) => previous.action !== 'drop'))}>
                                                {item.action === 'merge' ? <option value="merge">Merge preserved</option> : null}
                                                <option value="pick">Keep commit</option>
                                                {!preservesMerges ? <option value="squash">Squash into earlier</option> : null}
                                                {!preservesMerges ? <option value="fixup">Fixup into earlier</option> : null}
                                                <option value="reword">Reword commit</option>
                                                <option value="edit">Edit commit</option>
                                                <option value="drop">Drop commit</option>
                                            </select>
                                            <div className="rebase-commit__move">
                                                <button type="button" title="Move up" aria-label="Move up" disabled={busy || item.action === 'merge' || displayIndex === 0 || displayedPlan[displayIndex - 1]?.action === 'merge'} onClick={() => moveBy(displayIndex, -1)}><i className="codicon codicon-arrow-up" /></button>
                                                <button type="button" title="Move down" aria-label="Move down" disabled={busy || item.action === 'merge' || displayIndex === displayedPlan.length - 1 || displayedPlan[displayIndex + 1]?.action === 'merge'} onClick={() => moveBy(displayIndex, 1)}><i className="codicon codicon-arrow-down" /></button>
                                            </div>
                                        </div>
                                        {item.action === 'reword' ? (
                                            <div className="rebase-commit__extra">
                                                <label htmlFor={`reword-${item.hash}`}>New commit message</label>
                                                <textarea id={`reword-${item.hash}`} value={item.message ?? commit.subject} onChange={(event) => updateMessage(item.hash, event.target.value)} disabled={busy} rows={3} maxLength={2000} />
                                                <span>Replaces the complete commit message.</span>
                                            </div>
                                        ) : null}
                                        {item.action === 'squash' ? <div className="rebase-commit__extra rebase-commit__extra--hint">Combines with an earlier commit and keeps both messages.</div> : null}
                                        {item.action === 'fixup' ? <div className="rebase-commit__extra rebase-commit__extra--hint">Combines with an earlier commit and discards this message.</div> : null}
                                        {item.action === 'edit' ? <div className="rebase-commit__extra rebase-commit__extra--hint">Pauses after this commit. Amend it, then choose Continue in the status banner.</div> : null}
                                    </article>
                                );
                            })}
                        </div>
                    </section>

                    <aside className="rebase-planner__preview">
                      <details className="rebase-preview-accordion" open>
                        <summary><span className="rebase-planner__eyebrow">Live preview</span><h3>Resulting history</h3></summary>
                        <div className="rebase-preview-accordion__body">
                        <div className="rebase-preview__graph">
                            <div className="rebase-preview__base"><i />{baseRef || 'Select a base'}</div>
                            <div className="rebase-preview__connector" />
                            {previewItems.map((item) => (
                                <div key={item.key} className={`rebase-preview__commit${item.combined ? ' rebase-preview__commit--combined' : ''}`}>
                                    <i />
                                    <div className="rebase-preview__commit-info">
                                        <span className="rebase-preview__subject" title={item.label}>{item.combined ? 'Combined commit group' : item.label}</span>
                                        <div className="rebase-preview__source-refs">
                                            {item.sourceCommits.map((source) => (
                                                <button key={source.hash} type="button" title={`Go to ${source.subject}`} onClick={() => handleRevealCommit(source.hash)}>{source.shortHash}</button>
                                            ))}
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                        <section className="rebase-preview__review" aria-label="Rebase review and conflict check">
                            <div className="rebase-preview__summary">
                                <span><i className="codicon codicon-check" /> <strong>{keptCount}</strong> result commits</span>
                                <span><i className="codicon codicon-combine" /> <strong>{plan.filter((item) => item.action === 'squash' || item.action === 'fixup').length}</strong> combined</span>
                                <span><i className="codicon codicon-trash" /> <strong>{plan.filter((item) => item.action === 'drop').length}</strong> dropped</span>
                            </div>
                            {hasLocalChanges ? <p className="rebase-planner__notice rebase-planner__notice--warning"><i className="codicon codicon-warning" /> Finish any operation and commit or stash local changes before rebasing.</p> : null}
                            {mergeCommitCount > 0 ? <p className="rebase-planner__notice"><i className="codicon codicon-info" /> {mergeCommitCount} merge commit{mergeCommitCount > 1 ? 's will be' : ' will be'} preserved. Commit reordering and combining are locked to keep the merge structure intact.</p> : null}
                            <details className="rebase-preview__files">
                                <summary><i className="codicon codicon-files" /> {previewFiles.length} changed file{previewFiles.length === 1 ? '' : 's'} in this branch</summary>
                                {previewFiles.length ? <ul>{previewFiles.map((file) => <li key={`${file.status}:${file.path}`}><span className="rebase-preview__file-status">{file.status}</span><button type="button" className="rebase-preview__file-link" onClick={() => onOpenDiff({ commitHash: 'HEAD', parentHash: baseRef, filePath: file.path, originalPath: file.originalPath })} title={`Compare ${file.path} with ${baseRef} in VS Code`}><i className="codicon codicon-diff" aria-hidden="true" />{file.path}</button><span className="rebase-preview__file-stats">+{file.additions} −{file.deletions}</span></li>)}</ul> : <p>No changed files in the current comparison.</p>}
                                <small>File changes reflect the current branch compared with the selected base.</small>
                            </details>
                            <div className="rebase-preflight">
                                <button type="button" className="rebase-preflight__button" disabled={busy || !planReady || hasLocalChanges || Boolean(planIssue)} onClick={() => onCheckConflicts(baseRef, plan)}><i className="codicon codicon-shield" /> Check for conflicts</button>
                                {currentPreflight?.error ? <p className="rebase-preflight__result rebase-preflight__result--error"><i className="codicon codicon-error" /> {currentPreflight.error}</p> : null}
                                {currentPreflight && !currentPreflight.error && currentPreflight.conflicts.length === 0 ? <p className="rebase-preflight__result"><i className="codicon codicon-check" /> No conflicts found in the temporary replay.</p> : null}
                                {currentPreflight && currentPreflight.conflicts.length > 0 ? <div className="rebase-preflight__result rebase-preflight__result--warning"><p><i className="codicon codicon-warning" /> First conflict at {currentPreflight.conflictCommit?.subject ?? 'commit'}{currentPreflight.conflictCommit ? ` (${currentPreflight.conflictCommit.hash.slice(0, 8)})` : ''}. Review {currentPreflight.conflicts.length} file{currentPreflight.conflicts.length === 1 ? '' : 's'}:</p>{currentPreflight.conflicts.map((filePath) => <button type="button" key={filePath} onClick={() => onOpenFile(filePath)}><i className="codicon codicon-go-to-file" />{filePath}</button>)}<small>Preflight stops at the first conflicting commit. Resolve it and run the check again to inspect later commits.</small></div> : null}
                            </div>
                            <p className="rebase-planner__notice"><i className="codicon codicon-shield" /> Rewriting shared history may require a force-with-lease push.</p>
                        </section>
                        </div>
                      </details>
                    </aside>
                </div>

                <footer className="rebase-planner__footer">
                    <span role={planIssue ? 'alert' : undefined}>{planIssue ?? 'Squash combines messages; Fixup keeps the earlier message. Merge commits keep their topology.'}</span>
                    <div><button type="button" className="button--ghost" onClick={onClose} disabled={busy}>Cancel</button><button type="button" data-modal-primary className="rebase-planner__start" disabled={busy || hasLocalChanges || !planReady || Boolean(planIssue) || !baseRef} onClick={() => onStart(baseRef, plan)}><i className="codicon codicon-git-merge" /> Start rebase</button></div>
                </footer>
            </section>
        </div>
    );
}
