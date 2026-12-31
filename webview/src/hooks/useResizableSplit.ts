import { useCallback, useRef, useState } from 'react';

const CLAMP_MIN = 20;
const CLAMP_MAX = 80;
const STACKED_BREAKPOINT = 1180;

export function useResizableSplit(defaultLeftPercent = 62, defaultTopPercent = 55) {
    const key = 'repoFlow.split.v1';
    const read = (axis: string, fallback: number) => {
        try {
            const n = Number(localStorage.getItem(key + axis));
            return n >= CLAMP_MIN && n <= CLAMP_MAX ? n : fallback;
        } catch { return fallback; }
    };
    const [leftPercent, setLeftPercent] = useState(() => read('left', defaultLeftPercent));
    const [topPercent, setTopPercent] = useState(() => read('top', defaultTopPercent));
    const containerRef = useRef<HTMLElement>(null);
    const dragging = useRef(false);

    const onDividerMouseDown = useCallback((e: React.MouseEvent) => {
        e.preventDefault();
        dragging.current = true;

        const isStacked = window.innerWidth <= STACKED_BREAKPOINT;
        document.body.style.cursor = isStacked ? 'row-resize' : 'col-resize';
        document.body.style.userSelect = 'none';

        let size: number | undefined;
        const onMouseMove = (ev: MouseEvent) => {
            if (!dragging.current || !containerRef.current) {
                return;
            }
            const rect = containerRef.current.getBoundingClientRect();
            if (isStacked) {
                const pct = ((ev.clientY - rect.top) / rect.height) * 100;
                setTopPercent(size = Math.min(CLAMP_MAX, Math.max(CLAMP_MIN, pct)));
            } else {
                const pct = ((ev.clientX - rect.left) / rect.width) * 100;
                setLeftPercent(size = Math.min(CLAMP_MAX, Math.max(CLAMP_MIN, pct)));
            }
        };

        const onMouseUp = () => {
            dragging.current = false;
            try { if (size) localStorage.setItem(key + (isStacked ? 'top' : 'left'), String(size)); } catch { /* Storage unavailable. */ }
            document.body.style.cursor = '';
            document.body.style.userSelect = '';
            document.removeEventListener('mousemove', onMouseMove);
            document.removeEventListener('mouseup', onMouseUp);
        };

        document.addEventListener('mousemove', onMouseMove);
        document.addEventListener('mouseup', onMouseUp);
    }, []);

    return { leftPercent, topPercent, containerRef, onDividerMouseDown };
}
