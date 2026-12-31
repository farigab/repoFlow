import { activityKey, rememberDetail, changeAccount, pullActivity } from './components/pullSession';
import { ViewState, useReadError } from './components/ViewState';
import { HistorySkeleton } from './components/HistorySkeleton';
import { FileTheme } from './components/FileIcon';
import { lazy, Suspense, startTransition, useCallback, useDeferredValue, useEffect, useRef, useState } from 'react';
import type { BranchCompareResult, CommitAnalysisMode, CommitAnalysisModelOption, CommitAnalysisResult, CommitDetail, CommitFileChange, CommitSummary, DiffRequest, GraphFilters, GraphSnapshot, StashEntry, UndoEntry, WorkingTreeFile, WorktreeEntry } from '../../src/core/models';
import type { ExtensionToWebviewMessage, GitHubAuth } from '../../src/shared/protocol';
import type { RebasePlanItem } from './components/RebasePlannerModal';
import { BranchCompareModal } from './components/BranchCompareModal';
import { CommitDetails } from './components/CommitDetails';
import { DeleteBranchesModal } from './components/DeleteBranchesModal';
import { GraphCanvas } from './components/GraphCanvas';
import { LocalChangesPanel } from './components/LocalChangesPanel';
import { RepoSettingsModal } from './components/RepoSettingsModal';
import { RebasePlannerModal } from './components/RebasePlannerModal';
import { RebaseReviewModal } from './components/RebaseReviewModal';
import { RebaseBackupManagerModal } from './components/RebaseBackupManagerModal';
import { StashModal } from './components/StashModal';
import { UndoModal } from './components/UndoModal';
import { WorktreeModal } from './components/WorktreeModal';
import { useResizableSplit } from './hooks/useResizableSplit';
import { vscode } from './vscode';

import { PullListSkeleton } from './components/Skeleton';
import './components/github.css';

const GitHubScreen = lazy(() => import('./components/GitHubScreen.js').then(module => ({ default: module.GitHubScreen })));
const CommitAnalysisModelModal = lazy(() => import('./components/CommitAnalysisModelModal.js').then(module => ({ default: module.CommitAnalysisModelModal })));
const SmartCommit = lazy(() => import('./components/SmartCommit.js').then(module => ({ default: module.SmartCommit })));

interface ContextMenuState {
    commit: CommitSummary;
    x: number;
    y: number;
}

type CommitAnalysisViewState =
    | { status: 'idle' }
    | { status: 'loading' }
    | { status: 'success'; result: CommitAnalysisResult }
    | { status: 'error'; message: string };

function getAnalysisKey(commitHash: string, mode: CommitAnalysisMode, modelSelection: string): string {
    return `${commitHash}:${mode}:${modelSelection}`;
}

const DEFAULT_FILTERS: GraphFilters = {
    includeRemotes: true,
    limit: 200
};

function areFiltersEqual(left: GraphFilters, right: GraphFilters): boolean {
    return JSON.stringify(left) === JSON.stringify(right);
}

