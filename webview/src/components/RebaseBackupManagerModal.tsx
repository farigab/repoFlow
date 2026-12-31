import { ViewState } from './ViewState';
import { useState } from 'react';
import type { RebaseBackup } from '../../../src/core/models';
import { RepoDialog } from './RepoDialog';

interface RebaseBackupManagerModalProps {
  backups: RebaseBackup[];
  onRestore: (ref: string) => void;
  onDelete: (ref: string) => void;
  onClose: () => void;
}

export function RebaseBackupManagerModal({ backups, onRestore, onDelete, onClose }: RebaseBackupManagerModalProps) {
  const [confirmingRef, setConfirmingRef] = useState<string>();
  return <RepoDialog
    className="rebase-backups"
    title="Saved rebase history"
    context="Recovery points"
    description="Git Graph Explorer keeps the 10 newest snapshots. Restoring saves the current history so you can switch back."
    onClose={onClose}
    onCancel={null}
    dismissOnBackdrop={!confirmingRef}
    hint={<small>Deleting removes Git Graph Explorer’s recovery reference. It cannot be used to restore from this list afterward.</small>}
    action={<button type="button" onClick={onClose}>Done</button>}
  >
      <div className="rebase-backups__list">
        {backups.map((backup) => <article key={backup.ref} className="rebase-backup">
          <div className="rebase-backup__info"><strong title={backup.subject}>{backup.subject}</strong><span><i className="codicon codicon-git-branch" /> {backup.branch} <span aria-hidden="true">·</span> {backup.createdAt ? new Date(backup.createdAt).toLocaleString() : 'date unavailable'}</span><code>{backup.ref.split('/').at(-1)}</code></div>
          {confirmingRef === backup.ref ? <div className="rebase-backup__confirm"><span>Delete this recovery point?</span><button type="button" className="button--ghost" onClick={() => setConfirmingRef(undefined)}>Cancel</button><button type="button" className="rebase-backup__delete" onClick={() => onDelete(backup.ref)}><i className="codicon codicon-trash" /> Delete</button></div> : <div className="rebase-backup__actions"><button type="button" className="button--ghost" onClick={() => onRestore(backup.ref)}><i className="codicon codicon-history" /> Restore</button><button type="button" className="button--ghost" onClick={() => setConfirmingRef(backup.ref)} aria-label={`Delete backup ${backup.subject}`} title="Delete backup"><i className="codicon codicon-trash" /></button></div>}
        </article>)}
        {backups.length === 0 ? <ViewState message="No saved history snapshots." /> : null}
      </div>
  </RepoDialog>;
}
