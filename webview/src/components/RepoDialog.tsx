import { useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { useAccessibleModal } from '../hooks/useAccessibleModal';

interface RepoDialogProps {
    title: string;
    description?: string;
    context: ReactNode;
    children: ReactNode;
    onClose: () => void;
    className?: string;
    action?: ReactNode;
    hint?: ReactNode;
    onCancel?: (() => void) | null;
    dismissOnBackdrop?: boolean;
    busy?: boolean;
    showClose?: boolean;
    focusInput?: boolean;
}

export function RepoDialog({
    title, description, context, children, onClose, className = '', action, hint,
    onCancel = onClose, dismissOnBackdrop = true, busy = false, showClose = true, focusInput = false
}: RepoDialogProps) {
    const id = useId();
    const dialogRef = useRef<HTMLDivElement>(null);
    const closeRef = useRef<HTMLButtonElement>(null);
    useAccessibleModal(dialogRef, () => { if (!busy) onClose(); }, focusInput ? undefined : closeRef);

    return (
        <div className="repo-overlay" onClick={(event) => {
            if (event.target === event.currentTarget && dismissOnBackdrop && !busy) onClose();
        }}>
            <div ref={dialogRef} className={`repo-dialog ${className}`} role="dialog" aria-modal="true" aria-labelledby={id}>
                <header className="repo-dialog__header">
                    <div>
                        <div className="dialog-caption">{context}</div>
                        <h2 id={id}>{title}</h2>
                        {description && <p>{description}</p>}
                    </div>
                    {showClose && <button ref={closeRef} className="icon-action" type="button" aria-label="Close" onClick={onClose} disabled={busy}>
                        <X aria-hidden="true" />
                    </button>}
                </header>
                <div className="repo-dialog__body">{children}</div>
                {action && (
                    <footer className="repo-dialog__footer">
                        {hint}
                        <div className="dialog-actions">
                            {onCancel && <button type="button" onClick={onCancel} disabled={busy}>Cancel</button>}
                            {action}
                        </div>
                    </footer>
                )}
            </div>
        </div>
    );
}
