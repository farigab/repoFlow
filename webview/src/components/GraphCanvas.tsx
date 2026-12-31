import { vscode as graphApi } from '../vscode';
import { ViewState } from './ViewState';
import { useHistoryWindow } from './graph/useHistoryWindow';
import { HistoryColumns, HistoryRows } from './HistorySkeleton';
import type { CSSProperties, MouseEvent } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CommitSummary, GraphSnapshot } from '../../../src/core/models';
import { CommitHoverTooltip, type HoverTooltip } from './graph/CommitHoverTooltip';
import { FindBar } from './graph/FindBar';
import { GraphRows } from './graph/GraphRows';
import { GraphSvg } from './graph/GraphSvg';
import { GraphToolbar } from './graph/GraphToolbar';
import { buildSearchPattern, formatDate, GRAPH_INSET, GRAPH_ROW_HEIGHT, laneX, shortRef } from './graph/graphUtils';
import { RepoStatusBanner, type RepoBannerAction } from './graph/RepoStatusBanner';

interface GraphCanvasProps {
    syncing: boolean; graphError: string; onRetry: () => void; activityCount: number;
    snapshot: GraphSnapshot;
    selectedCommitHash?: string;
    selectedUncommitted: boolean;
    onSelectCommit: (commit: CommitSummary) => void;
    onSelectUncommitted: () => void;
    onOpenContextMenu: (commit: CommitSummary, point: { x: number; y: number }) => void;
    onLoadMore: (limit: number) => void;
    onOpenSettings: () => void;
    reviewCount: number;
    githubAccount?: string;
    onOpenGithub: () => void;
    onOpenPR: () => void;
    onOpenDeleteBranches: () => void;
    onOpenStashModal: () => void;
    onOpenWorktreeModal: () => void;
    onOpenBranchCompareModal: () => void;
    onOpenUndoModal: () => void;
    onOpenRebasePlanner: () => void;
    onBannerAction: (action: RepoBannerAction) => void;
    rebaseProgress: { completed: number; total: number; commitHash: string; subject: string; phase: 'applying' | 'review' | 'git-paused' | 'complete' } | null;
    onOpenConflictFile: (filePath: string) => void;
    onResolveConflict: (filePath: string) => void;
}

