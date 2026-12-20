import { useRef } from 'react';
import type { GraphSnapshot, UndoEntry } from '../../../src/core/models';
import { vscode } from '../vscode';
import { useAccessibleModal } from '../hooks/useAccessibleModal';

interface UndoModalProps {
  snapshot: GraphSnapshot;
  entries: UndoEntry[];
  onClose: () => void;
}

export function UndoModal({ snapshot, entries, onClose }: UndoModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  useAccessibleModal(dialogRef, onClose, closeRef);
  const handleBackdropClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget) {
      onClose();
    }
  };

  return (
    <div className="modal-backdrop" onClick={handleBackdropClick}>
      <div ref={dialogRef} className="modal undo-modal" role="dialog" aria-modal="true" aria-label="Undo Last Operation">
        <header className="modal__header modal__header--hero">
          <div className="modal__title-group">
            <span className="modal__eyebrow">Safety</span>
            <h2>Undo Last Operation</h2>
          </div>
          <button ref={closeRef} type="button" className="modal__close" onClick={onClose} aria-label="Close">
            <i className="codicon codicon-close" aria-hidden="true" />
          </button>
        </header>
        <div className="modal__body">
          <div className="modal-inline-warning" role="note"><i className="codicon codicon-warning" aria-hidden="true" /><span>Undoing resets the branch and can discard uncommitted changes. Choose the reflog point to restore.</span></div>
          <div className="compare-list undo-list">
            {entries.length === 0 ? <div className="modal-empty"><i className="codicon codicon-history" aria-hidden="true" /><span>No recent Git operation was found.</span><p>New branch changes will appear here.</p></div> : entries.map((entry) => (
              <div key={entry.ref} className="undo-entry">
                <div className="undo-entry__info">
                  <strong title={entry.message}>{entry.message}</strong>
                  <span><code>{entry.ref}</code><code>{entry.shortHash}</code></span>
                </div>
                <button
                  type="button"
                  onClick={() => vscode.postMessage({ type: 'undoTo', payload: { repoRoot: snapshot.repoRoot, ref: entry.ref } })}
                >
                  Undo to here
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
