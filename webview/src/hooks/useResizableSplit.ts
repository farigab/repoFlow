import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { vscode } from '../vscode';

const min = 20;
const max = 80;
const stackedQuery = '(max-width: 1180px)';
const clamp = (n: number) => Math.max(min, Math.min(max, n));

export function useResizableSplit(defaultLeft = 62, defaultTop = 45) {
    const containerRef = useRef<HTMLElement>(null);
    const [stacked, setStacked] = useState(() => matchMedia(stackedQuery).matches);
    const [sizes, setSizes] = useState(() => {
        const read = (axis: string, fallback: number) => {
            const key = 'repoFlow.split.v1' + axis;
            let n = Number(vscode.getState<Record<string, unknown>>()?.[key]);
            try { if (!Number.isFinite(n)) n = Number(localStorage.getItem(key)); } catch { /* In-memory fallback. */ }
            return n >= min && n <= max ? n : fallback;
        };
        return { left: read('left', defaultLeft), top: read('top', defaultTop) };
    });
    useEffect(() => {
        const media = matchMedia(stackedQuery);
        const update = () => setStacked(media.matches);
        media.addEventListener('change', update);
        return () => media.removeEventListener('change', update);
    }, []);
    const axis = stacked ? 'top' : 'left';
    const value = sizes[axis];
    const reset = () => resize(stacked ? defaultTop : defaultLeft);
    function resize(percent: number) {
        if (!Number.isFinite(percent)) return;
        const next = clamp(Math.round(percent * 10) / 10);
        const key = 'repoFlow.split.v1' + axis;
        setSizes(old => ({ ...old, [axis]: next }));
        vscode.setState({ ...vscode.getState<object>(), [key]: next });
        try { localStorage.setItem(key, String(next)); } catch { /* Webview state still works. */ }
    }
    const drag = useRef<number | null>(null);
    function move(event: PointerEvent<HTMLDivElement>) {
        if (!event.currentTarget.hasPointerCapture(event.pointerId) || !containerRef.current) return;
        const box = containerRef.current.getBoundingClientRect();
        const next = clamp(100 * (stacked ? (event.clientY - box.top) / box.height : (event.clientX - box.left) / box.width));
        drag.current = next;
        containerRef.current.style.setProperty('--layout-' + axis, next + '%');
    }
    const divider = {
        role: 'separator', tabIndex: 0, title: 'Resize panels · Arrow keys to resize · Double-click to reset',
        'aria-label': 'Resize History', 'aria-valuemin': min, 'aria-valuemax': max,
        'aria-valuenow': value, 'aria-valuetext': value + '% History',
        'aria-orientation': stacked ? 'horizontal' as const : 'vertical' as const,
        onDoubleClick: reset,
        onPointerDown(event: PointerEvent<HTMLDivElement>) {
            if (event.button !== 0) return;
            drag.current = null;
            event.currentTarget.setPointerCapture(event.pointerId);
        },
        onPointerMove: move,
        onLostPointerCapture() {
            if (drag.current !== null) resize(drag.current);
            drag.current = null;
        },
        onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
            const step = event.shiftKey ? 10 : 2;
            if (event.key === (stacked ? 'ArrowDown' : 'ArrowRight')) resize(value + step);
            else if (event.key === (stacked ? 'ArrowUp' : 'ArrowLeft')) resize(value - step);
            else if (event.key === 'Home') resize(min);
            else if (event.key === 'End') resize(max);
            else if (event.key === 'Enter') reset();
            else return;
            event.preventDefault();
        }
    };
    return { leftPercent: sizes.left, topPercent: sizes.top, containerRef, divider };
}