export function App() {
    const [fileThemeIcons, setFileThemeIcons] = useState<Record<string, string>>({});
    const [snapshot, setSnapshot] = useState<GraphSnapshot | null>(null);
    const [filters, setFilters] = useState<GraphFilters>(DEFAULT_FILTERS);
    const [selectedCommitHash, setSelectedCommitHash] = useState<string>();
    const [selectedCommit, setSelectedCommit] = useState<CommitDetail | null>(null);
    const [busy, setBusy] = useState<{ value: boolean; jobs: { id: number; label: string }[] }>({ value: false, jobs: [] });
    const [notification, setNotification] = useState<{ kind: 'info' | 'error'; message: string } | null>(null);
    const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [githubOpen, setGithubOpen] = useState(false);
    const [syncing, setSyncing] = useState(false);
    const [graphError, setGraphError] = useState('');
    const [activityCount, setActivityCount] = useState(0);
    const [reviewCount, setReviewCount] = useState(0);
    const [githubAuth, setGithubAuth] = useState<GitHubAuth>();
    const [startComposer, setStartComposer] = useState(false);
    const [deleteBranchesOpen, setDeleteBranchesOpen] = useState(false);
    const [listFailure, setListFailure] = useState<{ request: string; message: string }>();
    const [stashOpen, setStashOpen] = useState(false);
    const [stashes, setStashes] = useState<StashEntry[]>();
    const [worktreeOpen, setWorktreeOpen] = useState(false);
    const [branchCompareOpen, setBranchCompareOpen] = useState(false);
    const [undoOpen, setUndoOpen] = useState(false);
    const [worktrees, setWorktrees] = useState<WorktreeEntry[]>();
    const [compareResult, setCompareResult] = useState<BranchCompareResult | null>(null);
    const [rebasePlannerOpen, setRebasePlannerOpen] = useState(false);
    const [rebaseBackupManagerOpen, setRebaseBackupManagerOpen] = useState(false);
    const [rebaseInitialBaseRef, setRebaseInitialBaseRef] = useState<string>();
    const [rebasePlanCommits, setRebasePlanCommits] = useState<CommitSummary[]>([]);
    const [rebasePreviewFiles, setRebasePreviewFiles] = useState<BranchCompareResult['files']>([]);
    const [rebaseMergeCommitCount, setRebaseMergeCommitCount] = useState(0);
    const [rebasePlanBaseRef, setRebasePlanBaseRef] = useState<string>();
    const [rebasePreflight, setRebasePreflight] = useState<{ baseRef: string; planKey: string; conflicts: string[]; conflictCommit?: { hash: string; subject: string }; error?: string } | null>(null);
    const [rebaseProgress, setRebaseProgress] = useState<{ completed: number; total: number; commitHash: string; subject: string; phase: 'applying' | 'review' | 'git-paused' | 'complete' } | null>(null);
    const [rebaseReviewDetail, setRebaseReviewDetail] = useState<CommitDetail | null>(null);
    const [undoEntries, setUndoEntries] = useState<UndoEntry[]>();
    const [worktreeError, setWorktreeError] = useState<{ message: string; path?: string; canForce?: boolean } | null>(null);
    const [isUncommittedSelected, setIsUncommittedSelected] = useState(false);
    const [isCommitDetailsOpen, setIsCommitDetailsOpen] = useState(false);
    const [analysisModelModalOpen, setAnalysisModelModalOpen] = useState(false);
    const [analysisMode, setAnalysisMode] = useState<CommitAnalysisMode>('technical');
    const [analysisModelSelection, setAnalysisModelSelection] = useState('auto');
    const [analysisModelOptions, setAnalysisModelOptions] = useState<CommitAnalysisModelOption[]>([]);
    const [analysisByCommit, setAnalysisByCommit] = useState<Record<string, CommitAnalysisViewState>>({});
    const requestedCommitHashRef = useRef<string | undefined>(undefined);
    const activeRepoRootRef = useRef<string | undefined>(undefined);

    const commitRead = useReadError('selectCommit', snapshot?.repoRoot, selectedCommitHash);
    const reviewRoot = snapshot?.repoRoot;
    useEffect(() => {
        setReviewCount(0);
        if (!githubAuth?.connected || !reviewRoot) return;
        const poll = () => {
            if (!document.hidden) vscode.postMessage({ type: 'pollReviews', payload: { root: reviewRoot } });
        };
        document.addEventListener('visibilitychange', poll);
        poll();
        const timer = window.setInterval(poll, 120000);
        return () => {
            document.removeEventListener('visibilitychange', poll);
            window.clearInterval(timer);
        };
    }, [reviewRoot, githubAuth?.connected, githubAuth?.avatarId]);

    const deferredFilters = {
        ...filters,
        search: useDeferredValue(filters.search),
        author: useDeferredValue(filters.author)
    } satisfies GraphFilters;

    useEffect(() => {
        const handler = (event: MessageEvent<ExtensionToWebviewMessage>) => {
            const message = event.data;

            switch (message.type) {
                case 'preferences':
                    document.body.classList.toggle('rf-compact', message.payload.compact);
                    document.body.dataset.prefetch = String(message.payload.prefetch);
                    return;
                case 'syncing': setSyncing(message.payload); return;
                case 'graphError':
                    setGraphError(message.payload.message);
                    return;
                case 'pullActivity':
                    for (const item of message.payload.activity) {
                        const key = activityKey(message.payload.slug, item.number);
                        rememberDetail(key);
                        const old = pullActivity.get(key);
                        pullActivity.set(key, {
                            number: item.number, requested: item.requested || !!old?.requested,
                            comments: item.comments || !!old?.comments, approval: item.approval || !!old?.approval
                        });
                    }
                    setActivityCount(pullActivity.size);
                    return;
                case 'resumePolling':
                    if (!document.hidden && activeRepoRootRef.current) vscode.postMessage({ type: 'pollReviews', payload: { root: activeRepoRootRef.current } });
                    return;
                case 'reviewCount':
                    if (message.payload.root === activeRepoRootRef.current) setReviewCount(message.payload.count);
                    return;
                case 'githubAuthStatus':
                    vscode.setState({ ...vscode.getState<object>(), pullDrafts: message.payload.drafts ?? {}, draftOwner: message.payload.avatarId });
                    changeAccount(message.payload.avatarId);
                    setActivityCount(pullActivity.size);
                    setGithubAuth(message.payload);
                    return;
                case 'fileIconTheme':
                    setFileThemeIcons(message.payload.icons);
                    return;
                case 'workingTreeChanged':
                    setSnapshot(current => current?.repoRoot === message.payload.repoRoot
                        ? { ...current, localChanges: message.payload.localChanges } : current);
                    return;
                case 'graphSnapshot':
                    setGraphError('');
                    if (activeRepoRootRef.current !== message.payload.repoRoot) {
                        requestedCommitHashRef.current = undefined;
                        setIsUncommittedSelected(false);
                        setIsCommitDetailsOpen(false);
                        setSelectedCommit(null);
                        setSelectedCommitHash(undefined);
                    }
                    activeRepoRootRef.current = message.payload.repoRoot;
                    setSnapshot(message.payload);
                    setFilters(message.payload.filters);
                    return;
                case 'commitDetail':
                    if (!requestedCommitHashRef.current || requestedCommitHashRef.current !== message.payload.hash) {
                        return;
                    }
                    setSelectedCommit(message.payload);
                    setSelectedCommitHash(message.payload.hash);
                    setIsCommitDetailsOpen(true);
                    return;
                case 'commitAnalysis':
                    setAnalysisByCommit((current) => ({
                        ...current,
                        [getAnalysisKey(message.payload.commitHash, message.payload.mode, message.payload.modelSelection)]: { status: 'success', result: message.payload }
                    }));
                    return;
                case 'commitAnalysisError':
                    setAnalysisByCommit((current) => ({
                        ...current,
                        [getAnalysisKey(message.payload.commitHash, message.payload.mode, message.payload.modelSelection)]: { status: 'error', message: message.payload.message }
                    }));
                    return;
                case 'commitModelSelection':
                    setAnalysisModelSelection(message.payload.selection);
                    break;
                case 'commitAnalysisModels':
                    setAnalysisModelSelection(message.payload.selection);
                    setAnalysisModelOptions(message.payload.options);
                    return;
                case 'revealCommit': {
                    setGithubOpen(false);
                    setIsUncommittedSelected(false);
                    const { commitHash } = message.payload;
                    // Prime the guard so the commitDetail message that follows is accepted.
                    requestedCommitHashRef.current = commitHash;
                    setSelectedCommitHash(commitHash);
                    setIsCommitDetailsOpen(true);
                    requestAnimationFrame(() => window.dispatchEvent(new CustomEvent('reveal-history-commit', { detail: commitHash })));
                    return;
                }
                case 'busy':
                    setBusy(message.payload);
                    return;
                case 'notification':
                    setNotification(message.payload);
                    window.setTimeout(() => setNotification(null), 3000);
                    return;
                case 'listFailed':
                    setListFailure(message.payload);
                    return;
                case 'stashList':
                    setStashes(message.payload.entries);
                    return;
                case 'worktreeList':
                    setWorktrees(message.payload.entries);
                    setWorktreeError(null);
                    return;
                case 'worktreeError':
                    setWorktreeError(message.payload);
                    return;
                case 'branchCompareResult':
                    setCompareResult(message.payload);
                    return;
                case 'rebasePlan':
                    setRebasePlanCommits(message.payload.commits);
                    setRebasePreviewFiles(message.payload.previewFiles);
                    setRebaseMergeCommitCount(message.payload.mergeCommitCount);
                    setRebasePlanBaseRef(message.payload.baseRef);
                    return;
                case 'rebasePreflight':
                    if (message.payload.repoRoot === activeRepoRootRef.current) setRebasePreflight(message.payload);
                    return;
                case 'rebaseProgress':
                    if (message.payload.repoRoot === activeRepoRootRef.current) {
                        if (message.payload.phase === 'complete') {
                            setRebaseProgress(null);
                            setRebaseReviewDetail(null);
                        } else {
                            setRebaseProgress(message.payload);
                            if (message.payload.phase !== 'review') setRebaseReviewDetail(null);
                        }
                    }
                    return;
                case 'rebaseReviewDetail':
                    if (message.payload.repoRoot === activeRepoRootRef.current) setRebaseReviewDetail(message.payload.detail);
                    return;
                case 'undoEntries':
                    setUndoEntries(message.payload.entries);
                    return;
                default:
                    return;
            }
        };

        window.addEventListener('message', handler);
        vscode.postMessage({ type: 'checkGitHubAuth' });
        vscode.postMessage({ type: 'ready' });
        return () => window.removeEventListener('message', handler);
    }, []);

    useEffect(() => {
        if (!snapshot || snapshot.cachedPreview || !isUncommittedSelected) return;
        const { staged, unstaged, conflicted } = snapshot.localChanges;
        if (!staged.length && !unstaged.length && !conflicted.length) setIsUncommittedSelected(false);
    }, [snapshot, isUncommittedSelected]);

    useEffect(() => {
        if (!snapshot) {
            return;
        }

        const timeoutId = window.setTimeout(() => {
            if (!areFiltersEqual(snapshot.filters, deferredFilters)) {
                startTransition(() => {
                    vscode.postMessage({ type: 'applyFilters', payload: deferredFilters });
                });
            }
        }, 280);

        return () => window.clearTimeout(timeoutId);
    }, [deferredFilters, snapshot]);

    useEffect(() => {
        const closeMenu = () => setContextMenu(null);
        window.addEventListener('click', closeMenu);
        return () => window.removeEventListener('click', closeMenu);
    }, []);

    useEffect(() => {
        const navigate = (event: KeyboardEvent) => {
            if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key) || !(event.target instanceof HTMLElement)) return;
            const selector = ['.file-card', '.pr-open'].find(item => (event.target as HTMLElement).matches(item));
            if (!selector) return;
            const buttons = Array.from(document.querySelectorAll<HTMLElement>(selector)).filter(item => item.getClientRects().length);
            const index = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
                : buttons.indexOf(event.target) + (event.key === 'ArrowDown' ? 1 : -1);
            event.preventDefault();
            buttons[index]?.focus();
        };
        window.addEventListener('keydown', navigate);
        return () => window.removeEventListener('keydown', navigate);
    }, []);
    const { leftPercent, topPercent, containerRef, divider } = useResizableSplit(62, 45);
    const showSidebar = isUncommittedSelected || isCommitDetailsOpen;

    const handleSelectCommit = useCallback((commit: CommitSummary): void => {
        if (!snapshot) {
            return;
        }

        if (requestedCommitHashRef.current === commit.hash && isCommitDetailsOpen) {
            setIsCommitDetailsOpen(false);
            setSelectedCommit(null);
            setSelectedCommitHash(undefined);
            requestedCommitHashRef.current = undefined;
            return;
        }

        setIsUncommittedSelected(false);
        requestedCommitHashRef.current = commit.hash;
        setSelectedCommitHash(commit.hash);
        setIsCommitDetailsOpen(true);
        vscode.postMessage({
            type: 'selectCommit',
            payload: { repoRoot: snapshot.repoRoot, commitHash: commit.hash }
        });
    }, [snapshot, isCommitDetailsOpen]);

    const handleOpenDiff = useCallback((file: CommitFileChange, detail: CommitDetail): void => {
        if (!snapshot) {
            return;
        }

        const request: DiffRequest = {
            repoRoot: snapshot.repoRoot,
            commitHash: detail.hash,
            parentHash: detail.parentHashes[0],
            filePath: file.path,
            originalPath: file.originalPath
        };

        vscode.postMessage({ type: 'openDiff', payload: request });
    }, [snapshot]);

    const handleAnalyzeCommit = useCallback((detail: CommitDetail, mode: CommitAnalysisMode): void => {
        if (!snapshot) {
            return;
        }

        setAnalysisByCommit((current) => ({
            ...current,
            [getAnalysisKey(detail.hash, mode, analysisModelSelection)]: { status: 'loading' }
        }));

        vscode.postMessage({
            type: 'analyzeCommit',
            payload: { repoRoot: snapshot.repoRoot, commitHash: detail.hash, mode }
        });
    }, [snapshot, analysisModelSelection]);

    const handleChooseAnalysisModel = useCallback((): void => {
        vscode.postMessage({ type: 'listCommitAnalysisModels' });
        setAnalysisModelModalOpen(true);
    }, []);

    const handleSelectAnalysisModel = useCallback((selection: string): void => {
        setAnalysisModelSelection(selection);
        setAnalysisModelModalOpen(false);
        vscode.postMessage({ type: 'setCommitAnalysisModelSelection', payload: { selection } });
    }, []);

    const handleCopyAnalysis = useCallback((result: CommitAnalysisResult): void => {
        vscode.postMessage({ type: 'copyCommitAnalysis', payload: { content: result.content } });
    }, []);

    const handleInsertAnalysisNote = useCallback((detail: CommitDetail, result: CommitAnalysisResult): void => {
        vscode.postMessage({
            type: 'insertCommitAnalysisNote',
            payload: {
                commitHash: detail.hash,
                subject: detail.subject,
                mode: result.mode,
                content: result.content
            }
        });
    }, []);

    const handleSelectUncommitted = useCallback((): void => {
        setIsUncommittedSelected(selected => !selected);
        setIsCommitDetailsOpen(false);
        setSelectedCommit(null);
        requestedCommitHashRef.current = undefined;
        setSelectedCommitHash(undefined);
    }, []);

    const handleStageFile = useCallback((file: WorkingTreeFile): void => {
        if (!snapshot) return;
        vscode.postMessage({ type: 'stageFile', payload: { repoRoot: snapshot.repoRoot, file } });
    }, [snapshot]);

    const handleUnstageFile = useCallback((file: WorkingTreeFile): void => {
        if (!snapshot) return;
        vscode.postMessage({ type: 'unstageFile', payload: { repoRoot: snapshot.repoRoot, file } });
    }, [snapshot]);

    const handleDiscardFile = useCallback((file: WorkingTreeFile): void => {
        if (!snapshot) return;
        vscode.postMessage({ type: 'discardFile', payload: { repoRoot: snapshot.repoRoot, file } });
    }, [snapshot]);

    const handleBulkChange = useCallback((type: 'stageAllFiles' | 'unstageAllFiles' | 'discardAllFiles'): void => {
        if (!snapshot) return;
        vscode.postMessage({ type, payload: { repoRoot: snapshot.repoRoot } });
    }, [snapshot]);

    const [commitRoot, setCommitRoot] = useState('');
    const closeCommit = useCallback(() => setCommitRoot(''), []);
    const handleCommit = () => setCommitRoot(snapshot?.repoRoot ?? '');
    const [compareFrom, setCompareFrom] = useState<{ root: string; hash: string }>();
    const [comparePair, setComparePair] = useState<[string, string]>();

    const handleContextAction = useCallback((action: 'checkout' | 'cherryPick' | 'revert' | 'drop' | 'createBranch' | 'merge' | 'rebase' | 'reset' | 'copyHash' | 'copySubject' | 'openTerminal'): void => {
        if (!snapshot || !contextMenu) {
            return;
        }

        switch (action) {
            case 'createBranch':
                vscode.postMessage({ type: 'createBranchPrompt', payload: { repoRoot: snapshot.repoRoot, fromRef: contextMenu.commit.hash } });
                break;
            case 'checkout':
                vscode.postMessage({ type: 'checkoutCommit', payload: { repoRoot: snapshot.repoRoot, commitHash: contextMenu.commit.hash } });
                break;
            case 'cherryPick':
                vscode.postMessage({ type: 'cherryPick', payload: { repoRoot: snapshot.repoRoot, commitHash: contextMenu.commit.hash } });
                break;
            case 'revert':
                vscode.postMessage({ type: 'revertCommit', payload: { repoRoot: snapshot.repoRoot, commitHash: contextMenu.commit.hash } });
                break;
            case 'drop':
                vscode.postMessage({ type: 'dropCommit', payload: { repoRoot: snapshot.repoRoot, commitHash: contextMenu.commit.hash } });
                break;
            case 'merge':
                vscode.postMessage({ type: 'mergeCommit', payload: { repoRoot: snapshot.repoRoot, commitHash: contextMenu.commit.hash } });
                break;
            case 'rebase':
                setRebasePlanCommits([]);
                setRebaseMergeCommitCount(0);
                setRebasePlanBaseRef(undefined);
                setRebaseInitialBaseRef(contextMenu.commit.hash);
                setRebasePlannerOpen(true);
                break;
            case 'reset':
                vscode.postMessage({ type: 'resetToCommit', payload: { repoRoot: snapshot.repoRoot, commitHash: contextMenu.commit.hash } });
                break;
            case 'copyHash':
                vscode.postMessage({ type: 'copyHash', payload: { hash: contextMenu.commit.hash } });
                break;
            case 'copySubject':
                vscode.postMessage({ type: 'copySubject', payload: { subject: contextMenu.commit.subject } });
                break;
            case 'openTerminal':
                vscode.postMessage({
                    type: 'openInTerminal',
                    payload: { repoRoot: snapshot.repoRoot, commitHash: contextMenu.commit.hash }
                });
                break;
            default:
                break;
        }

        setContextMenu(null);
    }, [snapshot, contextMenu]);

    const handleOpenContextMenu = useCallback((commit: CommitSummary, point: { x: number; y: number }) => {
        setContextMenu({ commit, ...point });
    }, []);

    const handleLoadMore = useCallback((limit: number) => {
        vscode.postMessage({ type: 'loadMore', payload: { limit } });
    }, []);

    const handleBannerAction = useCallback((action: 'bisect' | 'continue' | 'skip' | 'abort' | 'pull' | 'push' | 'push-with-lease' | 'fetch' | 'amend' | 'restore-rebase' | 'manage-rebase-backups') => {
        if (!snapshot) return;
        const repoRoot = snapshot.repoRoot;
        const state = snapshot.localChanges.specialState ?? '';
        if (action === 'bisect') vscode.postMessage({ type: 'workspaceTool', payload: { root: repoRoot, tool: 'bisect' } });
        else if (action === 'continue') vscode.postMessage({ type: 'continueOperation', payload: { repoRoot, state } });
        else if (action === 'skip') vscode.postMessage({ type: 'skipOperation', payload: { repoRoot } });
        else if (action === 'abort') vscode.postMessage({ type: 'abortOperation', payload: { repoRoot, state } });
        else if (action === 'pull') vscode.postMessage({ type: 'pullRepo', payload: { repoRoot } });
        else if (action === 'push') vscode.postMessage({ type: 'pushRepo', payload: { repoRoot } });
        else if (action === 'push-with-lease') vscode.postMessage({ type: 'pushWithLeaseRepo', payload: { repoRoot } });
        else if (action === 'amend') vscode.postMessage({ type: 'openRepoTerminal', payload: { repoRoot } });
        else if (action === 'restore-rebase') vscode.postMessage({ type: 'restoreRebaseBackup', payload: { repoRoot } });
        else if (action === 'manage-rebase-backups') setRebaseBackupManagerOpen(true);
        else if (action === 'fetch') vscode.postMessage({ type: 'fetchRepo', payload: { repoRoot } });
    }, [snapshot]);

    const handleLoadRebaseReview = useCallback(() => {
        if (!snapshot || !rebaseProgress || rebaseProgress.phase !== 'review') return;
        if (rebaseReviewDetail?.hash === rebaseProgress.commitHash) return;
        vscode.postMessage({ type: 'loadRebaseReview', payload: { repoRoot: snapshot.repoRoot, commitHash: rebaseProgress.commitHash } });
    }, [snapshot?.repoRoot, rebaseProgress, rebaseReviewDetail]);

    const handleRebaseReviewAction = useCallback((action: 'continue' | 'skip' | 'abort') => {
        if (!snapshot) return;
        const payload = { repoRoot: snapshot.repoRoot, state: snapshot.localChanges.specialState ?? '' };
        if (action === 'continue') vscode.postMessage({ type: 'continueOperation', payload });
        else if (action === 'skip') vscode.postMessage({ type: 'skipOperation', payload: { repoRoot: snapshot.repoRoot } });
        else vscode.postMessage({ type: 'abortOperation', payload });
    }, [snapshot]);

    const handleOpenConflictFile = useCallback((filePath: string) => {
        if (!snapshot) return;
        vscode.postMessage({ type: 'openFile', payload: { repoRoot: snapshot.repoRoot, filePath } });
    }, [snapshot]);

    const handleResolveConflict = useCallback((filePath: string) => {
        if (!snapshot) return;
        const file = snapshot.localChanges.conflicted.find((candidate) => candidate.path === filePath);
        if (file) vscode.postMessage({ type: 'stageFile', payload: { repoRoot: snapshot.repoRoot, file } });
    }, [snapshot]);

    const handleOpenStashModal = useCallback(() => {
        if (snapshot) {
            setStashes(undefined);
            setListFailure(undefined);
            vscode.postMessage({ type: 'listStashes', payload: { repoRoot: snapshot.repoRoot } });
        }
        setStashOpen(true);
    }, [snapshot]);

    const handleOpenWorktreeModal = useCallback(() => {
        if (snapshot) {
            setWorktrees(undefined);
            setListFailure(undefined);
            vscode.postMessage({ type: 'listWorktrees', payload: { repoRoot: snapshot.repoRoot } });
        }
        setWorktreeOpen(true);
    }, [snapshot]);

    const handleOpenBranchCompareModal = useCallback(() => {
        setCompareResult(null);
        setBranchCompareOpen(true);
    }, []);

    const handleOpenRebasePlanner = useCallback(() => {
        setRebasePlanCommits([]);
        setRebaseMergeCommitCount(0);
        setRebasePlanBaseRef(undefined);
        setRebaseInitialBaseRef(undefined);
        setRebasePlannerOpen(true);
    }, []);

    const handleLoadRebasePlan = useCallback((baseRef: string) => {
        if (!snapshot) return;
        setRebasePlanBaseRef(undefined);
        vscode.postMessage({ type: 'loadRebasePlan', payload: { repoRoot: snapshot.repoRoot, baseRef } });
    }, [snapshot?.repoRoot]);

    const handleStartRebasePlan = useCallback((baseRef: string, plan: RebasePlanItem[]) => {
        if (!snapshot) return;
        setRebaseProgress(null);
        setRebasePlannerOpen(false);
        vscode.postMessage({ type: 'startRebasePlan', payload: { repoRoot: snapshot.repoRoot, baseRef, plan } });
    }, [snapshot]);

    const handlePreflightRebasePlan = useCallback((baseRef: string, plan: RebasePlanItem[]) => {
        if (!snapshot) return;
        setRebasePreflight(null);
        vscode.postMessage({ type: 'preflightRebasePlan', payload: { repoRoot: snapshot.repoRoot, baseRef, plan } });
    }, [snapshot]);

    const handleOpenUndoModal = useCallback(() => {
        if (snapshot) {
            setUndoEntries(undefined);
            setListFailure(undefined);
            vscode.postMessage({ type: 'listUndoEntries', payload: { repoRoot: snapshot.repoRoot } });
        }
        setUndoOpen(true);
    }, [snapshot]);

    const selectedCommitAnalysis = selectedCommit
        ? (analysisByCommit[getAnalysisKey(selectedCommit.hash, analysisMode, analysisModelSelection)] ?? { status: 'idle' })
        : { status: 'idle' } satisfies CommitAnalysisViewState;

    const retryGraph = () => {
        setGraphError('');
        vscode.postMessage({ type: 'ready' });
    };
    const progress = busy.value && (
        <div className="busy-indicator" role="status" aria-live="polite">
            {busy.jobs.map(job => <div key={job.id} className="git-job">
                <i className="codicon codicon-loading codicon-modifier-spin" aria-hidden="true" />
                <span>{job.label}</span>
            </div>)}
        </div>
    );
    if (githubOpen) {
        return <FileTheme.Provider value={fileThemeIcons}><Suspense fallback={<PullListSkeleton label="Loading GitHub" rows={6} />}>
            <GitHubScreen startComposer={startComposer} onRead={() => setActivityCount(pullActivity.size)} activityCount={activityCount} auth={githubAuth} root={snapshot?.repoRoot ?? ''} onBack={() => {
            setGithubOpen(false);
            requestAnimationFrame(() => document.getElementById(startComposer ? 'new-pull-history' : 'github-history')?.focus());
        }} /></Suspense>
            {progress}
            {notification && <div className={`toast toast--${notification.kind}`} role="status">{notification.message}</div>}
        </FileTheme.Provider>;
    }

    if (!snapshot) {
        return (
            <main className="shell">
                {notification?.kind === 'error' && <div role="alert">{notification.message}</div>}
                {graphError ? <ViewState error message={graphError} action={retryGraph} /> : <HistorySkeleton />}
            </main>
        );
    }

    return (
        <main className="shell">
            <section
                className={`layout${showSidebar ? '' : ' layout--details-collapsed'}`}
                ref={containerRef as React.RefObject<HTMLElement>}
                style={{
                    '--layout-left': `${showSidebar ? leftPercent : 100}%`,
                    '--layout-top': `${showSidebar ? topPercent : 100}%`
                } as React.CSSProperties}
            >
                <GraphCanvas
                    snapshot={snapshot}
                    selectedCommitHash={selectedCommitHash}
                    selectedUncommitted={isUncommittedSelected}
                    onSelectCommit={handleSelectCommit}
                    onSelectUncommitted={handleSelectUncommitted}
                    onOpenContextMenu={handleOpenContextMenu}
                    onLoadMore={handleLoadMore}
                    onOpenSettings={() => setSettingsOpen(true)}
                    syncing={syncing} graphError={graphError} onRetry={retryGraph} activityCount={activityCount}
                    reviewCount={reviewCount}
                    githubAccount={githubAuth?.connected ? githubAuth.accountLabel : undefined}
                    onOpenGithub={() => {
                        setStartComposer(false);
                        setGithubOpen(true);
                        vscode.postMessage({ type: 'checkGitHubAuth' });
                    }}
                    onOpenPR={() => {
                        setStartComposer(true);
                        setGithubOpen(true);
                        vscode.postMessage({ type: 'checkGitHubAuth' });
                    }}
                    onOpenDeleteBranches={() => setDeleteBranchesOpen(true)}
                    onOpenStashModal={handleOpenStashModal}
                    onOpenWorktreeModal={handleOpenWorktreeModal}
                    onOpenBranchCompareModal={handleOpenBranchCompareModal}
                    onOpenUndoModal={handleOpenUndoModal}
                    onOpenRebasePlanner={handleOpenRebasePlanner}
                    onBannerAction={handleBannerAction}
                    rebaseProgress={rebaseProgress}
                    onOpenConflictFile={handleOpenConflictFile}
                    onResolveConflict={handleResolveConflict}
                />

                {showSidebar ? <div className="resizer" {...divider} /> : null}
                {showSidebar ? (
                    <aside className="sidebar">
                        {isUncommittedSelected && (snapshot.localChanges.staged.length + snapshot.localChanges.unstaged.length + snapshot.localChanges.conflicted.length) > 0
                            ? <LocalChangesPanel root={snapshot.repoRoot} key={snapshot.repoRoot} icons={fileThemeIcons} onOpen={handleOpenConflictFile}
                                status={snapshot.localChanges}
                                onStage={handleStageFile}
                                onUnstage={handleUnstageFile}
                                onDiscard={handleDiscardFile}
                                onStageAll={() => handleBulkChange('stageAllFiles')}
                                onUnstageAll={() => handleBulkChange('unstageAllFiles')}
                                onDiscardAll={() => handleBulkChange('discardAllFiles')}
                                onCommit={handleCommit}
                            />
                            : commitRead.error && selectedCommitHash && selectedCommit?.hash !== selectedCommitHash
                              ? <ViewState error message={commitRead.error} action={() => {
                                    commitRead.reset();
                                    vscode.postMessage({ type: 'selectCommit', payload: { repoRoot: snapshot.repoRoot, commitHash: selectedCommitHash } });
                                }} />
                            : <CommitDetails
                                fileThemeIcons={fileThemeIcons}
                                detail={selectedCommitHash && selectedCommit?.hash !== selectedCommitHash ? null : selectedCommit}
                                repoRoot={snapshot.repoRoot}
                                analysisMode={analysisMode}
                                analysisModelSelection={analysisModelSelection}
                                analysisModelOptions={analysisModelOptions}
                                analysisState={selectedCommitAnalysis}
                                onChangeAnalysisMode={setAnalysisMode}
                                onChooseAnalysisModel={handleChooseAnalysisModel}
                                onAnalyze={handleAnalyzeCommit}
                                onCopyAnalysis={handleCopyAnalysis}
                                onInsertAnalysisNote={handleInsertAnalysisNote}
                                onOpenDiff={handleOpenDiff}
                                onClose={() => {
                                    setIsCommitDetailsOpen(false);
                                    setSelectedCommitHash(undefined);
                                    setSelectedCommit(null);
                                    requestedCommitHashRef.current = undefined;
                                }}
                            />
                        }
                    </aside>
                ) : null}
            </section>

            {commitRoot === snapshot.repoRoot && <Suspense fallback={<span role="status">Loading commit editor…</span>}><SmartCommit root={commitRoot} count={snapshot.localChanges.staged.length} close={closeCommit} /></Suspense>}
            {contextMenu ? (
                <div className="context-menu" style={{ left: Math.max(0, Math.min(contextMenu.x, window.innerWidth - 320)), top: Math.max(0, Math.min(contextMenu.y, window.innerHeight - 510)) }}>
                    <button onClick={() => { setCompareFrom({ root: snapshot.repoRoot, hash: contextMenu.commit.hash }); setContextMenu(null); }}>Select for comparison</button>
                    {compareFrom?.root === snapshot.repoRoot && compareFrom.hash !== contextMenu.commit.hash && <button onClick={() => {
                        setComparePair([compareFrom.hash, contextMenu.commit.hash]);
                        setCompareResult(null); setBranchCompareOpen(true); setContextMenu(null);
                    }}>Compare with {compareFrom.hash.slice(0, 8)}</button>}
                    <button onClick={() => { vscode.postMessage({ type: 'workspaceTool', payload: { root: snapshot.repoRoot, tool: 'favoriteCommit', hash: contextMenu.commit.hash } }); setContextMenu(null); }}>Toggle favorite</button>
                    <button type="button" onClick={() => {
                        vscode.postMessage({ type: 'historyTool', payload: { repoRoot: snapshot.repoRoot, tool: 'browse', hash: contextMenu.commit.hash } });
                        setContextMenu(null);
                    }}><i className="codicon codicon-history" /> Time Machine</button>
                    <button type="button" onClick={() => handleContextAction('checkout')}>
                        Checkout...
                    </button>
                    <button type="button" onClick={() => handleContextAction('createBranch')}>
                        Create Branch...
                    </button>
                    <div className="context-menu__separator" /><small className="rf-menu-label">Commit actions</small>
                    <button type="button" onClick={() => handleContextAction('cherryPick')}>
                        Cherry-pick Preview…
                    </button>
                    <button type="button" onClick={() => handleContextAction('revert')}>
                        Revert...
                    </button>
                    <button type="button" onClick={() => handleContextAction('drop')}>
                        Drop...
                    </button>
                    <div className="context-menu__separator" /><small className="rf-menu-label">Branch history</small>
                    <button type="button" onClick={() => handleContextAction('merge')}>
                        Preview merge into current branch…
                    </button>
                    <button type="button" onClick={() => handleContextAction('rebase')}>
                        Rebase current branch on this Commit...
                    </button>
                    <button type="button" onClick={() => handleContextAction('reset')}>
                        Reset current branch to this Commit...
                    </button>
                    <div className="context-menu__separator" /><small className="rf-menu-label">Clipboard</small>
                    <button type="button" onClick={() => handleContextAction('copyHash')}>
                        Copy Commit Hash to Clipboard
                    </button>
                    <button type="button" onClick={() => handleContextAction('copySubject')}>
                        Copy Commit Subject to Clipboard
                    </button>
                </div>
            ) : null}

            {progress}
            {notification ? <div className={`toast toast--${notification.kind}`} role={notification.kind === 'error' ? 'alert' : 'status'}>{notification.message}</div> : null}
            {settingsOpen ? (
                <RepoSettingsModal
                    snapshot={snapshot}
                    filters={filters}
                    onChangeFilters={setFilters}
                    onClose={() => setSettingsOpen(false)}
                />
            ) : null}
            {deleteBranchesOpen && snapshot ? (
                <DeleteBranchesModal
                    snapshot={snapshot}
                    onClose={() => setDeleteBranchesOpen(false)}
                />
            ) : null}
            {stashOpen && snapshot ? (
                <StashModal
                    onRetry={handleOpenStashModal}
                    snapshot={snapshot}
                    stashes={stashes}
                    listError={listFailure?.request === 'listStashes' ? listFailure.message : undefined}
                    onClose={() => setStashOpen(false)}
                />
            ) : null}
            {worktreeOpen && snapshot ? (
                <WorktreeModal
                    onRetry={handleOpenWorktreeModal}
                    repoRoot={snapshot.repoRoot}
                    entries={worktrees}
                    listError={listFailure?.request === 'listWorktrees' ? listFailure.message : undefined}
                    branches={snapshot.branches}
                    busy={busy.value}
                    worktreeError={worktreeError}
                    onClose={() => { setWorktreeOpen(false); setWorktreeError(null); }}
                />
            ) : null}
            {branchCompareOpen && snapshot ? (
                <BranchCompareModal pair={comparePair}
                    snapshot={snapshot}
                    result={compareResult}
                    onClose={() => { setBranchCompareOpen(false); setComparePair(undefined); }}
                />
            ) : null}
            {rebasePlannerOpen && snapshot ? (
                <RebasePlannerModal
                    repoRoot={snapshot.repoRoot}
                    branches={snapshot.branches}
                    currentBranch={snapshot.localChanges.currentBranch}
                    upstream={snapshot.localChanges.upstream}
                    initialBaseRef={rebaseInitialBaseRef}
                    commits={rebasePlanCommits}
                    previewFiles={rebasePreviewFiles}
                    mergeCommitCount={rebaseMergeCommitCount}
                    loadedBaseRef={rebasePlanBaseRef}
                    busy={busy.value}
                    hasLocalChanges={Boolean(snapshot.localChanges.specialState) || snapshot.localChanges.staged.length + snapshot.localChanges.unstaged.length + snapshot.localChanges.conflicted.length > 0}
                    onLoad={handleLoadRebasePlan}
                    onStart={handleStartRebasePlan}
                    onOpenFile={handleOpenConflictFile}
                    onOpenDiff={(request) => { if (snapshot) vscode.postMessage({ type: 'openDiff', payload: { repoRoot: snapshot.repoRoot, ...request } }); }}
                    preflightResult={rebasePreflight}
                    onCheckConflicts={handlePreflightRebasePlan}
                    onClose={() => setRebasePlannerOpen(false)}
                />
            ) : null}
            {rebaseProgress?.phase === 'review' && snapshot ? (
                <RebaseReviewModal
                    repoRoot={snapshot.repoRoot}
                    detail={rebaseReviewDetail?.hash === rebaseProgress.commitHash ? rebaseReviewDetail : null}
                    progress={rebaseProgress}
                    onLoad={handleLoadRebaseReview}
                    onContinue={() => handleRebaseReviewAction('continue')}
                    onSkip={() => handleRebaseReviewAction('skip')}
                    onAbort={() => handleRebaseReviewAction('abort')}
                    onOpenDiff={(request) => vscode.postMessage({ type: 'openDiff', payload: { repoRoot: snapshot.repoRoot, ...request } })}
                />
            ) : null}
            {rebaseBackupManagerOpen && snapshot ? (
                <RebaseBackupManagerModal
                    backups={snapshot.localChanges.rebaseBackups}
                    onRestore={(backupRef) => { setRebaseBackupManagerOpen(false); vscode.postMessage({ type: 'restoreRebaseBackup', payload: { repoRoot: snapshot.repoRoot, backupRef } }); }}
                    onDelete={(backupRef) => vscode.postMessage({ type: 'deleteRebaseBackup', payload: { repoRoot: snapshot.repoRoot, backupRef } })}
                    onClose={() => setRebaseBackupManagerOpen(false)}
                />
            ) : null}
            {undoOpen && snapshot ? (
                <UndoModal
                    onRetry={handleOpenUndoModal}
                    snapshot={snapshot}
                    entries={undoEntries}
                    listError={listFailure?.request === 'listUndoEntries' ? listFailure.message : undefined}
                    onClose={() => setUndoOpen(false)}
                />
            ) : null}
            {analysisModelModalOpen ? (
                <Suspense fallback={<span role="status">Loading models…</span>}>
                <CommitAnalysisModelModal
                    currentSelection={analysisModelSelection}
                    options={analysisModelOptions}
                    onSelect={handleSelectAnalysisModel}
                    onClose={() => setAnalysisModelModalOpen(false)}
                /></Suspense>
            ) : null}
        </main>
    );
}
