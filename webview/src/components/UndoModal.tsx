import { useState } from 'react';
import { ViewState } from './ViewState';
import { RepositoryListSkeleton } from './DialogSkeletons';
import { TriangleAlert } from 'lucide-react';
import type { GraphSnapshot, UndoEntry } from '../../../src/core/models';
import { vscode } from '../vscode';
import { RepoDialog } from './RepoDialog';

interface UndoModalProps {
    snapshot: GraphSnapshot;
    entries: UndoEntry[] | undefined;
    listError?: string;
    onRetry: () => void;
    onClose: () => void;
}

export function UndoModal({ snapshot, entries: items, listError, onRetry, onClose }: UndoModalProps) {
    const [filter, setFilter] = useState('');
    const entries = (items ?? []).filter(entry => [entry.message, entry.ref, entry.hash].join(' ').toLowerCase().includes(filter.trim().toLowerCase()));
    return (
        <RepoDialog title="Undo Center" context="Safety" onClose={onClose}>
            <section className="dialog-section">
                <p className="dialog-warning dialog-warning--boxed" role="note">
                    <TriangleAlert aria-hidden="true" />
                    A hard reset can discard uncommitted changes. Choose the reflog point you want to restore.
                </p>
                <input type="search" aria-label="Filter operations" placeholder="Filter by operation, ref or hash…" value={filter} onChange={e => setFilter(e.target.value)} />
                {!items ? (listError ? <ViewState error message={listError} action={onRetry} /> : <RepositoryListSkeleton list="operations" />) : !entries.length && <ViewState message="No recent Git operations found." />}
                <ul>
                    {entries.map((entry) => (
                        <li key={entry.ref} className="undo-entry">
                            <div>
                                <strong>{entry.message}</strong> <small>{new Date(entry.date).toLocaleString('en-US')}</small>
                                <div className="undo-entry__refs"><code>{entry.ref}</code><span className="dialog-tag">{entry.shortHash}</span></div>
                            </div>
                            <button onClick={() => vscode.postMessage({ type: 'historyTool', payload: { tool: 'browse', repoRoot: snapshot.repoRoot, hash: entry.hash } })}>Browse</button>
                            <button
                                type="button"
                                onClick={() => vscode.postMessage({ type: 'undoTo', payload: { repoRoot: snapshot.repoRoot, hash: entry.hash, ref: entry.ref } })}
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
