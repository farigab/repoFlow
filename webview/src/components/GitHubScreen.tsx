import { Skeleton } from './Skeleton';
import { useEffect, useRef, useState } from 'react';
import type { ExtensionToWebviewMessage, GitHubAuth, GitHubPage, GitHubRemote, PullState } from '../../../src/shared/protocol';
import { vscode } from '../vscode';
import './github.css';
import { PullDetails, Stats, usePullQuery } from './PullTools';
import { GitHubComposer } from './GitHubComposer';

interface Props { auth?: GitHubAuth; root: string; onBack: () => void }


export function GitHubScreen({ auth, root, onBack }: Props) {
    return <main className="github-screen" lang="en-US">
        <header className="panel__header">
            <button className="gh-back" autoFocus onClick={onBack}><i className="codicon codicon-arrow-left" /> History</button>
            <h1><i className="codicon codicon-github" /> GitHub</h1>
            {auth?.connected && <details className="gh-account" onKeyDown={event => {
                if (event.key === 'Escape') {
                    event.currentTarget.open = false;
                    event.currentTarget.querySelector('summary')?.focus();
                }
            }} onBlur={event => {
                if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
            }}>
                <summary title={`GitHub account · @${auth.accountLabel}`}>
                    <img width="24" height="24" alt="" referrerPolicy="no-referrer" src={`https://avatars.githubusercontent.com/u/${encodeURIComponent(auth.avatarId ?? '')}?s=64`} />
                    <span>@{auth.accountLabel}</span><i className="codicon codicon-chevron-down" />
                </summary>
                <div>
                    <p>Disconnecting clears GitHub data from this extension. To sign out of GitHub in VS Code, use the Accounts menu.</p>
                    <button onClick={() => vscode.postMessage({ type: 'disconnectGitHub' })}><i className="codicon codicon-sign-out" /> Disconnect</button>
                </div>
            </details>}
        </header>
        {!auth || auth.connecting ? <Skeleton label="Connecting to GitHub" variant="pulls" rows={1} /> : auth.connected ?
            <PullList key={auth.avatarId} account={auth.avatarId} root={root} /> :
            <section className="gh-empty">
                <h2>Track your pull requests</h2>
                <p>Connect your GitHub account through VS Code to view open pull requests. The repo scope grants read and write access to private repositories.</p>
                {auth.error && <p role="alert">{auth.error}</p>}
                <button className="gh-primary" onClick={() => vscode.postMessage({ type: 'signInToGitHub' })}>
                    {auth.error ? 'Try again' : 'Connect to GitHub'}
                </button>
            </section>}
    </main>;
}

const filters = ['All', 'Created by me', 'Awaiting my review'];
const date = new Intl.DateTimeFormat('en-US', { dateStyle: 'short', timeStyle: 'short' });

