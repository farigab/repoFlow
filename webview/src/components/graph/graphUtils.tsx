import type { ReactNode } from 'react';

export const GRAPH_ROW_HEIGHT = 52;
export const GRAPH_LANE_GAP = 20;
export const GRAPH_INSET = 24;

export function laneX(lane: number): number {
    return GRAPH_INSET + lane * GRAPH_LANE_GAP;
}

export function shortRef(name: string): string {
    return name.replace(/^refs\/(heads|remotes|tags)\//, '');
}

const PALETTE = ['#7ea9e8', '#65c9a6', '#dba06a', '#b89aed', '#e08c9d', '#6bc6d9', '#c3bd74', '#e399cd'];

const shortDateFormatter = new Intl.DateTimeFormat(undefined, {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit'
});

export function formatDate(input: string): string {
    return shortDateFormatter.format(new Date(input));
}

export function getLaneColor(lane: number): string {
    return `color-mix(in srgb, ${PALETTE[lane % PALETTE.length]} 86%, var(--text))`;
}

export function buildSearchPattern(query: string, caseSensitive: boolean, wholeWord: boolean, useRegex: boolean): RegExp | null {
    if (!query) return null;
    try {
        const flags = caseSensitive ? 'g' : 'gi';
        const escaped = useRegex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const source = wholeWord ? `\\b${escaped}\\b` : escaped;
        return new RegExp(source, flags);
    } catch {
        return null;
    }
}

export function highlightText(text: string, pattern: RegExp | null): ReactNode {
    if (!pattern || !text) return text;
    const parts: ReactNode[] = [];
    let lastIndex = 0;
    const re = new RegExp(pattern.source, pattern.flags.replace('g', '') + 'g');
    let match: RegExpExecArray | null;
    while ((match = re.exec(text)) !== null) {
        if (match.index > lastIndex) parts.push(text.slice(lastIndex, match.index));
        parts.push(<mark key={match.index} className="find-highlight">{match[0]}</mark>);
        lastIndex = match.index + match[0].length;
        if (match[0].length === 0) { re.lastIndex++; }
    }
    if (lastIndex < text.length) parts.push(text.slice(lastIndex));
    return <>{parts}</>;
}
