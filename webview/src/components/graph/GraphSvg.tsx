import type { MouseEvent } from 'react';
import { useMemo } from 'react';
import type { CommitSummary, GraphSnapshot } from '../../../../src/core/models';
import { getLaneColor, GRAPH_ROW_HEIGHT, laneX } from './graphUtils';

interface GraphSvgProps {
    range: { start: number; end: number };
    snapshot: GraphSnapshot;
    graphWidth: number;
    totalHeight: number;
    hasUncommitted: boolean;
    selectedCommitHash?: string;
    selectedUncommitted: boolean;
    onSelectCommit: (commit: CommitSummary) => void;
    onSelectUncommitted: () => void;
    onNodeMouseEnter: (event: MouseEvent<SVGGElement>, commit: CommitSummary) => void;
    onNodeMouseLeave: () => void;
}

export function GraphSvg({
    range,
    snapshot,
    graphWidth,
    totalHeight,
    hasUncommitted,
    selectedCommitHash,
    selectedUncommitted,
    onSelectCommit,
    onSelectUncommitted,
    onNodeMouseEnter,
    onNodeMouseLeave
}: GraphSvgProps) {
    const uncommittedOffset = hasUncommitted ? GRAPH_ROW_HEIGHT : 0;
    const uncommittedHeadRow = hasUncommitted ? snapshot.rows.find((row) => row.commit.isHead) : undefined;
    const uncommittedLane = uncommittedHeadRow?.lane ?? 0;
    const uncommittedNodeX = laneX(uncommittedLane);
    const uncommittedNodeY = GRAPH_ROW_HEIGHT / 2;
    const uncommittedEdgeEndY = uncommittedOffset + (uncommittedHeadRow?.row ?? 0) * GRAPH_ROW_HEIGHT + GRAPH_ROW_HEIGHT / 2;

    const rowByHash = useMemo(() => {
        return new Map(snapshot.rows.map((row) => [row.commit.hash, row.row]));
    }, [snapshot.rows]);

    const worktreeHeadSet = useMemo(
        () => new Set(snapshot.worktreeHeads ?? []),
        [snapshot.worktreeHeads]
    );

    const paths = useMemo(() => snapshot.rows.flatMap((row) => {
        return row.connections.map((connection) => {
            const parentRow = rowByHash.get(connection.parentHash);
            if (parentRow === undefined) {
                return null;
            }

            const startX = laneX(row.lane);
            const endX = laneX(connection.lane);
            const startY = row.row * GRAPH_ROW_HEIGHT + GRAPH_ROW_HEIGHT / 2;
            const endY = parentRow * GRAPH_ROW_HEIGHT + GRAPH_ROW_HEIGHT / 2;
            // Move into the parent lane near the fork, then stay parallel on long edges.
            const bendEnd = Math.min(endY, startY + GRAPH_ROW_HEIGHT);
            const midY = (startY + bendEnd) / 2;
            const path = startX === endX
                ? `M ${startX} ${startY} V ${endY}`
                : `M ${startX} ${startY} C ${startX} ${midY}, ${endX} ${midY}, ${endX} ${bendEnd} V ${endY}`;

            return { from: row.row, to: parentRow, path, color: getLaneColor(connection.lane),
                id: row.commit.hash + '-' + connection.parentHash };
        });
    }), [snapshot.rows, rowByHash]);

    // Keep edges crossing the viewport even when both endpoints are off screen.
    const edges = useMemo(() => {
        const visible = [];
        for (const edge of paths) {
            if (!edge || edge.from >= range.end || edge.to < range.start) continue;
            visible.push(<path key={edge.id} d={edge.path} fill="none" stroke={edge.color}
                strokeOpacity={0.8} strokeWidth={1.75} strokeLinecap="round" />);
        }
        return visible;
    }, [paths, range]);

    const nodes = useMemo(() => snapshot.rows.slice(range.start, range.end).map((row) => {
        const x = laneX(row.lane);
        const y = row.row * GRAPH_ROW_HEIGHT + GRAPH_ROW_HEIGHT / 2;
        const isSelected = !selectedUncommitted && row.commit.hash === selectedCommitHash;
        const isMerge = row.commit.parentHashes.length > 1;
        const color = getLaneColor(row.lane);
        const isWorktreeHead = worktreeHeadSet.has(row.commit.hash);

        return (
            <g
                key={row.commit.hash}
                className="graph__node"
                onClick={() => onSelectCommit(row.commit)}
                onMouseEnter={(event) => onNodeMouseEnter(event, row.commit)}
                onMouseLeave={onNodeMouseLeave}
            >
                <circle cx={x} cy={y} r={10} fill="transparent" />
                {isSelected && <circle cx={x} cy={y} r={10} fill={color} fillOpacity={0.22} />}
                {(isSelected || row.commit.isHead) && (
                    <circle cx={x} cy={y} r={8} fill="var(--bg)" stroke={color} strokeWidth={1.5} />
                )}
                <circle
                    cx={x} cy={y} r={isMerge ? 5 : 5.5}
                    fill={isMerge ? 'var(--bg)' : color}
                    stroke={isMerge ? color : 'var(--bg)'}
                    strokeWidth={2}
                />
                {isWorktreeHead ? (
                    <polygon
                        points={`${x},${y - 11} ${x + 7},${y - 4} ${x + 7},${y + 4} ${x},${y + 11} ${x - 7},${y + 4} ${x - 7},${y - 4}`}
                        fill="none"
                        stroke="var(--warning)"
                        strokeWidth={1.25}
                        strokeOpacity={0.9}
                    />
                ) : null}
            </g>
        );
    }), [snapshot.rows, range, selectedCommitHash, selectedUncommitted, worktreeHeadSet, onSelectCommit, onNodeMouseEnter, onNodeMouseLeave]);

    return (
        <svg className="graph__svg" width={graphWidth} height={totalHeight} viewBox={`0 0 ${graphWidth} ${totalHeight}`} preserveAspectRatio="none" role="img" aria-label="Git graph canvas">
            {hasUncommitted && (
                <>
                    {uncommittedHeadRow !== undefined && (
                        <path
                            d={`M ${uncommittedNodeX} ${uncommittedNodeY} V ${uncommittedEdgeEndY}`}
                            fill="none"
                            stroke={getLaneColor(uncommittedLane)}
                            strokeOpacity={0.85}
                            strokeWidth={1.5}
                            strokeDasharray="4 3"
                            strokeLinecap="round"
                        />
                    )}
                    <g onClick={onSelectUncommitted} className="graph__node">
                        <circle cx={uncommittedNodeX} cy={uncommittedNodeY} r={10} fill="transparent" />
                        <circle
                            cx={uncommittedNodeX} cy={uncommittedNodeY} r={selectedUncommitted ? 7 : 5}
                            fill="var(--bg)" stroke="var(--text)" strokeWidth={1.75} strokeDasharray="3 2"
                        />
                    </g>
                </>
            )}
            <g transform={`translate(0, ${uncommittedOffset})`}>
                {edges}
                {nodes}
            </g>
        </svg>
    );
}