function PullList({ root, account }: { root: string; account?: string }) {
    const [compose, setCompose] = useState<GitHubRemote>();
    const [repositories, setRepositories] = useState<GitHubRemote[]>([]);
    const activeRequest = useRef('');
    const [choice, setChoice] = useState<GitHubRemote>();
    const [data, setData] = useState<GitHubPage>();
    const [refresh, setRefresh] = useState(0);
    const [chunk, setChunk] = useState(1);
    const [page, setPage] = useState(1);
    const [query, setQuery] = useState('');
    const [state, setState] = useState<PullState>('open');
    const [filter, setFilter] = useState(0);
    const [loading, setLoading] = useState(true);
    const selected = data?.selected ?? choice;
    // History refreshes independently. Use its repository only when opening this screen.
    const [initialRoot] = useState(root);
    const requestedRoot = choice?.root ?? initialRoot;
    const requestedRemote = choice?.remote;

    function reload(repo?: GitHubRemote, keepList = false) {
        activeRequest.current = '';
        setChoice(repo);
        if (!keepList) setData(undefined);
        setLoading(true);
        setPage(1);
        setChunk(1);
        setRefresh(value => value + 1);
    }

    useEffect(() => {
        const request = crypto.randomUUID();
        activeRequest.current = request;
        const timeout = window.setTimeout(() => {
            if (activeRequest.current !== request) return;
            activeRequest.current = '';
            setData({ request, repositories: [], pulls: [], more: false, error: 'GitHub took too long to respond. Try again.' });
            setLoading(false);
        }, 30000);
        const listen = ({ data: message }: MessageEvent<ExtensionToWebviewMessage>) => {
            if (activeRequest.current !== request || message.type !== 'githubPage' || message.payload.request !== request) return;
            activeRequest.current = '';
            window.clearTimeout(timeout);
            const next = message.payload;
            if (!next.error || next.repositories.length) setRepositories(next.repositories);
            setData(previous => {
                if (chunk === 1 || !previous || !next.selected) return next;
                if (previous.selected?.slug !== next.selected.slug || previous.selected.remote !== next.selected.remote) {
                    return { ...next, pulls: [], error: 'The remote changed. Refresh the list.' };
                }
                const seen = new Set(previous.pulls.map(pr => pr.number));
                return { ...next, pulls: previous.pulls.concat(next.pulls.filter(pr => !seen.has(pr.number))) };
            });
            setLoading(false);
        };
        window.addEventListener('message', listen);
        vscode.postMessage({ type: 'githubPulls', payload: {
            request, state, root: requestedRoot, remote: requestedRemote, page: chunk
        } });
        return () => {
            window.clearTimeout(timeout);
            window.removeEventListener('message', listen);
        };
    }, [requestedRoot, requestedRemote, chunk, refresh, state]);

    const term = query.trim().toLowerCase();
    const matches = (data?.pulls ?? []).filter(pr =>
        (filter === 0 || (filter === 1 ? pr.mine : pr.review)) &&
        (pr.title.toLowerCase().includes(term) || String(pr.number) === term.replace(/^#/, '')));
    const end = page * 30;
    useEffect(() => {
        if (!loading && data?.more && !data.error && (matches.length < end || ((state !== 'open' || filter !== 0 || !!term) && matches.length === end))) {
            setLoading(true);
            setChunk(value => value + 1);
        }
    }, [loading, data, matches.length, end, filter, term, state]);

    const [opened, setOpened] = useState<number>();
    const visible = matches.slice(end - 30, end);
    const summary = usePullQuery(data?.selected, visible.length ? { action: 'stats', nodes: visible.map(pr => pr.node), version: data!.request } : undefined);
    const stats = summary && 'stats' in summary ? summary.stats : {};
    if (opened && selected) return <PullDetails repo={selected} number={opened} stats={stats[opened]} back={changed => { setOpened(undefined); if (changed) reload(selected); }} />;
    if (compose) return <GitHubComposer account={account} repo={compose} inspect={number => { setCompose(undefined); setOpened(number); }} onClose={created => {
        setCompose(undefined);
        if (created) {
            setState('open');
            setQuery('');
            setFilter(0);
            reload(compose);
        }
    }} />;

    const selectedIndex = repositories.findIndex(repo => repo.root === selected?.root && repo.remote === selected.remote);
    return <>
        <div className="gh-top">
        <h2>Pull requests {data?.selected && !data.error && <small>{data.pulls.length}{data.more && '+'}</small>}</h2>
        <div className="gh-states" role="group" aria-label="Pull request status">
            {([
                ['open', 'Open', 'git-pull-request'],
                ['merged', 'Merged', 'git-merge'],
                ['closed', 'Closed', 'git-pull-request-closed']
            ] as const).map(([value, label, icon]) =>
                <button key={value} aria-pressed={state === value}
                    title={value === 'closed' ? 'Closed without merging' : label}
                    onClick={() => {
                        if (state === value) return;
                        setState(value);
                        setFilter(0);
                        reload(selected);
                    }}>
                    <i aria-hidden="true" className={`codicon codicon-${icon}`} />{label}
                </button>
            )}
        </div>
        {repositories.length > 0 && <label className="gh-repo" title={selected?.root}>
            <i className="codicon codicon-repo" />
            <select aria-label="Repository and remote" value={selectedIndex} onChange={event => {
                setQuery('');
                setFilter(0);
                reload(repositories[Number(event.target.value)]);
            }}>
                {selectedIndex < 0 && <option value={-1} disabled>Select a repository…</option>}
                {repositories.map((repo, i) => <option key={i} value={i}>{repo.slug} · {repo.remote}
                    {repositories.some(other => other !== repo && other.slug === repo.slug && other.remote === repo.remote) && ` · ${repo.root}`}
                </option>)}
            </select>
        </label>}
        <button className="panel__settings-btn" title="Refresh" aria-label="Refresh" disabled={loading} onClick={() => reload(selected, !!data?.selected && !data.error)}>
            <i className={`codicon codicon-refresh${loading ? ' codicon-modifier-spin' : ''}`} />
        </button>
        {data?.selected && <button className="gh-primary" onClick={() => setCompose(data.selected)}>
            <i className="codicon codicon-git-pull-request-create" /> New pull request
        </button>}
        </div>
        {data?.error ? <div role="alert"><p>{data.error}</p><button onClick={() => reload(selected)}>Try again</button></div>
        : !data ? <Skeleton label="Loading pull requests" variant="pulls" rows={6} /> : !data.selected ? <p role="status">Open a repository with a GitHub remote and click Refresh. {repositories.length > 0 && 'Or select a repository above.'}</p>
        : <>
            <div className="gh-filters">
                <div role="group" aria-label="Filter pull requests">
                {filters.slice(0, state === 'open' ? 3 : 2).map((name, index) => <button key={name} aria-pressed={filter === index}
                    onClick={() => { setFilter(index); setPage(1); }}>{name}</button>)}
                </div>
                <label className="gh-search"><i className="codicon codicon-search" />
                <input type="search" aria-label="Search by title or number" placeholder="Search by title or number" value={query}
                    onChange={event => { setQuery(event.target.value); setPage(1); }} />
                </label>
            </div>
            {!loading && !matches.length && <p role="status">{data.pulls.length ? 'No pull requests match these filters.' : 'No ' + state + ' pull requests'}</p>}
            {summary && 'error' in summary && <p role="status">Check and review status unavailable.</p>}
            {visible.map(pr => {
                const link = (copy: boolean) => {
                    vscode.postMessage({ type: 'githubLink', payload: { slug: data.selected!.slug, number: pr.number, copy } });
                };
                return <article key={pr.number}>
                    <i aria-hidden="true" className={pr.state === 'merged' ? 'codicon codicon-git-merge' : pr.state === 'closed' ? 'codicon codicon-git-pull-request-closed' : pr.draft ? 'codicon codicon-git-pull-request-draft' : 'codicon codicon-git-pull-request'} />
                    <div>
                        <h3><button className="pr-open" onClick={() => setOpened(pr.number)}><span>#{pr.number}</span> {pr.title}</button> {pr.draft && <small>Draft</small>}</h3>
                        <div className="gh-meta">
                            <span>@{pr.author}</span>
                            <span className="gh-branches"><code title={pr.head}>{pr.head}</code><i className="codicon codicon-arrow-right" /><code title={pr.base}>{pr.base}</code></span>
                            <Stats value={stats[pr.number]} />
                            <time title="Last updated" dateTime={pr.updated}><i className="codicon codicon-history" />{date.format(new Date(pr.updated))}</time>
                        </div>
                    </div>
                    <button title="Open in browser" aria-label={`Open PR #${pr.number} in browser`} onClick={() => link(false)}><i className="codicon codicon-link-external" /></button>
                    <button title="Copy link" aria-label={`Copy link to PR #${pr.number}`} onClick={() => link(true)}><i className="codicon codicon-copy" /></button>
                </article>;
            })}
            {loading && (chunk > 1 || !matches.length) && <Skeleton label="Loading more pull requests" variant="pulls" rows={2} />}
            {(page > 1 || data.more || matches.length > end) && <nav>
                <button disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
                <span aria-live="polite">Page {page}</span>
                <button disabled={loading || (matches.length <= end && (!data.more || state !== 'open' || !!term || filter !== 0))} onClick={() => setPage(page + 1)}>Next</button>
            </nav>}
        </>}
    </>;
}
