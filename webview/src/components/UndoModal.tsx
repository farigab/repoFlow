import { TriangleAlert } from 'lucide-react';
import type { GraphSnapshot, UndoEntry } from '../../../src/core/models';
import { vscode } from '../vscode';
import { RepoDialog } from './RepoDialog';

interface UndoModalProps {
    snapshot: GraphSnapshot;
    entries: UndoEntry[];
    onClose: () => void;
}

export function UndoModal({ snapshot, entries, onClose }: UndoModalProps) {
    return (
        <RepoDialog title="Undo last operation" context="Safety" onClose={onClose}>
            <section className="dialog-section">
                <p className="dialog-warning dialog-warning--boxed" role="note">
                    <TriangleAlert aria-hidden="true" />
                    A hard reset can discard uncommitted changes. Choose the reflog point you want to restore.
                </p>
                {entries.length === 0 && <p className="dialog-empty">No recent Git operations found.</p>}
                <ul>
                    {entries.map((entry) => (
                        <li key={entry.ref} className="undo-entry">
                            <div>
                                <strong>{entry.message}</strong>
                                <div className="undo-entry__refs"><code>{entry.ref}</code><span className="dialog-tag">{entry.shortHash}</span></div>
                            </div>
                            <button
                                type="button"
                                onClick={() => vscode.postMessage({ type: 'undoTo', payload: { repoRoot: snapshot.repoRoot, ref: entry.ref } })}
                            >
                                Undo to here
                            </button>
                        </li>
                    ))}
                </ul>
            </section>
        </RepoDialog>
    );
}
