import { useState } from 'react';
import type { BranchSummary, GraphSnapshot } from '../../../src/core/models';
import { vscode } from '../vscode';
import { BranchPair } from './BranchPair';
import { PullDescription } from './PullDescription';
import { RepoDialog } from './RepoDialog';

interface CreatePRModalProps {
    snapshot: GraphSnapshot;
    onClose: () => void;
}

function branchSort(left: BranchSummary, right: BranchSummary): number {
    if (left.current && !right.current) return -1;
    if (!left.current && right.current) return 1;
    return left.shortName.localeCompare(right.shortName);
}

export function CreatePRModal({ snapshot, onClose }: CreatePRModalProps) {
    const localBranches = snapshot.branches.filter((b) => !b.remote).sort(branchSort);
    const currentBranch = snapshot.localChanges.currentBranch ?? localBranches[0]?.shortName ?? '';
    const defaultTargetBranch = localBranches.find((branch) =>
        (branch.shortName === 'main' || branch.shortName === 'master') && branch.shortName !== currentBranch
    )?.shortName
        ?? localBranches.find((branch) => branch.shortName !== currentBranch)?.shortName
        ?? currentBranch;

    const [title, setTitle] = useState('');
    const [sourceBranch, setSourceBranch] = useState(currentBranch);
    const [targetBranch, setTargetBranch] = useState(defaultTargetBranch);
    const [description, setDescription] = useState('');
    const canSubmit = sourceBranch && targetBranch && sourceBranch !== targetBranch;

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!canSubmit) return;
        vscode.postMessage({
            type: 'openPullRequest',
            payload: {
                repoRoot: snapshot.repoRoot,
                sourceBranch,
                targetBranch,
                title: title.trim(),
                description: description.trim()
            }
        });
        onClose();
    };

    return (
        <RepoDialog
            title="Open pull request in browser"
            description="Review and submit the pull request on the repository website."
            context="Repository tools"
            onClose={onClose}
            dismissOnBackdrop={!title.trim() && !description.trim()}
            action={<button type="submit" form="create-pr" className="dialog-primary" disabled={!canSubmit}>Open in browser</button>}
        >
            <form id="create-pr" onSubmit={handleSubmit}>
                <BranchPair
                    branches={localBranches}
                    source={sourceBranch}
                    target={targetBranch}
                    onSourceChange={setSourceBranch}
                    onTargetChange={setTargetBranch}
                />
                <section className="pr-details">
                    <label className="dialog-field">
                        Title
                        <input
                            type="text"
                            value={title}
                            onChange={(e) => setTitle(e.target.value)}
                            placeholder={sourceBranch ? `Merge ${sourceBranch} → ${targetBranch}` : 'Pull request title'}
                        />
                    </label>
                    <PullDescription repoRoot={snapshot.repoRoot} description={description} setDescription={setDescription} />
                </section>
            </form>
        </RepoDialog>
    );
}
