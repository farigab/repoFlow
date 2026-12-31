import { useLayoutEffect, useRef, useState } from 'react';

const overscan = 8;

// Several file groups share one scroll container. Measure the first row to
// follow compact mode and observe sibling groups for collapse/filter changes.
export function useFileWindow(count: number) {
    const list = useRef<HTMLDivElement>(null);
    const [range, setRange] = useState({ start: 0, end: 32, height: 38 });
    const enabled = count > 100;
    useLayoutEffect(() => {
        const element = list.current;
        const viewport = element?.closest('.changes-scroll');
        if (!enabled || !element || !viewport) return;
        let frame = 0;
        const measure = () => {
            const row = element.querySelector('.change-item');
            const height = row?.getBoundingClientRect().height;
            if (!height) return;
            const offset = viewport.getBoundingClientRect().top - element.getBoundingClientRect().top;
            const start = Math.min(count - 1, Math.max(0, Math.floor(offset / height) - overscan));
            const end = Math.min(count, Math.max(start + 1, Math.ceil((offset + viewport.clientHeight) / height) + overscan));
            setRange(old => old.start === start && old.end === end && old.height === height ? old : { start, end, height });
        };
        const schedule = () => {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(measure);
        };
        const observer = new ResizeObserver(schedule);
        observer.observe(viewport);
        for (const group of viewport.children) observer.observe(group);
        const mutations = new MutationObserver(schedule);
        mutations.observe(viewport, { childList: true });
        viewport.addEventListener('scroll', schedule, { passive: true });
        measure();
        return () => {
            cancelAnimationFrame(frame);
            observer.disconnect();
            mutations.disconnect();
            viewport.removeEventListener('scroll', schedule);
        };
    }, [count, enabled]);
    const start = enabled ? Math.min(count - 1, range.start) : 0;
    const end = enabled ? Math.min(count, range.end) : count;
    return { list, start, end, before: start * range.height, after: (count - end) * range.height };
}
