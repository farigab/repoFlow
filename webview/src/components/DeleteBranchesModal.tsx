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
        if (selectedBranches.size === deletableBranches.length) {
            setSelectedBranches(new Set());
            return;
        }
        setSelectedBranches(new Set(deletableBranches.map((b) => b.shortName)));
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
        <RepoDialog
            key={confirming ? 'confirm' : 'select'}
            title={confirming ? 'Confirm deletion' : 'Delete local branches'}
            context={confirming ? 'Destructive action' : `${deletableBranches.length} deletable`}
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
                    Delete ({selectedBranches.size})
                </button>
            }
        >
            <section className="dialog-section">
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
                                <input type="checkbox" checked={selectedBranches.size === deletableBranches.length} onChange={selectAll} />
                                Select all
                            </label>
                            <small>{selectedBranches.size} selected</small>
                        </div>
                        <ul>
                            {deletableBranches.map((branch) => (
                                <li key={branch.name}>
                                    <label className="branch-row">
                                        <input
                                            type="checkbox"
                                            checked={selectedBranches.has(branch.shortName)}
                                            onChange={() => toggleBranch(branch.shortName)}
                                        />
                                        <code>{branch.shortName}</code>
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
