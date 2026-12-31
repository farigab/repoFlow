import { ViewState } from './ViewState';
import { useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import type { BranchSummary, GraphSnapshot } from '../../../src/core/models';
import { vscode } from '../vscode';
import { RepoDialog } from './RepoDialog';

interface DeleteBranchesModalProps {
    snapshot: GraphSnapshot;
    onClose: () => void;
}

function branchSort(left: BranchSummary, right: BranchSummary): number {
    if (left.current && !right.current) return -1;
    if (!left.current && right.current) return 1;
    return left.shortName.localeCompare(right.shortName);
}

export function DeleteBranchesModal({ snapshot, onClose }: Readonly<DeleteBranchesModalProps>) {
    const localBranches = snapshot.branches
        .filter((b) => !b.remote)
        .sort(branchSort);

    const deletableBranches = localBranches.filter((b) => !b.current);
    const [selectedBranches, setSelectedBranches] = useState<Set<string>>(new Set());
    const [confirming, setConfirming] = useState(false);
    const [query, setQuery] = useState('');
    const visible = deletableBranches.filter(branch => branch.shortName.toLowerCase().includes(query.trim().toLowerCase()));
    const allVisible = visible.length > 0 && visible.every(branch => selectedBranches.has(branch.shortName));
    const toggleBranch = (branchName: string) => {
        const updated = new Set(selectedBranches);
        if (updated.has(branchName)) {
            updated.delete(branchName);
        } else {
            updated.add(branchName);
        }
        setSelectedBranches(updated);
    };

    const selectAll = () => {
        const next = new Set(selectedBranches);
        for (const branch of visible) {
            if (allVisible) next.delete(branch.shortName);
            else next.add(branch.shortName);
        }
        setSelectedBranches(next);
    };

    const handleDelete = () => {
        if (selectedBranches.size === 0) return;

        for (const branchName of selectedBranches) {
            vscode.postMessage({
                type: 'deleteBranch',
                payload: { repoRoot: snapshot.repoRoot, branchName }
            });
        }

        setSelectedBranches(new Set());
        setConfirming(false);
        onClose();
    };

    return (
        <RepoDialog focusInput
            className="branch-manager"
            key={confirming ? 'confirm' : 'select'}
            title={confirming ? 'Confirm deletion' : 'Delete local branches'}
            context={confirming ? 'Destructive action' : 'Branch management'}
            hint={!confirming && 'Remote branches are kept.'}
            onClose={onClose}
            onCancel={confirming ? () => setConfirming(false) : onClose}
            dismissOnBackdrop={selectedBranches.size === 0}
            action={
                <button
                    type="button"
                    className="dialog-danger"
                    disabled={!selectedBranches.size}
                    onClick={confirming ? handleDelete : () => setConfirming(true)}
                >
                    {selectedBranches.size ? 'Delete (' + selectedBranches.size + ')' : 'Delete'}
                </button>
            }
        >
            <section className="dialog-section">
                {!confirming && <div className="branch-tools">
                    <input type="search" aria-label="Filter local branches" placeholder="Filter local branches…" value={query} onChange={e => setQuery(e.target.value)} />
                    <button type="button" title="Find merged or inactive branches and branches without an upstream" onClick={() => {
                        onClose();
                        vscode.postMessage({ type: 'historyTool', payload: { repoRoot: snapshot.repoRoot, tool: 'cleanup' } });
                    }}>
                        <i className="codicon codicon-filter" /> Branch Cleanup
                    </button>
                </div>}
                {confirming ? (
                    <>
                        <p className="dialog-warning" role="alert">
                            <TriangleAlert aria-hidden="true" />
                            Delete the selected local branches? Remote branches will be kept.
                        </p>
                        <ul>{Array.from(selectedBranches, (name) => <li key={name}><code>{name}</code></li>)}</ul>
                    </>
                ) : deletableBranches.length === 0 ? (
                    <ViewState message="No local branches available to delete." />
                ) : (
                    <>
                        <div className="dialog-toolbar">
                            <label className="dialog-choice">
                                <input type="checkbox" disabled={!visible.length} checked={allVisible} onChange={selectAll} />
                                Select all ({visible.length})
                            </label>
                            <small>{selectedBranches.size} selected</small>
                        </div>
                        <ul>
                            {!visible.length && <li>No matching branches</li>}
                            {visible.map((branch) => (
                                <li key={branch.name}>
                                    <label className="branch-row">
                                        <input
                                            type="checkbox"
                                            checked={selectedBranches.has(branch.shortName)}
                                            onChange={() => toggleBranch(branch.shortName)}
                                        />
                                        <i className="codicon codicon-git-branch" /><code>{branch.shortName}</code>
                                        {branch.upstream && <code className="branch-row__upstream" title={branch.upstream}>{branch.upstream}</code>}
                                    </label>
                                </li>
                            ))}
                        </ul>
                    </>
                )}
            </section>
        </RepoDialog>
    );
}
