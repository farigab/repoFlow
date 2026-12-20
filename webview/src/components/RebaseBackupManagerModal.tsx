import { useRef, useState } from 'react';
import type { RebaseBackup } from '../../../src/core/models';
import { useAccessibleModal } from '../hooks/useAccessibleModal';

interface RebaseBackupManagerModalProps {
  backups: RebaseBackup[];
  onRestore: (ref: string) => void;
  onDelete: (ref: string) => void;
  onClose: () => void;
}

export function RebaseBackupManagerModal({ backups, onRestore, onDelete, onClose }: RebaseBackupManagerModalProps) {
  const [confirmingRef, setConfirmingRef] = useState<string>();
  const dialogRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  useAccessibleModal(dialogRef, onClose, closeRef);
  return <div className="modal-backdrop rebase-backups-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !confirmingRef) onClose(); }}>
    <section ref={dialogRef} className="rebase-backups" role="dialog" aria-modal="true" aria-labelledby="rebase-backups-title">
      <header><div><span className="modal__eyebrow">Recovery points</span><h2 id="rebase-backups-title">Saved rebase history</h2><p>Git Graph Explorer keeps the 10 newest snapshots. Restoring saves the current history so you can switch back.</p></div><button ref={closeRef} type="button" className="modal__close" onClick={onClose} aria-label="Close"><i className="codicon codicon-close" /></button></header>
      <div className="rebase-backups__list">
        {backups.map((backup) => <article key={backup.ref} className="rebase-backup">
          <div className="rebase-backup__info"><strong title={backup.subject}>{backup.subject}</strong><span><i className="codicon codicon-git-branch" /> {backup.branch} <span aria-hidden="true">·</span> {backup.createdAt ? new Date(backup.createdAt).toLocaleString() : 'date unavailable'}</span><code>{backup.ref.split('/').at(-1)}</code></div>
          {confirmingRef === backup.ref ? <div className="rebase-backup__confirm"><span>Delete this recovery point?</span><button type="button" className="button--ghost" onClick={() => setConfirmingRef(undefined)}>Cancel</button><button type="button" className="rebase-backup__delete" onClick={() => onDelete(backup.ref)}><i className="codicon codicon-trash" /> Delete</button></div> : <div className="rebase-backup__actions"><button type="button" className="button--ghost" onClick={() => onRestore(backup.ref)}><i className="codicon codicon-history" /> Restore</button><button type="button" className="button--ghost" onClick={() => setConfirmingRef(backup.ref)} aria-label={`Delete backup ${backup.subject}`} title="Delete backup"><i className="codicon codicon-trash" /></button></div>}
        </article>)}
        {backups.length === 0 ? <p className="rebase-backups__empty">No saved history snapshots.</p> : null}
      </div>
      <footer><span>Deleting removes Git Graph Explorer’s recovery reference. It cannot be used to restore from this list afterward.</span><button type="button" className="button--ghost" onClick={onClose}>Done</button></footer>
    </section>
  </div>;
}
