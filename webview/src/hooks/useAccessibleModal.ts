import { useEffect, useRef, type RefObject } from 'react';

export function useAccessibleModal<T extends HTMLElement>(dialogRef: RefObject<T | null>, onClose: () => void, preferredFocusRef?: RefObject<HTMLElement | null>): void {
    const onCloseRef = useRef(onClose);
    onCloseRef.current = onClose;
    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog) return;
        const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const preferred = preferredFocusRef?.current;
        const focusTarget = (preferred?.matches(':enabled') ? preferred : null)
            ?? dialog.querySelector<HTMLElement>('input:not([disabled]), select:not([disabled]), textarea:not([disabled])')
            ?? dialog.querySelector<HTMLElement>('button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])');
        focusTarget?.focus({ preventScroll: true });

        const onKeyDown = (event: KeyboardEvent) => {
            if (event.target !== document.body && !dialog.contains(event.target as Node)) return;
            if (event.defaultPrevented || event.isComposing) return;
            if (event.key === 'Escape') {
                event.preventDefault();
                onCloseRef.current();
                return;
            }
            if (event.key !== 'Tab') return;
            const focusable = [...dialog.querySelectorAll<HTMLElement>('a[href], summary, button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
                .filter((element) => element.tabIndex >= 0 && element.getAttribute('aria-hidden') !== 'true' && element.checkVisibility());
            if (focusable.length === 0) {
                event.preventDefault();
                dialog.focus();
                return;
            }
            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
                event.preventDefault();
                first.focus();
            }
        };
        document.addEventListener('keydown', onKeyDown);
        return () => {
            document.removeEventListener('keydown', onKeyDown);
            if (previouslyFocused?.isConnected) previouslyFocused.focus();
        };
    }, [dialogRef, preferredFocusRef]);
}