export function GraphCanvas({
    snapshot,
    selectedCommitHash,
    selectedUncommitted,
    onSelectCommit,
    onSelectUncommitted,
    onOpenContextMenu,
    onLoadMore,
    onOpenSettings,
    syncing, graphError, onRetry, activityCount, reviewCount, githubAccount, onOpenGithub,
    onOpenPR,
    onOpenDeleteBranches,
    onOpenStashModal,
    onOpenWorktreeModal,
    onOpenBranchCompareModal,
    onOpenUndoModal,
    onOpenRebasePlanner,
    onBannerAction,
    rebaseProgress,
    onOpenConflictFile,
    onResolveConflict
}: GraphCanvasProps) {
    const graphWidth = laneX(snapshot.maxLane) + GRAPH_INSET;
    const totalChanges = snapshot.localChanges.staged.length + snapshot.localChanges.unstaged.length + snapshot.localChanges.conflicted.length;
    const focus = snapshot.filters.focusRef;
    const hasUncommitted = totalChanges > 0 && (!focus || snapshot.branches.some(branch => branch.current && branch.name === focus));
    const totalHeight = snapshot.rows.length * GRAPH_ROW_HEIGHT + (hasUncommitted ? GRAPH_ROW_HEIGHT : 0);

    const viewportRef = useRef<HTMLDivElement>(null);
    const range = useHistoryWindow(viewportRef, snapshot, hasUncommitted);
    const loadingRef = useRef(false);
    const [loadingMore, setLoadingMore] = useState(false);
    const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const searchInputRef = useRef<HTMLInputElement>(null);

    const [hoverTooltip, setHoverTooltip] = useState<HoverTooltip | null>(null);
    const [searchOpen, setSearchOpen] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');
    const [caseSensitive, setCaseSensitive] = useState(false);
    const [wholeWord, setWholeWord] = useState(false);
    const [useRegex, setUseRegex] = useState(false);
    const [currentMatchIndex, setCurrentMatchIndex] = useState(0);

    useEffect(() => {
        loadingRef.current = false;
        setLoadingMore(false);
    }, [snapshot, graphError]);

    const handleScroll = useCallback(() => {
        setHoverTooltip(null);
        if (!viewportRef.current || !snapshot.hasMore || loadingRef.current) {
            return;
        }

        const { scrollTop, scrollHeight, clientHeight } = viewportRef.current;
        if (scrollTop + clientHeight >= scrollHeight - 300) {
            loadingRef.current = true;
            setLoadingMore(true);
            onLoadMore(snapshot.filters.limit + 200);
        }
    }, [snapshot.hasMore, snapshot.filters.limit, onLoadMore]);

    useEffect(() => {
        const viewport = viewportRef.current;
        if (!viewport) {
            return;
        }
        viewport.addEventListener('scroll', handleScroll, { passive: true });
        return () => viewport.removeEventListener('scroll', handleScroll);
    }, [handleScroll]);

    const searchPattern = useMemo(
        () => buildSearchPattern(searchQuery, caseSensitive, wholeWord, useRegex),
        [searchQuery, caseSensitive, wholeWord, useRegex]
    );

    const matchedRows = useMemo(() => {
        if (!searchPattern) return [];
        return snapshot.rows.filter((row) => {
            const fields = [
                row.commit.subject,
                row.commit.shortHash,
                row.commit.hash,
                row.commit.authorName,
                formatDate(row.commit.authoredAt),
                ...row.commit.refs.map((ref) => shortRef(ref.name))
            ];
            return fields.some((field) => {
                searchPattern.lastIndex = 0;
                return searchPattern.test(field);
            });
        });
    }, [searchPattern, snapshot.rows]);

    const matchIndexByHash = useMemo(() => {
        const map = new Map<string, number>();
        matchedRows.forEach((row, index) => map.set(row.commit.hash, index));
        return map;
    }, [matchedRows]);

    const openSearch = useCallback(() => {
        setSearchOpen(true);
        window.requestAnimationFrame(() => {
            searchInputRef.current?.focus();
            searchInputRef.current?.select();
        });
    }, []);

    useEffect(() => {
        const onKey = (event: globalThis.KeyboardEvent) => {
            if ((event.ctrlKey || event.metaKey) && event.key === 'f') {
                if (document.querySelector('[aria-modal="true"]')) return;
                event.preventDefault();
                openSearch();
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [openSearch]);

    useEffect(() => {
        setCurrentMatchIndex(0);
    }, [searchQuery, caseSensitive, wholeWord, useRegex]);

    const lastSearch = useRef('');
    useEffect(() => {
        const next = JSON.stringify([searchQuery, caseSensitive, wholeWord, useRegex, currentMatchIndex]);
        if (lastSearch.current === next) return;
        lastSearch.current = next;
        if (matchedRows.length === 0 || !viewportRef.current) return;
        const match = matchedRows[currentMatchIndex % matchedRows.length];
        if (!match) return;
        const el = viewportRef.current.querySelector(`[data-hash="${match.commit.hash}"]`);
        if (!el) window.dispatchEvent(new CustomEvent('reveal-history-commit', { detail: match.commit.hash }));
        el?.scrollIntoView({ block: 'nearest' });
    }, [currentMatchIndex, matchedRows, searchQuery, caseSensitive, wholeWord, useRegex]);

    const handleNodeMouseEnter = useCallback((event: MouseEvent<SVGGElement>, commit: CommitSummary) => {
        if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
        setHoverTooltip({ commit, x: event.clientX + 14, y: event.clientY + 18 });
    }, []);

    const handleNodeMouseLeave = useCallback(() => {
        hoverTimerRef.current = setTimeout(() => setHoverTooltip(null), 100);
    }, []);

    const closeSearch = useCallback(() => {
        setSearchOpen(false);
        setSearchQuery('');
    }, []);

    const nextMatch = useCallback(() => {
        if (matchedRows.length === 0) return;
        setCurrentMatchIndex((index) => (index + 1) % matchedRows.length);
    }, [matchedRows.length]);

    const prevMatch = useCallback(() => {
        if (matchedRows.length === 0) return;
        setCurrentMatchIndex((index) => (index - 1 + matchedRows.length) % matchedRows.length);
    }, [matchedRows.length]);

    return (
        <section className="graph panel">
            <header className="panel__header">
                <div className="graph__heading">
                    <h2>History</h2>
                    <span>{snapshot.rows.length}{snapshot.hasMore ? '+' : ''} commit{snapshot.rows.length === 1 ? '' : 's'}</span>
                </div>
                <GraphToolbar syncing={syncing} repoRoot={snapshot.repoRoot} hash={selectedCommitHash}
                    activityCount={activityCount} reviewCount={reviewCount}
                    githubAccount={githubAccount}
                    onOpenGithub={onOpenGithub}
                    onSearch={openSearch}
                    onOpenPR={onOpenPR}
                    onOpenWorktreeModal={onOpenWorktreeModal}
                    onOpenStashModal={onOpenStashModal}
                    onOpenBranchCompareModal={onOpenBranchCompareModal}
                    onOpenUndoModal={onOpenUndoModal}
                    onOpenRebasePlanner={onOpenRebasePlanner}
                    onOpenDeleteBranches={onOpenDeleteBranches}
                    onOpenSettings={onOpenSettings}
                />
            </header>

            {focus && <div className="focus-strip">
                <i className="codicon codicon-target" aria-hidden="true" /> Focus Mode
                <strong title={focus}>{focus.replace(/^refs\/(heads|remotes)\//, '')}</strong>
                <button onClick={() => graphApi.postMessage({ type: 'workspaceTool', payload: { root: snapshot.repoRoot, tool: 'exitFocus' } })}>
                    <i className="codicon codicon-close" /> Exit focus
                </button>
            </div>}
            {snapshot.cachedPreview ? <small role="status">Cached history · {new Date(snapshot.generatedAt).toLocaleString('en-US')}</small> :
                <RepoStatusBanner status={snapshot.localChanges} onAction={onBannerAction} onOpenConflictFile={onOpenConflictFile} onResolveConflict={onResolveConflict} rebaseProgress={rebaseProgress} />}

            {graphError && <ViewState error message={graphError} action={onRetry} />}
            {!graphError && !snapshot.rows.length && !hasUncommitted &&
                <ViewState icon="git-commit" message="No commits to display." action={onOpenSettings} label="Repository settings" />}
            <div className="graph__body">
                {searchOpen && (
                    <FindBar
                        inputRef={searchInputRef}
                        searchQuery={searchQuery}
                        caseSensitive={caseSensitive}
                        wholeWord={wholeWord}
                        useRegex={useRegex}
                        currentMatchIndex={currentMatchIndex}
                        matchCount={matchedRows.length}
                        onSearchQueryChange={setSearchQuery}
                        onCaseSensitiveChange={setCaseSensitive}
                        onWholeWordChange={setWholeWord}
                        onUseRegexChange={setUseRegex}
                        onNextMatch={nextMatch}
                        onPreviousMatch={prevMatch}
                        onClose={closeSearch}
                    />
                )}

                <div className="graph__viewport" ref={viewportRef}>
                    <div className="graph__history" style={{
                        '--graph-width': `${graphWidth}px`,
                        '--row-height': `${GRAPH_ROW_HEIGHT}px`
                    } as CSSProperties}>
                        <HistoryColumns />
                        <div className="graph__canvas">
                            <GraphSvg
                                range={range}
                                snapshot={snapshot}
                                graphWidth={graphWidth}
                                totalHeight={totalHeight}
                                hasUncommitted={hasUncommitted}
                                selectedCommitHash={selectedCommitHash}
                                selectedUncommitted={selectedUncommitted}
                                onSelectCommit={onSelectCommit}
                                onSelectUncommitted={onSelectUncommitted}
                                onNodeMouseEnter={handleNodeMouseEnter}
                                onNodeMouseLeave={handleNodeMouseLeave}
                            />
                            <GraphRows
                                range={range}
                                snapshot={snapshot}
                                totalChanges={totalChanges}
                                hasUncommitted={hasUncommitted}
                                selectedCommitHash={selectedCommitHash}
                                selectedUncommitted={selectedUncommitted}
                                searchPattern={searchPattern}
                                matchIndexByHash={matchIndexByHash}
                                currentMatchIndex={currentMatchIndex}
                                onSelectCommit={onSelectCommit}
                                onSelectUncommitted={onSelectUncommitted}
                                onOpenContextMenu={onOpenContextMenu}
                            />
                        </div>
                        {loadingMore && <HistoryRows more />}
                    </div>
                </div>
            </div>

            {hoverTooltip && (
                <CommitHoverTooltip
                    data={hoverTooltip}
                    onEnter={() => { if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current); }}
                    onLeave={() => setHoverTooltip(null)}
                />
            )}
        </section>
    );
}
