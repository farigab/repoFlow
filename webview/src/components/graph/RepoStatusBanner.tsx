import { useEffect, useState } from 'react';
import type { WorkingTreeStatus } from '../../../../src/core/models';
import { buildRepoSummary } from '../../../../src/shared/repoSummary';

export type RepoBannerAction = 'bisect' | 'continue' | 'skip' | 'abort' | 'pull' | 'push' | 'push-with-lease' | 'fetch' | 'amend' | 'restore-rebase' | 'manage-rebase-backups';

function formatTimeAgo(isoDate: string): string {
    const seconds = Math.floor((Date.now() - new Date(isoDate).getTime()) / 1000);
    if (seconds < 60) return 'just now';
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes}m ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    return `${days}d ago`;
}

interface RepoStatusBannerProps {
    focusRef?: string;
    onFocusChange: (tool: 'focus' | 'exitFocus') => void;
    status: WorkingTreeStatus;
    onAction: (action: RepoBannerAction) => void;
    onOpenConflictFile: (filePath: string) => void;
    onResolveConflict: (filePath: string) => void;
    rebaseProgress: { completed: number; total: number; commitHash: string; subject: string; phase: 'applying' | 'review' | 'git-paused' | 'complete' } | null;
}

export function RepoStatusBanner({ focusRef, onFocusChange, status, onAction, onOpenConflictFile, onResolveConflict, rebaseProgress }: RepoStatusBannerProps) {
    const [, setClockTick] = useState(0);

    useEffect(() => {
        if (!status.lastFetchAt) {
            return;
        }

        const intervalId = window.setInterval(() => {
            setClockTick((current) => current + 1);
        }, 30_000);

        return () => window.clearInterval(intervalId);
    }, [status.lastFetchAt]);

    const hasSpecialState = Boolean(status.specialState);
    const hasConflicts = status.conflicted.length > 0;

    const variant = hasSpecialState && (
        status.specialState === 'merging' ||
        status.specialState === 'rebasing' ||
        status.specialState === 'cherry-picking' ||
        status.specialState === 'reverting'
    )
        ? 'warning'
        : hasSpecialState
            ? 'info'
            : status.behind > 0
                ? 'behind'
                : status.ahead > 0
                    ? 'ahead'
                    : 'clean';

    const summary = buildRepoSummary(status);
    const iconClass = hasSpecialState
        ? 'codicon-warning'
        : status.behind > 0
            ? 'codicon-arrow-down'
            : status.ahead > 0
                ? 'codicon-arrow-up'
                : 'codicon-check';

    const stepReview = rebaseProgress?.phase === 'review';
    const canContinue = (stepReview || (hasSpecialState && status.specialState !== 'detached' && status.specialState !== 'bisecting' && !hasConflicts))
        && (!rebaseProgress || rebaseProgress.phase === 'review' || rebaseProgress.phase === 'git-paused');
    const canSkip = stepReview || (status.specialState === 'rebasing' && (!rebaseProgress || rebaseProgress.phase === 'git-paused'));
    const canAbort = stepReview || (hasSpecialState && status.specialState !== 'detached');

    return (
        <div className={`repo-status-banner repo-status-banner--${variant}`} role="status" aria-live="polite">
            <div className="repo-status-banner__row">
                <i className={`codicon ${iconClass}`} aria-hidden="true" />
                <span className="repo-status-banner__text" title={summary}>{summary}</span>
                <div className="branch-focus" data-active={!!focusRef}>
                    <button type="button" className="repo-status-banner__btn" aria-label="Focus Mode"
                        title={focusRef ? 'Change focus · ' + focusRef : 'Focus Mode · Follow a branch without checking it out'}
                        onClick={() => onFocusChange('focus')}>
                        <i className="codicon codicon-target" aria-hidden="true" />
                        <span>{focusRef ? focusRef.replace(/^refs\/(heads|remotes)\//, '') : 'Focus'}</span>
                    </button>
                    {focusRef && <button type="button" className="repo-status-banner__btn" title="Exit focus" aria-label="Exit focus"
                        onClick={() => onFocusChange('exitFocus')}><i className="codicon codicon-close" aria-hidden="true" /></button>}
                </div>
                {status.lastFetchAt && (
                    <span className="repo-status-banner__fetch" title={`Last fetch: ${new Date(status.lastFetchAt).toLocaleString()}`}>
                        fetched {formatTimeAgo(status.lastFetchAt)}
                    </span>
                )}
                <div className="repo-status-banner__actions">
                    {status.specialState === 'bisecting' && (
                        <button type="button" className="repo-status-banner__btn repo-status-banner__btn--primary" onClick={() => onAction('bisect')}>
                            <i className="codicon codicon-debug-step-over" aria-hidden="true" /> Git Bisect
                        </button>
                    )}
                    {canContinue && (
                        <button type="button" className="repo-status-banner__btn repo-status-banner__btn--primary" onClick={() => onAction('continue')} title="Continue current operation">
                            <i className="codicon codicon-play" aria-hidden="true" /> Continue
                        </button>
                    )}
                    {status.specialState === 'rebasing' && !hasConflicts && (
                        <button type="button" className="repo-status-banner__btn" onClick={() => onAction('amend')} title="Open the repository terminal and run git commit --amend">
                            <i className="codicon codicon-terminal" aria-hidden="true" /> Amend commit
                        </button>
                    )}
                    {status.rebaseBackups.length > 0 && (
                        <button type="button" className="repo-status-banner__btn repo-status-banner__btn--danger" onClick={() => onAction('restore-rebase')} title={`Choose from ${status.rebaseBackups.length} saved history snapshot${status.rebaseBackups.length === 1 ? '' : 's'}`}>
                            <i className="codicon codicon-history" aria-hidden="true" /> Restore saved history ({status.rebaseBackups.length})
                        </button>
                    )}
                    {status.rebaseBackups.length > 0 && (
                        <button type="button" className="repo-status-banner__btn" onClick={() => onAction('manage-rebase-backups')} title="Delete saved history snapshots you no longer need">
                            <i className="codicon codicon-settings-gear" aria-hidden="true" /> Manage backups
                        </button>
                    )}
                    {canSkip && (
                        <button type="button" className="repo-status-banner__btn" onClick={() => onAction('skip')} title="Skip current commit during rebase">
                            <i className="codicon codicon-debug-step-over" aria-hidden="true" /> Skip
                        </button>
                    )}
                    {canAbort && (
                        <button type="button" className="repo-status-banner__btn repo-status-banner__btn--danger" onClick={() => onAction('abort')} title="Abort current operation">
                            <i className="codicon codicon-stop" aria-hidden="true" /> Abort
                        </button>
                    )}
                    {!hasSpecialState && status.behind > 0 && (
                        <button type="button" className="repo-status-banner__btn repo-status-banner__btn--primary" onClick={() => onAction('pull')} title={`Pull ${status.behind} commit${status.behind > 1 ? 's' : ''} from ${status.upstream ?? 'upstream'}`}>
                            <i className="codicon codicon-arrow-down" aria-hidden="true" /> Pull
                        </button>
                    )}
                    {!hasSpecialState && status.ahead > 0 && (
                        <button type="button" className="repo-status-banner__btn repo-status-banner__btn--primary" onClick={() => onAction('push')} title={`Push ${status.ahead} commit${status.ahead > 1 ? 's' : ''} to ${status.upstream ?? 'upstream'}`}>
                            <i className="codicon codicon-arrow-up" aria-hidden="true" /> Push
                        </button>
                    )}
                    {!hasSpecialState && status.upstream && status.ahead > 0 && (
                        <button type="button" className="repo-status-banner__btn" onClick={() => onAction('push-with-lease')} title="Safely update rewritten remote history if it has not changed since your last fetch">
                            <i className="codicon codicon-shield" aria-hidden="true" /> Force Push (lease)
                        </button>
                    )}
                    <button type="button" className="repo-status-banner__btn repo-status-banner__btn--icon" onClick={() => onAction('fetch')} title="Fetch remote refs" aria-label="Fetch remote refs">
                        <i className="codicon codicon-sync" aria-hidden="true" />
                    </button>
                </div>
            </div>
            {status.specialState === 'rebasing' && !hasConflicts && (!rebaseProgress || rebaseProgress.phase === 'git-paused') && (
                <div className="repo-status-banner__conflicts-label"><i className="codicon codicon-info" aria-hidden="true" /> Rebase paused{status.operationCommit ? ` at ${status.operationCommit.subject || status.operationCommit.hash.slice(0, 8)} (${status.operationCommit.hash.slice(0, 8)})` : ''}. Amend the commit if needed, then select Continue.</div>
            )}
            {rebaseProgress?.phase === 'applying' && (
                <div className="repo-status-banner__conflicts-label"><i className="codicon codicon-loading codicon-modifier-spin" aria-hidden="true" /> Applying {rebaseProgress.completed} of {rebaseProgress.total}: {rebaseProgress.subject || rebaseProgress.commitHash.slice(0, 8)}</div>
            )}
            {rebaseProgress?.phase === 'review' && (
                <div className="repo-status-banner__conflicts-label"><i className="codicon codicon-eye" aria-hidden="true" /> Review commit {rebaseProgress.completed} of {rebaseProgress.total}: {rebaseProgress.subject || rebaseProgress.commitHash.slice(0, 8)}. Continue when ready.</div>
            )}
            {hasConflicts && (
                <div className="repo-status-banner__conflicts">
                    <span className="repo-status-banner__conflicts-label">
                        <i className="codicon codicon-warning" aria-hidden="true" /> {status.conflicted.length} conflict{status.conflicted.length > 1 ? 's' : ''}{status.specialState === 'rebasing' && status.operationCommit ? ` while replaying ${status.operationCommit.subject || status.operationCommit.hash.slice(0, 8)} (${status.operationCommit.hash.slice(0, 8)})` : ''}. Open, resolve, then mark each file resolved:
                    </span>
                    <div className="repo-status-banner__conflicts-list">
                        {status.conflicted.map((f) => (
                            <div key={f.path} className="repo-status-banner__conflict-item">
                                <button type="button" className="repo-status-banner__conflict-file" onClick={() => onOpenConflictFile(f.path)} title={`Open ${f.path}`}>
                                    <i className="codicon codicon-file" aria-hidden="true" /> {f.path}
                                </button>
                                <button type="button" className="repo-status-banner__resolve-btn" onClick={() => onResolveConflict(f.path)} title={`Stage ${f.path} as resolved`}>
                                    <i className="codicon codicon-check" aria-hidden="true" /> Resolved
                                </button>
                            </div>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}
