import { useReadError, ViewState } from './ViewState';
import { ReviewSkeleton } from './DialogSkeletons';
import { useEffect } from 'react';
import { Check, Eye, FileDiff, GitCommitHorizontal, SkipForward, X } from 'lucide-react';
import type { CommitDetail, DiffRequest } from '../../../src/core/models';
import { RepoDialog } from './RepoDialog';

interface RebaseReviewModalProps {
    repoRoot: string;
    detail: CommitDetail | null;
    progress: { completed: number; total: number; commitHash: string; subject: string };
    onLoad: () => void;
    onContinue: () => void;
    onSkip: () => void;
    onAbort: () => void;
    onOpenDiff: (request: Omit<DiffRequest, 'repoRoot'>) => void;
}

export function RebaseReviewModal({ repoRoot, detail, progress, onLoad, onContinue, onSkip, onAbort, onOpenDiff }: RebaseReviewModalProps) {
    useEffect(() => { onLoad(); }, [onLoad, progress.commitHash]);
    const read = useReadError('loadRebaseReview', repoRoot, progress.commitHash);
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
                {!detail ? (read.error ? <ViewState error message={read.error} action={() => { read.reset(); onLoad(); }} /> : <ReviewSkeleton />) : detail.files.length ? <div className="rebase-review__file-list">{detail.files.map((file) => (
                    <button key={`${file.status}:${file.path}`} type="button" className="rebase-review__file" onClick={() => onOpenDiff({ commitHash: detail.hash, parentHash: detail.parentHashes[0], filePath: file.path, originalPath: file.originalPath })}>
                        <i className={`codicon ${getReviewFileIcon(file.path)}`} aria-hidden="true" />
                        <span className={`status-badge status-badge--${file.status.charAt(0).toLowerCase()}`} title={`${file.status} file`}>{file.status}</span>
                        <span className="rebase-review__path">
                            <strong>{file.path.split('/').at(-1)}</strong>
                            <small>{file.originalPath ? `${file.originalPath} → ` : ''}{file.path.includes('/') ? file.path.slice(0, file.path.lastIndexOf('/')) : 'Root'}</small>
                        </span>
                        <span className="rebase-review__counts">
                            {file.additions > 0 && <i className="diff-add">+{file.additions}</i>}
                            {file.deletions > 0 && <i className="diff-del">−{file.deletions}</i>}
                            {file.additions === 0 && file.deletions === 0 && <i className="rebase-review__binary">binary</i>}
                        </span>
                        <span className="rebase-review__open">View diff <FileDiff aria-hidden="true" /></span>
                    </button>
                ))}</div> : <ViewState message="No file changes are available for this commit." />}
            </section>
        </RepoDialog>
    );
}

function getReviewFileIcon(path: string): string {
    const extension = path.split('/').at(-1)?.split('.').at(-1)?.toLowerCase() ?? '';
    if (['ts', 'tsx', 'java', 'class', 'kt', 'kts', 'cs', 'cpp', 'cc', 'h', 'hpp', 'rs', 'go'].includes(extension)) return 'codicon-symbol-class';
    if (['js', 'jsx', 'mjs', 'cjs', 'vue', 'svelte', 'py', 'rb', 'php', 'sh'].includes(extension)) return 'codicon-file-code';
    if (['css', 'scss', 'sass', 'less'].includes(extension)) return 'codicon-symbol-color';
    if (['json', 'jsonc'].includes(extension)) return 'codicon-json';
    if (['html', 'htm', 'xml', 'svg'].includes(extension)) return 'codicon-code';
    if (['md', 'mdx', 'txt', 'rst'].includes(extension)) return 'codicon-file-text';
    if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'ico'].includes(extension)) return 'codicon-file-media';
    return 'codicon-file';
}
