import { useLayoutEffect, useRef } from 'react';

// Per-Webview only. Bound retained positions even when browsing many commits.
const positions = new Map<string, number>();

export function useScrollMemory(key: string | undefined, screen = false) {
    const ref = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        const view = screen ? document.querySelector<HTMLElement>('main.github-screen') : ref.current;
        if (!view || !key) return;
        const target = positions.get(key) ?? 0;
        let pending = target > 0;
        const restore = () => {
            view.scrollTop = target;
            if (view.scrollTop >= target - 1) {
                pending = false;
                observer.disconnect();
            }
        };
        const observer = new MutationObserver(restore);
        const remember = () => {
            if (pending) return;
            positions.delete(key);
            positions.set(key, view.scrollTop);
            if (positions.size > 64) positions.delete(positions.keys().next().value!);
        };
        const cancel = () => { pending = false; observer.disconnect(); };
        restore();
        if (pending) observer.observe(view, { childList: true, subtree: true });
        const timer = window.setTimeout(cancel, 4000);
        view.addEventListener('scroll', remember, { passive: true });
        view.addEventListener('wheel', cancel, { passive: true });
        view.addEventListener('pointerdown', cancel);
        view.addEventListener('keydown', cancel);
        return () => {
            window.clearTimeout(timer);
            observer.disconnect();
            view.removeEventListener('scroll', remember);
            view.removeEventListener('wheel', cancel);
            view.removeEventListener('pointerdown', cancel);
            view.removeEventListener('keydown', cancel);
        };
    }, [key, screen]);
    return ref;
}
