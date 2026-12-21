import { useEffect } from 'react';
import { Check, Eye, FileDiff, GitCommitHorizontal, LoaderCircle, SkipForward, X } from 'lucide-react';
import type { CommitDetail, DiffRequest } from '../../../src/core/models';
import { RepoDialog } from './RepoDialog';

interface RebaseReviewModalProps {
    detail: CommitDetail | null;
    progress: { completed: number; total: number; commitHash: string; subject: string };
    onLoad: () => void;
    onContinue: () => void;
    onSkip: () => void;
    onAbort: () => void;
    onOpenDiff: (request: Omit<DiffRequest, 'repoRoot'>) => void;
}

export function RebaseReviewModal({ detail, progress, onLoad, onContinue, onSkip, onAbort, onOpenDiff }: RebaseReviewModalProps) {
    useEffect(() => { onLoad(); }, [onLoad, progress.commitHash]);
    const shownSubject = detail?.subject || progress.subject || progress.commitHash.slice(0, 8);
    return (
        <RepoDialog
            className="rebase-review"
            title="Review rebased commit"
            context={<><GitCommitHorizontal aria-hidden="true" /> Rebase · commit {progress.completed} of {progress.total}</>}
            description="Inspect what changed before this commit is written into the rebased history."
            onClose={() => undefined}
            showClose={false}
            onCancel={null}
            dismissOnBackdrop={false}
            action={<>
                <button type="button" className="dialog-danger" onClick={onAbort}><X aria-hidden="true" /> Abort rebase</button>
                <button type="button" onClick={onSkip}><SkipForward aria-hidden="true" /> Skip commit</button>
                <button type="button" className="dialog-primary" onClick={onContinue}><Check aria-hidden="true" /> Continue rebase</button>
            </>}
        >
            <div className="rebase-review__progress" aria-label={`Commit ${progress.completed} of ${progress.total}`}>
                <div><span style={{ width: `${progress.total ? (progress.completed / progress.total) * 100 : 0}%` }} /></div>
                <small>{progress.completed} / {progress.total} commits reviewed</small>
            </div>
            <section className="rebase-review__commit">
                <span className="rebase-review__eyebrow"><Eye aria-hidden="true" /> Current commit</span>
                <h3>{shownSubject}</h3>
                <code>{detail?.hash ?? progress.commitHash}</code>
                {detail && <p>By {detail.authorName} · {detail.stats.filesChanged} {detail.stats.filesChanged === 1 ? 'file' : 'files'} · <span className="diff-add">+{detail.stats.additions}</span> <span className="diff-del">−{detail.stats.deletions}</span></p>}
            </section>
            <section className="rebase-review__files">
                <h3>Changed files</h3>
                {!detail ? <div className="rebase-review__loading"><LoaderCircle aria-hidden="true" /> Loading commit changes…</div> : detail.files.length ? detail.files.map((file) => (
                    <button key={`${file.status}:${file.path}`} type="button" className="rebase-review__file" onClick={() => onOpenDiff({ commitHash: detail.hash, parentHash: detail.parentHashes[0], filePath: file.path, originalPath: file.originalPath })}>
                        <span><FileDiff aria-hidden="true" /><strong>{file.path}</strong><small>{file.status}</small></span>
                        <span className="rebase-review__counts"><i className="diff-add">+{file.additions}</i><i className="diff-del">−{file.deletions}</i></span>
                    </button>
                )) : <p className="rebase-review__empty">No file changes are available for this commit.</p>}
            </section>
        </RepoDialog>
    );
}
