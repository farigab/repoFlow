import { useLayoutEffect, useState, type RefObject } from 'react';
import type { GraphSnapshot } from '../../../../src/core/models';
import { GRAPH_ROW_HEIGHT as height } from './graphUtils';

const anchors = new Map<string, { hash?: string; offset: number; top: number }>();
const overscan = 10;

export function useHistoryWindow(ref: RefObject<HTMLDivElement | null>, snapshot: GraphSnapshot, working: boolean) {
    const [range, setRange] = useState({ start: 0, end: 40 });
    useLayoutEffect(() => {
        const view = ref.current;
        if (!view) return;
        const key = JSON.stringify([snapshot.repoRoot, { ...snapshot.filters, limit: undefined }]);
        const rows = snapshot.rows;
        const inset = working ? 1 : 0;
        const saved = anchors.get(key);
        const index = saved?.hash ? rows.findIndex(row => row.commit.hash === saved.hash) : -1;
        view.scrollTop = saved && index >= 0 ? (index + inset) * height + saved.offset : saved?.top ?? 0;

        const update = () => {
            const top = view.scrollTop;
            const first = Math.floor(top / height) - inset;
            const start = Math.max(0, first - overscan);
            const end = Math.min(rows.length, first + Math.ceil(view.clientHeight / height) + overscan + 2);
            setRange(old => old.start === start && old.end === end ? old : { start, end });
            anchors.delete(key);
            anchors.set(key, { hash: top > 0 ? rows[first]?.commit.hash : undefined, offset: top % height, top });
            if (anchors.size > 24) anchors.delete(anchors.keys().next().value!);
        };
        const reveal = (event: Event) => {
            const hash = (event as CustomEvent<string>).detail;
            const target = rows.findIndex(row => row.commit.hash === hash);
            if (target < 0) return;
            view.scrollTop = (target + inset) * height - (view.clientHeight - height) / 2;
            update();
        };
        const resize = new ResizeObserver(update);
        resize.observe(view);
        view.addEventListener('scroll', update, { passive: true });
        window.addEventListener('reveal-history-commit', reveal);
        update();
        return () => {
            resize.disconnect();
            view.removeEventListener('scroll', update);
            window.removeEventListener('reveal-history-commit', reveal);
        };
    }, [snapshot, working, ref]);
    return range;
}
