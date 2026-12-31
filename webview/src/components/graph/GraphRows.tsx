import { useRef, useEffect } from 'react';
import { vscode } from '../../vscode';
import type { MouseEvent } from 'react';
import type { CommitSummary, GraphSnapshot } from '../../../../src/core/models';
import { GRAPH_ROW_HEIGHT, formatDate, highlightText, shortRef } from './graphUtils';

interface GraphRowsProps {
    range: { start: number; end: number };
    snapshot: GraphSnapshot;
    totalChanges: number;
    hasUncommitted: boolean;
    selectedCommitHash?: string;
    selectedUncommitted: boolean;
    searchPattern: RegExp | null;
    matchIndexByHash: Map<string, number>;
    currentMatchIndex: number;
    onSelectCommit: (commit: CommitSummary) => void;
    onSelectUncommitted: () => void;
    onOpenContextMenu: (commit: CommitSummary, point: { x: number; y: number }) => void;
}

export function GraphRows({
    range,
    snapshot,
    totalChanges,
    hasUncommitted,
    selectedCommitHash,
    selectedUncommitted,
    searchPattern,
    matchIndexByHash,
    currentMatchIndex,
    onSelectCommit,
    onSelectUncommitted,
    onOpenContextMenu
}: GraphRowsProps) {
    const timer = useRef<number | undefined>(undefined);
    useEffect(() => () => window.clearTimeout(timer.current), [snapshot.repoRoot]);
    const handleContextMenu = (event: MouseEvent<HTMLButtonElement>, commit: CommitSummary): void => {
        event.preventDefault();
        onOpenContextMenu(commit, { x: event.clientX, y: event.clientY });
    };

    const { staged, unstaged, conflicted } = snapshot.localChanges;
    const changeSummary = [
        staged.length && `${staged.length} staged`,
        unstaged.length && `${unstaged.length} modified`,
        conflicted.length && `${conflicted.length} conflicted`
    ].filter(Boolean).join(' · ');

    return (
        <div className="graph__rows" style={{ height: (snapshot.rows.length + Number(hasUncommitted)) * GRAPH_ROW_HEIGHT }}>
            {hasUncommitted && (
                <button
                    type="button"
                    className={`graph-row graph-row--working${selectedUncommitted ? ' graph-row--selected' : ''}`}
                    aria-pressed={selectedUncommitted}
                    onClick={onSelectUncommitted}
                >
                    <span className="graph-row__subject">Uncommitted changes ({totalChanges})</span>
                    <span className="graph-row__changes" title={changeSummary}>{changeSummary}</span>
                </button>
            )}
            <div aria-hidden="true" style={{ height: range.start * GRAPH_ROW_HEIGHT }} />
            {snapshot.rows.slice(range.start, range.end).map((row) => {
                const isSelected = !selectedUncommitted && row.commit.hash === selectedCommitHash;
                const { commit } = row;
                const labels = commit.refs.map((ref) => shortRef(ref.name));
                const date = formatDate(commit.authoredAt);
                const matchIdx = matchIndexByHash.get(row.commit.hash);
                const isMatch = matchIdx !== undefined;
                const isCurrentMatch = matchIdx === currentMatchIndex && isMatch;
                const rowClass = [
                    'graph-row',
                    isSelected ? 'graph-row--selected' : '',
                    isMatch ? 'graph-row--match' : '',
                    isCurrentMatch ? 'graph-row--match-current' : ''
                ].filter(Boolean).join(' ');

                return (
                    <button
                        key={row.commit.hash}
                        data-hash={row.commit.hash}
                        onMouseEnter={() => {
                            window.clearTimeout(timer.current);
                            if (document.body.dataset.prefetch !== 'false' && !document.hidden && selectedCommitHash !== row.commit.hash) timer.current = window.setTimeout(() =>
                                vscode.postMessage({ type: 'warmCommit', payload: { repoRoot: snapshot.repoRoot, commitHash: row.commit.hash } }), 550);
                        }}
                        onMouseLeave={() => window.clearTimeout(timer.current)}
                        onMouseDown={() => window.clearTimeout(timer.current)}
                        onKeyDown={event => {
                            if (event.altKey || event.ctrlKey || event.metaKey) return;
                            const next = event.key === 'ArrowDown' ? row.row + 1 : event.key === 'ArrowUp' ? row.row - 1
                                : event.key === 'Home' ? 0 : event.key === 'End' ? snapshot.rows.length - 1 : undefined;
                            if (next === undefined) return;
                            const target = snapshot.rows[next]?.commit.hash;
                            if (!target) return;
                            event.preventDefault();
                            const focus = () => document.querySelector<HTMLButtonElement>('[data-hash="' + target + '"]')?.focus();
                            if (next < range.start || next >= range.end) {
                                window.dispatchEvent(new CustomEvent('reveal-history-commit', { detail: target }));
                                requestAnimationFrame(focus);
                            } else focus();
                        }}
                        type="button"
                        className={rowClass}
                        aria-pressed={isSelected}
                        title={[commit.subject, labels.join(', '), commit.authorName, date, commit.shortHash].filter(Boolean).join('\n')}
                        onClick={() => onSelectCommit(row.commit)}
                        onContextMenu={(event) => handleContextMenu(event, row.commit)}
                    >
                        <span className="graph-row__title-line">
                            <span className="graph-row__subject">{highlightText(commit.subject, searchPattern)}</span>
                            {commit.refs.length > 0 && (
                                <span className="graph-row__refs">
                                    {commit.refs.slice(0, 2).map((ref, i) => (
                                        <span key={`${ref.type}-${ref.name}`} className={`ref-pill ref-pill--${ref.type}`}>
                                            {highlightText(labels[i], searchPattern)}
                                        </span>
                                    ))}
                                    {labels.length > 2 && <span className="ref-pill">+{labels.length - 2}</span>}
                                </span>
                            )}
                        </span>
                        <span className="graph-row__author">{highlightText(commit.authorName, searchPattern)}</span>
                        <time dateTime={commit.authoredAt}>{highlightText(date, searchPattern)}</time>
                        <code>{highlightText(commit.shortHash, searchPattern)}</code>
                    </button>
                );
            })}
        </div>
    );
}
