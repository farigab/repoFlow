import { Pencil } from 'lucide-react';
import { useState } from 'react';
import type { BranchSummary, GraphFilters, GraphSnapshot } from '../../../src/core/models';
import { vscode } from '../vscode';
import { RepoDialog } from './RepoDialog';

const COMMON_HOOKS = ['pre-commit', 'commit-msg', 'pre-push'] as const;
const VALID_HOOK_NAME = /^[a-z0-9][a-z0-9-]*$/i;

interface RepoSettingsModalProps {
    snapshot: GraphSnapshot;
    filters: GraphFilters;
    onChangeFilters: (filters: GraphFilters) => void;
    onClose: () => void;
}

function blurOnEnter(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') event.currentTarget.blur();
}

function groupRemotes(branches: BranchSummary[]): Map<string, BranchSummary[]> {
    const map = new Map<string, BranchSummary[]>();
    for (const branch of branches) {
        if (!branch.remote) {
            continue;
        }
        const remote = branch.shortName.split('/')[0] ?? 'origin';
        if (!map.has(remote)) {
            map.set(remote, []);
        }
        map.get(remote)!.push(branch);
    }
    return map;
}

export function RepoSettingsModal({ snapshot, filters, onChangeFilters, onClose }: RepoSettingsModalProps) {
    const repoName = snapshot.repoRoot.split(/[/\\]/).pop() ?? snapshot.repoRoot;
    const remoteGroups = groupRemotes(snapshot.branches);
    const localBranches = snapshot.branches.filter((b) => !b.remote);

    const [userName, setUserName] = useState(snapshot.repoConfig.userName);
    const [userEmail, setUserEmail] = useState(snapshot.repoConfig.userEmail);
    const [hooksPath, setHooksPath] = useState(snapshot.repoConfig.hooksPath);
    const [customHookName, setCustomHookName] = useState('');
    const [remoteUrls, setRemoteUrls] = useState<Record<string, string>>(
        Object.fromEntries(snapshot.repoConfig.remotes.map((r) => [r.name, r.url]))
    );
    const normalizedHooksPath = hooksPath.trim();
    const displayedHooksPath = normalizedHooksPath || '.git/hooks (default)';
    const existingHooks = snapshot.repoConfig.hookScripts;
    const existingHookSet = new Set(existingHooks);
    const customHooks = existingHooks.filter((hookName) => !COMMON_HOOKS.includes(hookName as typeof COMMON_HOOKS[number]));
    const trimmedCustomHookName = customHookName.trim();
    const customHookNameIsValid = VALID_HOOK_NAME.test(trimmedCustomHookName);

    const hasUnsavedField = userName !== snapshot.repoConfig.userName
        || userEmail !== snapshot.repoConfig.userEmail
        || hooksPath !== snapshot.repoConfig.hooksPath
        || Boolean(trimmedCustomHookName)
        || snapshot.repoConfig.remotes.some((remote) => remoteUrls[remote.name] !== remote.url);

    const saveUserName = () => {
        const trimmed = userName.trim();
        if (trimmed && trimmed !== snapshot.repoConfig.userName) {
            vscode.postMessage({ type: 'setGitUserName', payload: { repoRoot: snapshot.repoRoot, name: trimmed } });
        }
    };

    const saveUserEmail = () => {
        const trimmed = userEmail.trim();
        if (trimmed && trimmed !== snapshot.repoConfig.userEmail) {
            vscode.postMessage({ type: 'setGitUserEmail', payload: { repoRoot: snapshot.repoRoot, email: trimmed } });
        }
    };

    const saveHooksPath = () => {
        const trimmed = normalizedHooksPath;
        const original = snapshot.repoConfig.hooksPath.trim();
        if (trimmed !== original) {
            vscode.postMessage({ type: 'setGitHooksPath', payload: { repoRoot: snapshot.repoRoot, hooksPath: trimmed } });
        }
    };

    const postHooksAction = (message: { type: 'openHooksFolder'; payload: { repoRoot: string; hooksPath: string } } | { type: 'openHookScript'; payload: { repoRoot: string; hooksPath: string; hookName: string } }) => {
        const original = snapshot.repoConfig.hooksPath.trim();
        if (normalizedHooksPath !== original) {
            vscode.postMessage({ type: 'setGitHooksPath', payload: { repoRoot: snapshot.repoRoot, hooksPath: normalizedHooksPath } });
        }
        vscode.postMessage(message);
    };

    const openHookScript = (hookName: string) => {
        postHooksAction({ type: 'openHookScript', payload: { repoRoot: snapshot.repoRoot, hooksPath: normalizedHooksPath, hookName } });
    };

    const submitCustomHook = () => {
        if (!customHookNameIsValid) {
            return;
        }

        openHookScript(trimmedCustomHookName);
        setCustomHookName('');
    };

    const saveRemoteUrl = (remoteName: string) => {
        const url = (remoteUrls[remoteName] ?? '').trim();
        const original = snapshot.repoConfig.remotes.find((r) => r.name === remoteName)?.url ?? '';
        if (url && url !== original) {
            vscode.postMessage({ type: 'setRemoteUrl', payload: { repoRoot: snapshot.repoRoot, remoteName, url } });
        }
    };

    const [page, setPage] = useState('General');
    const [search, setSearch] = useState('');
    const categories = [
        { page: 'General', terms: 'author email name remotes options limit path' },
        { page: 'Branches', terms: 'local upstream tracking' },
        { page: 'Git hooks', terms: 'script pre-commit commit-msg pre-push custom' },
        { page: 'Extension', terms: 'protection protected branches safety checkpoints models copilot auto fetch appearance compact performance notifications github' }
    ];
    const matches = categories.filter(item => (item.page + ' ' + item.terms).toLowerCase().includes(search.trim().toLowerCase()));
    const current = matches.find(item => item.page === page)?.page ?? matches[0]?.page;
    return (
        <RepoDialog className="repo-settings" title="Repository settings" context={repoName} onClose={onClose} dismissOnBackdrop={!hasUnsavedField}>
            <label className="model-search"><i className="codicon codicon-search" />
                <input type="search" value={search} placeholder="Find settings…" aria-label="Find settings" onChange={e => setSearch(e.target.value)} />
            </label>
            <nav className="stash-tabs" aria-label="Repository settings sections">
                {matches.map(({ page: name }) => <button type="button" key={name}
                    aria-pressed={current === name} onClick={event => {
                        setPage(name);
                        event.currentTarget.closest('.repo-dialog__body')?.scrollTo(0, 0);
                    }}>
                    <i className={'codicon codicon-' + ['settings-gear', 'git-branch', 'terminal', 'extensions'][categories.findIndex(item => item.page === name)]} />{name}
                </button>)}
            </nav>
            <div key={current} className="settings-page">
            {!current && <p className="dialog-empty">No matching settings</p>}
            {current === 'Extension' && <section className="config-section">
                <h3>Extension settings</h3>
                <p>Manage branch protection, checkpoints, Copilot models, appearance, auto-fetch and notifications in VS Code.</p>
                <button onClick={() => vscode.postMessage({ type: 'workspaceTool', payload: { tool: 'settings', root: snapshot.repoRoot } })}>Open extension settings</button>
            </section>}
            {current === 'General' && <>
            <section className="config-section">
                <h3>Commit author</h3>
                <div className="config-stack">
                    <input
                        type="text" aria-label="User name" placeholder="Your name" value={userName}
                        onChange={(e) => setUserName(e.target.value)} onBlur={saveUserName} onKeyDown={blurOnEnter}
                    />
                    <input
                        type="email" aria-label="User email" placeholder="you@example.com" value={userEmail}
                        onChange={(e) => setUserEmail(e.target.value)} onBlur={saveUserEmail} onKeyDown={blurOnEnter}
                    />
                </div>
            </section>
            {snapshot.repoConfig.remotes.length > 0 && (
                <section className="config-section">
                    <h3>Remotes</h3>
                    <div>
                        {snapshot.repoConfig.remotes.map((remote) => {
                            const branches = remoteGroups.get(remote.name)?.map((b) => b.shortName.slice(remote.name.length + 1)).join(', ');
                            return (
                                <div key={remote.name}>
                                    <label className="config-remote">
                                        <code>{remote.name}</code>
                                        <input
                                            type="text" className="technical" aria-label={`${remote.name} URL`}
                                            value={remoteUrls[remote.name] ?? remote.url}
                                            onChange={(e) => setRemoteUrls((prev) => ({ ...prev, [remote.name]: e.target.value }))}
                                            onBlur={() => saveRemoteUrl(remote.name)} onKeyDown={blurOnEnter}
                                        />
                                    </label>
                                    {branches && <details className="remote-list"><summary>{remoteGroups.get(remote.name)?.length} remote {remoteGroups.get(remote.name)?.length === 1 ? 'branch' : 'branches'}</summary><small>{branches}</small></details>}
                                </div>
                            );
                        })}
                    </div>
                </section>
            )}
            <details className="config-options">
                <summary>Repository options</summary>
                <div className="config-row"><span>Name</span><strong>{repoName}</strong></div>
                <div className="config-row"><span>Path</span><code>{snapshot.repoRoot}</code></div>
                <div className="config-row">
                    <span>Branches</span>
                    <label className="dialog-choice">
                        <input
                            type="checkbox"
                            checked={filters.includeRemotes}
                            onChange={(e) => onChangeFilters({ ...filters, includeRemotes: e.target.checked })}
                        />
                        Show remote branches
                    </label>
                </div>
                <label className="config-row">
                    <span>Commit limit</span>
                    <input
                        type="number" min={50} max={5000} step={50}
                        value={filters.limit}
                        onChange={(e) => {
                            const limit = e.target.valueAsNumber;
                            if (limit >= 50) onChangeFilters({ ...filters, limit });
                        }}
                    />
                </label>
            </details>
            </>}
            {current === 'Branches' && <>
                {!localBranches.length && <p className="dialog-empty">No local branches</p>}
            {localBranches.length > 0 && (
                <section className="config-section">
                    <h3>Local branches</h3>
                    <ul>
                        {localBranches.map((branch) => (
                            <li key={branch.name} className="branch-row" aria-current={branch.current}>
                                <code>{branch.shortName}</code>
                                {branch.upstream && <code className="branch-row__upstream" title={branch.upstream}>{branch.upstream}</code>}
                            </li>
                        ))}
                    </ul>
                </section>
            )}
            </>}
            {current === 'Git hooks' && <>
            <section className="config-section">
                <h3>Git hooks</h3>
                <div>
                    {COMMON_HOOKS.map((name) => (
                        <div className="config-hook" key={name}>
                            <code>{name}</code>
                            <small>{existingHookSet.has(name) ? 'Created' : 'Not created'}</small>
                            <button type="button" className="icon-action" aria-label={`Open or create ${name}`} onClick={() => openHookScript(name)}>
                                <Pencil aria-hidden="true" />
                            </button>
                        </div>
                    ))}
                    <p className="config-note">Open a hook to edit the script or create a starter script if it doesn’t exist.</p>
                </div>
            </section>
            <section className="config-section">
                <h3><label htmlFor="hook-name">Custom hook</label></h3>
                <div>
                    <div className="config-custom">
                        <input
                            id="hook-name" type="text" className="technical" placeholder="post-merge"
                            value={customHookName} onChange={(e) => setCustomHookName(e.target.value)}
                            onKeyDown={(e) => { if (e.key === 'Enter') submitCustomHook(); }}
                            aria-invalid={Boolean(trimmedCustomHookName && !customHookNameIsValid)}
                        />
                        <button className="text-action" type="button" onClick={submitCustomHook} disabled={!customHookNameIsValid}>
                            Open or create
                        </button>
                    </div>
                    {trimmedCustomHookName && !customHookNameIsValid
                        ? <p className="config-note" role="alert">Start with a letter or number. Use only letters, numbers and hyphens.</p>
                        : <p className="config-note">Use a Git hook name such as <code>pre-rebase</code> or <code>prepare-commit-msg</code>. {!customHooks.length && 'No custom hooks yet.'}</p>}
                    {customHooks.map((name) => (
                        <button key={name} className="text-action" type="button" onClick={() => openHookScript(name)}><code>{name}</code></button>
                    ))}
                </div>
            </section>
                <label className="config-row">
                    <span>Hooks path</span>
                    <input
                        type="text" className="technical" placeholder=".git/hooks"
                        value={hooksPath} onChange={(e) => setHooksPath(e.target.value)}
                        onBlur={saveHooksPath} onKeyDown={blurOnEnter}
                    />
                </label>
                <div className="config-row">
                    <span>Active path</span>
                    <code>{displayedHooksPath}</code>
                </div>
                <div className="config-row">
                    <span>Directory</span>
                    <div className="config-stack">
                        <button
                            type="button"
                            onClick={() => postHooksAction({ type: 'openHooksFolder', payload: { repoRoot: snapshot.repoRoot, hooksPath: normalizedHooksPath } })}
                        >
                            Open hooks folder
                        </button>
                        <small>Git Graph Explorer creates the folder if it doesn’t exist.</small>
                    </div>
                </div>
            </>}
            </div>
        </RepoDialog>
    );
}
