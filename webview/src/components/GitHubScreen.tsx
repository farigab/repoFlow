import { useScrollMemory } from '../hooks/useScrollMemory';
import { listPreferences } from './pullSession';
import { MarkdownPreview } from './MarkdownPreview';
import type { HubPage, PullAction, SavedSearch } from '../../../src/shared/protocol';
import { recentDetail, rememberDetail, activityKey, cachedPage, forgetStats, recentStats, rememberStats, favorites, pullActivity, rememberPage, saveFavorites } from './pullSession';
import { ViewState } from './ViewState';
import { PullListSkeleton } from './Skeleton';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ExtensionToWebviewMessage, GitHubAuth, GitHubPage, GitHubRemote, PullStats, PullState } from '../../../src/shared/protocol';
import { vscode } from '../vscode';
import { PullDetails, Stats, usePullQuery } from './PullTools';
import { GitHubComposer } from './GitHubComposer';

interface Props { startComposer?: boolean; activityCount: number; onRead: () => void; auth?: GitHubAuth; root: string; onBack: () => void }


export function GitHubScreen({ startComposer, auth, root, onBack, onRead, activityCount }: Props) {
    return <main className="github-screen" lang="en-US">
        <header className="panel__header">
            <button className="gh-back" autoFocus onClick={onBack}><i className="codicon codicon-arrow-left" /> History</button>
            <h1><i className="codicon codicon-github" /> GitHub</h1>
            {activityCount > 0 && auth?.connected && <button className="gh-activity" title="Mark all pull request activity as read"
                onClick={() => { pullActivity.clear(); onRead(); }}><i className="codicon codicon-bell-dot" /> {activityCount} new · Mark read</button>}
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
        {!auth || auth.connecting ? <PullListSkeleton label="Connecting to GitHub" rows={1} /> : auth.connected ?
            <PullList startComposer={startComposer} onRead={onRead} key={auth.avatarId} account={auth.avatarId} root={root} /> :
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

function PullList({ root, account, onRead, startComposer }: { startComposer?: boolean; onRead: () => void; root: string; account?: string }) {
    const [preferences] = useState(() => listPreferences.get(root));
    const direct = useRef(!!startComposer);
    const [initial] = useState(() => startComposer ? undefined : cachedPage(root, preferences?.state ?? 'open'));
    const skipRequest = useRef(!startComposer && !!cachedPage(root, preferences?.state ?? 'open', undefined, true));
    const [pins, setPins] = useState(() => favorites(account));
    const [refreshError, setRefreshError] = useState('');
    const recover = useRef(false);
    const attempts = useRef(0);
    const [statsRevision, setStatsRevision] = useState(0);
    const returnTo = useRef<{ top: number; number?: number } | undefined>(undefined);
    const list = useRef<HTMLDivElement>(null);
    const [compose, setCompose] = useState<GitHubRemote>();
    const [repositories, setRepositories] = useState<GitHubRemote[]>(initial?.repositories ?? []);
    const activeRequest = useRef('');
    const [choice, setChoice] = useState<GitHubRemote>();
    const [data, setData] = useState<GitHubPage | undefined>(initial);
    const [refresh, setRefresh] = useState(0);
    const [chunk, setChunk] = useState(1);
    const [page, setPage] = useState(preferences?.page ?? 1);
    const [query, setQuery] = useState(preferences?.query ?? '');
    const [settledQuery, setSettledQuery] = useState(preferences?.query ?? '');
    useEffect(() => {
        const timer = window.setTimeout(() => setSettledQuery(query), 350);
        return () => window.clearTimeout(timer);
    }, [query]);
    const [state, setState] = useState<PullState>(preferences?.state ?? 'open');
    const [filter, setFilter] = useState(preferences?.filter ?? 0);
    useEffect(() => { listPreferences.set(initialRoot, { query, state, filter, page }); }, [query, state, filter, page]);
    const [loading, setLoading] = useState(!skipRequest.current);
    const selected = data?.selected ?? choice;
    // History refreshes independently. Use its repository only when opening this screen.
    const [initialRoot] = useState(root);
    const requestedRoot = choice?.root ?? initialRoot;
    const requestedRemote = choice?.remote;

    function reload(repo?: GitHubRemote, keepList = false, nextState = state, preservePage = false) {
        activeRequest.current = '';
        attempts.current = 0;
        recover.current = false;
        setRefreshError('');
        setChoice(repo);
        if (!keepList) setData(cachedPage(initialRoot, nextState, repo));
        skipRequest.current = !keepList && !direct.current && !refreshError && !!cachedPage(initialRoot, nextState, repo, true);
        setLoading(!skipRequest.current);
        if (!preservePage) setPage(1);
        setChunk(1);
        setRefresh(value => value + 1);
    }

    useEffect(() => {
        if (chunk === 1 && skipRequest.current) return;
        const resolveOnly = direct.current;
        const request = crypto.randomUUID();
        activeRequest.current = request;
        const timeout = window.setTimeout(() => {
            if (activeRequest.current !== request) return;
            activeRequest.current = '';
            vscode.postMessage({ type: 'cancelGitHubRead', payload: { request } });
            recover.current = true;
            setRefreshError('GitHub took too long to respond.');
            setLoading(false);
        }, 30000);
        const listen = ({ data: message }: MessageEvent<ExtensionToWebviewMessage>) => {
            if (activeRequest.current !== request || message.type !== 'githubPage' || message.payload.request !== request) return;
            activeRequest.current = '';
            window.clearTimeout(timeout);
            const next = message.payload;
            if (next.error && next.transient) {
                recover.current = !next.limited;
                setRefreshError(next.error);
                setLoading(false);
                return;
            }
            recover.current = false;
            attempts.current = 0;
            setRefreshError('');
            if (resolveOnly && next.selected && !next.error) {
                setData(next);
                setRepositories(next.repositories);
                setCompose(next.selected);
                setLoading(false);
                return;
            }
            if (!resolveOnly && chunk === 1) rememberPage(next, state, requestedRoot, requestedRemote);
            if (!next.error || next.repositories.length) setRepositories(next.repositories);
            setData(previous => {
                if (chunk === 1 || !previous || !next.selected) return next;
                if (previous.selected?.slug !== next.selected.slug || previous.selected.remote !== next.selected.remote || previous.selected.root !== next.selected.root) {
                    return { ...next, pulls: [], error: 'The remote changed. Refresh the list.' };
                }
                const seen = new Set(previous.pulls.map(pr => pr.number));
                return { ...next, pulls: previous.pulls.concat(next.pulls.filter(pr => !seen.has(pr.number))) };
            });
            setLoading(false);
        };
        window.addEventListener('message', listen);
        vscode.postMessage({ type: 'githubPulls', payload: {
            request, state, resolveOnly, pins: favorites(account), root: requestedRoot, remote: requestedRemote, page: chunk
        } });
        return () => {
            window.clearTimeout(timeout);
            window.removeEventListener('message', listen);
            vscode.postMessage({ type: 'cancelGitHubRead', payload: { request } });
        };
    }, [requestedRoot, requestedRemote, chunk, refresh, state]);

    useEffect(() => {
        if (!refreshError || loading || !recover.current) return;
        const retry = () => {
            if (!navigator.onLine || document.hidden || activeRequest.current || !recover.current) return;
            recover.current = false;
            attempts.current++;
            skipRequest.current = false;
            setLoading(true);
            setRefresh(value => value + 1);
        };
        const delay = [3000, 10000, 30000][attempts.current];
        const timer = delay && window.setTimeout(retry, delay);
        window.addEventListener('online', retry);
        document.addEventListener('visibilitychange', retry);
        return () => {
            window.clearTimeout(timer);
            window.removeEventListener('online', retry);
            document.removeEventListener('visibilitychange', retry);
        };
    }, [refreshError, loading, refresh]);

    const typing = query !== settledQuery;
    const term = query.trim().toLowerCase();
    const pinned = new Set(pins[selected?.slug ?? ''] ?? []);
    const matches = (data?.pulls ?? []).filter(pr =>
        (filter === 0 || (filter === 1 ? pr.mine : pr.review)) &&
        (pr.title.toLowerCase().includes(term) || String(pr.number) === term.replace(/^#/, ''))).sort((a, b) => Number(pinned.has(b.number)) - Number(pinned.has(a.number)) || b.updated.localeCompare(a.updated));
    const end = page * 30;
    const searching = !!term || filter !== 0;
    const loadNext = () => {
        setLoading(true);
        setChunk(value => value + 1);
    };
    useEffect(() => {
        if (typing || loading || refreshError || !data?.more || data.error || matches.length > end) return;
        if (searching && chunk > 1) return;
        if (matches.length < end || state !== 'open' || searching) loadNext();
    }, [loading, refreshError, data, matches.length, end, searching, typing, state, chunk]);

    useEffect(() => {
        if (!loading && data && !data.more && !data.error && page > 1 && matches.length <= end - 30) {
            setPage(Math.max(1, Math.ceil(matches.length / 30)));
        }
    }, [data, loading, page, end, matches.length]);
    const [hub, setHub] = useState<HubPage>();
    const [offset, setOffset] = useState(1);
    const [revision, setRevision] = useState(0);
    const [notice, setNotice] = useState('');
    const [pending, setPending] = useState('');
    const hubResult = usePullQuery(selected, hub ? { action: 'hub', page: hub, offset, version: revision } : undefined);
    function runTask(task: Extract<PullAction, { action: 'hubTask' }>['task'], id = 0, search?: SavedSearch) {
        if (!selected || pending) return;
        const request = crypto.randomUUID();
        setPending(request);
        setNotice('');
        vscode.postMessage({ type: 'githubCompose', payload: { repo: selected, request, input: { action: 'hubTask', task, id, search } } });
    }
    useEffect(() => {
        if (!pending) return;
        const receive = ({ data }: MessageEvent<ExtensionToWebviewMessage>) => {
            if (data.type !== 'githubComposeResult' || data.payload.request !== pending) return;
            setPending('');
            const result = data.payload.result;
            if ('savedSearch' in result) {
                setFilter(result.savedSearch.filter);
                setQuery(result.savedSearch.query);
                setState(result.savedSearch.state);
                reload(selected, false, result.savedSearch.state);
            } else if ('error' in result) setNotice(result.error);
            else if ('completed' in result) {
                setNotice(result.completed);
                if (hub && result.completed) setRevision(v => v + 1);
            }
        };
        window.addEventListener('message', receive);
        return () => window.removeEventListener('message', receive);
    }, [pending, selected, hub]);
    const [dashboard, setDashboard] = useState(false);
    const [hover, setHover] = useState<number>();
    const timer = useRef<number | undefined>(undefined);
    const stop = () => { window.clearTimeout(timer.current); setHover(undefined); };
    useEffect(() => {
        setHover(undefined);
        return () => window.clearTimeout(timer.current);
    }, [selected?.slug, dashboard, hub]);
    const prefetched = usePullQuery(selected, hover ? { action: 'details', number: hover, version: 0 } : undefined);
    useEffect(() => {
        if (selected && hover && prefetched && 'details' in prefetched) rememberDetail(activityKey(selected.slug, hover), prefetched);
    }, [hover, prefetched, selected]);
    const [opened, setOpened] = useState<number>();
    useScrollMemory(opened ? undefined : JSON.stringify(['github', account, selected?.slug ?? initialRoot,
        compose ? 'compose' : dashboard ? 'dashboard' : hub ?? 'list', state, filter, query, page, offset]), true);
    function rememberPosition(number?: number) {
        returnTo.current = { top: list.current?.closest('main')?.scrollTop ?? 0, number };
    }
    useLayoutEffect(() => {
        const view = list.current?.closest('main');
        const target = returnTo.current;
        if (!view || !target || opened || compose) return;
        view.scrollTop = target.top;
        if (loading || (data?.more && matches.length < end)) return;
        list.current?.parentElement?.querySelector<HTMLButtonElement>('[data-pull="' + target.number + '"]')?.focus({ preventScroll: true });
        returnTo.current = undefined;
    }, [opened, compose, loading, page, data?.more, matches.length, end]);
    const visible = matches.slice(end - 30, end);
    const missing = visible.filter(pr => !recentStats(pr.node));
    const summary = usePullQuery(data?.selected, !typing && !refreshError && !opened && !compose && !hub && !dashboard && missing.length ? {
        action: 'stats', nodes: missing.map(pr => pr.node).sort(), version: data!.request + statsRevision
    } : undefined);
    const stats: Record<number, PullStats> = {};
    for (const pr of visible) {
        const value = recentStats(pr.node) ?? (summary && 'stats' in summary ? summary.stats[pr.number] : undefined);
        if (value) stats[pr.number] = value;
    }
    useLayoutEffect(() => {
        if (!summary || !('stats' in summary)) return;
        for (const pr of data?.pulls ?? []) {
            const value = summary.stats[pr.number];
            if (value) rememberStats(pr.node, value);
        }
    }, [summary, data]);
    if (hub && selected && !opened) return <>
        <div className="gc-heading">
            <button autoFocus disabled={!!pending} onClick={() => { setHub(undefined); setNotice(''); }}><i className="codicon codicon-arrow-left" /> Pull requests</button>
            {hub === 'Releases' && <button disabled={!!pending} className="gh-primary" onClick={() => runTask('release')}>New release…</button>}
            <button disabled={!!pending || !hubResult} onClick={() => setRevision(n => n + 1)}><i className="codicon codicon-refresh" /> Refresh</button>
        </div>
        <h2>{hub} · {selected.slug}</h2>
        {(pending || notice) && <p role="status">{pending ? 'Working…' : notice}</p>}
        {!hubResult ? <PullListSkeleton label={'Loading ' + hub} rows={4} /> : 'error' in hubResult ?
            <ViewState error message={hubResult.error} action={() => setRevision(n => n + 1)} /> : 'rows' in hubResult && <>
            {!hubResult.rows.length && <ViewState message={hub === 'Notifications' ? 'No new activity this session.' : 'No results on this page.'} />}
            {hubResult.rows.map((row, i) => <div className="hub-row" key={row.id + '-' + i}>
                <div><strong>#{row.id} · {row.title}</strong><div className="gh-meta">{row.status} · {hub === 'Notifications' ? new Date(row.detail).toLocaleString('en-US') : row.detail}</div></div>
                {hub === 'Actions' ? <>
                    {['failure', 'timed_out'].includes(row.status) && <button disabled={!!pending} onClick={() => runTask('diagnose', row.id)}>
                        <i className="codicon codicon-sparkle" /> Analyze failure…</button>}
                    <button disabled={!!pending} onClick={() => runTask('logs', row.id)}>Job logs</button>
                    {['queued','in_progress','waiting','pending','requested'].includes(row.status) ?
                        <button disabled={!!pending} onClick={() => runTask('cancel', row.id)}>Cancel run…</button> :
                        <button disabled={!!pending} onClick={() => runTask('rerun', row.id)}>Re-run…</button>}
                </> : hub === 'Releases' ? <details><summary>Release notes</summary><MarkdownPreview markdown={row.body || 'No notes.'} /></details> : hub === 'Issues' ? <>
                    <button disabled={!!pending} onClick={() => runTask('branch', row.id)}><i className="codicon codicon-git-branch" /> Create linked branch…</button>
                    <details><summary>Description</summary><MarkdownPreview markdown={row.body || 'No description.'} /></details>
                </> : <button onClick={() => setOpened(row.id)}>Open PR</button>}
            </div>)}
            {(offset > 1 || hubResult.more) && <div className="gc-heading">
                <button disabled={!!pending || offset === 1} onClick={() => setOffset(offset - 1)}>Previous</button>
                <span>Page {offset}</span>
                <button disabled={!!pending || !hubResult.more} onClick={() => setOffset(offset + 1)}>Next</button>
            </div>}
        </>}
    </>;
    if (dashboard && selected) return <WorkspacePulls repo={selected} back={() => setDashboard(false)} />;
    if (opened && selected) return <PullDetails repo={selected} number={opened} stats={stats[opened]} back={changed => {
        setOpened(undefined);
        if (changed) {
            const pr = data?.pulls.find(item => item.number === opened);
            if (pr) forgetStats(pr.node);
        }
        if (changed || direct.current) {
            direct.current = false;
            reload(selected, true, state, true);
        }
    }} onViewed={() => {
        const pr = data?.pulls.find(item => item.number === opened);
        if (pr) forgetStats(pr.node);
    }} />;
    if (compose) return <GitHubComposer account={account} repo={compose} inspect={number => { setCompose(undefined); setOpened(number); }} onClose={created => {
        setCompose(undefined);
        if (direct.current || created) {
            direct.current = false;
            if (!created) { reload(choice); return; }
            setState('open');
            setQuery('');
            setFilter(0);
            returnTo.current = undefined;
            reload(choice ?? compose, true, 'open');
            setData(undefined);
        }
    }} />;

    if (direct.current && loading) return <div className="gh-compose" role="status">
        <h2>New pull request</h2><div className="sk"><span className="sk-bar" style={{ width: '100%', height: 76 }} /></div>
    </div>;
    const moreMatches = searching && data?.more && matches.length <= end;
    const selectedIndex = repositories.findIndex(repo => repo.root === selected?.root && repo.remote === selected.remote);
    return <>
        <div className="gh-top" ref={list}>
        <h2>Pull requests {data?.selected && !data.error && <small>{data.pulls.length}{data.more && '+'}</small>}</h2>
        {selected && <button title="Workspace dashboard" onClick={() => setDashboard(true)}><i className="codicon codicon-dashboard" /> Workspace</button>}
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
                        reload(selected, false, value);
                    }}>
                    <i aria-hidden="true" className={`codicon codicon-${icon}`} />{label}
                </button>
            )}
        </div>
        {!data && !repositories.length && <span className="gh-placeholder gh-placeholder--repo" aria-hidden="true" />}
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
        <button className="panel__settings-btn" title="Refresh" aria-label="Refresh" disabled={loading} onClick={() => {
            data?.pulls.forEach(pr => forgetStats(pr.node));
            reload(selected, true);
        }}>
            <i className={`codicon codicon-refresh${loading ? ' codicon-modifier-spin' : ''}`} />
        </button>
        {!data && <span className="gh-placeholder gh-placeholder--new" aria-hidden="true" />}
        {data?.selected && <button className="gh-primary" onClick={() => { rememberPosition(); setCompose(data.selected); }}>
            <i className="codicon codicon-git-pull-request-create" /> New pull request
        </button>}
        </div>
        {selected && <nav className="hub-nav" aria-label="Repository tools">
            {(['Actions', 'Issues', 'Notifications', 'Releases'] as const).map((name, index) => <button key={name} disabled={!!pending} onClick={() => {
                setNotice(''); setOffset(1); setRevision(0); setHub(name);
            }}><i className={'codicon codicon-' + ['run-all', 'issues', 'bell', 'tag'][index]} /> {name}</button>)}
            <button disabled={!!pending} onClick={() => runTask('filters', 0, { filter, query, state })}><i className="codicon codicon-bookmark" /> Saved filters</button>
        </nav>}
        {notice && <p role="status">{notice}</p>}
        {(!data || (data.selected && !data.error)) && (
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
        )}
        {refreshError && <ViewState error message={refreshError} action={() => reload(selected, !!data?.selected, state, true)} />}
        {refreshError && !data ? null : data?.error ? <ViewState error message={data.error} action={() => reload(selected)} />
        : !data ? <PullListSkeleton label="Loading pull requests" rows={6} /> : !data.selected ? <ViewState icon="repo" message="Open a repository with a GitHub remote or select one above." action={() => reload(selected)} label="Refresh" />
        : <>
            {!refreshError && !loading && !typing && !moreMatches && !matches.length && <ViewState icon="git-pull-request" message={filter || term ? 'No pull requests match these filters.' : 'No ' + state + ' pull requests.'}
                action={filter || term ? () => { setQuery(''); setFilter(0); setPage(1); } : () => reload(selected)}
                label={filter || term ? 'Clear filters' : 'Refresh'} />}
            {summary && 'error' in summary && <ViewState error message={summary.error} action={() => setStatsRevision(value => value + 1)} />}
            {visible.map(pr => {
                const link = (copy: boolean) => {
                    vscode.postMessage({ type: 'githubLink', payload: { slug: data.selected!.slug, number: pr.number, copy } });
                };
                const slug = data.selected!.slug;
                const key = activityKey(slug, pr.number);
                const activity = pullActivity.get(key);
                const favorite = pinned.has(pr.number);
                const pinLabel = favorite ? 'Unpin pull request' : 'Pin pull request';
                return <article className="gh-pull fade-in" key={pr.number}>
                    <i aria-hidden="true" className={pr.state === 'merged' ? 'codicon codicon-git-merge' : pr.state === 'closed' ? 'codicon codicon-git-pull-request-closed' : pr.draft ? 'codicon codicon-git-pull-request-draft' : 'codicon codicon-git-pull-request'} />
                    <div>
                        <h3><button className="pr-open" data-pull={pr.number}
                            onMouseEnter={() => {
                                stop();
                                if (!recentDetail(key) && document.body.dataset.prefetch !== 'false' && !document.hidden && !loading) timer.current = window.setTimeout(() => setHover(pr.number), 650);
                            }} onMouseLeave={stop} onClick={() => {
                            stop();
                            rememberPosition(pr.number);
                            if (pullActivity.delete(key)) onRead();
                            setOpened(pr.number);
                        }}><span>#{pr.number}</span> {pr.title}</button> {pr.draft && <small>Draft</small>}</h3>
                        <div className="gh-meta">
                            <span>@{pr.author}</span>
                            <span className="gh-branches"><code title={pr.head}>{pr.head}</code><i className="codicon codicon-arrow-right" /><code title={pr.base}>{pr.base}</code></span>
                            {activity && <span className="gh-activity"><i className="codicon codicon-bell-dot" />
                                {[activity.requested && 'Review requested', activity.comments && 'New comments', activity.approval && 'New approval'].filter(Boolean).join(' · ')}</span>}
                            <Stats value={stats[pr.number]} />
                            <time title="Last updated" dateTime={pr.updated}><i className="codicon codicon-history" />{date.format(new Date(pr.updated))}</time>
                        </div>
                    </div>
                    <button className="gh-pin" aria-pressed={favorite} title={pinLabel} aria-label={pinLabel + ' #' + pr.number} onClick={() => {
                        const changes = { ...pins, [slug]: favorite ? [...pinned].filter(n => n !== pr.number) : [...pinned, pr.number] };
                        setPins(changes);
                        saveFavorites(account, changes);
                        if (!favorite) setPage(1);
                    }}><i className={'codicon codicon-' + (favorite ? 'pinned' : 'pin')} /></button>
                    <button title="Open in browser" aria-label={`Open PR #${pr.number} in browser`} onClick={() => link(false)}><i className="codicon codicon-link-external" /></button>
                    <button title="Copy link" aria-label={`Copy link to PR #${pr.number}`} onClick={() => link(true)}><i className="codicon codicon-copy" /></button>
                </article>;
            })}
            {loading && (chunk > 1 || !visible.length) && <PullListSkeleton label="Loading more pull requests" rows={visible.length ? 2 : 6} />}
            {moreMatches && !typing && !loading && !refreshError && <ViewState icon="search"
                message={matches.length ? 'More pull requests may match.' : 'No matches in the loaded results.'}
                action={loadNext} label="Search more" />}
            {(page > 1 || (data.more && !moreMatches) || matches.length > end) && <nav>
                <button disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
                <span aria-live="polite">Page {page}</span>
                <button disabled={!!refreshError || loading || (matches.length <= end && (!data.more || state !== 'open' || !!term || filter !== 0))} onClick={() => setPage(page + 1)}>Next</button>
            </nav>}
        </>}
    </>;
}

function WorkspacePulls({ repo, back }: { repo: GitHubRemote; back: () => void }) {
    const [version, setVersion] = useState(0);
    const [filter, setFilter] = useState(0);
    const [open, setOpen] = useState<{ repo: GitHubRemote; number: number }>();
    const result = usePullQuery(repo, { action: 'dashboard', version });
    const refresh = () => setVersion(n => n + 1);
    if (open) return <PullDetails {...open} back={changed => { setOpen(undefined); if (changed) refresh(); }} onViewed={() => undefined} />;
    const rows = result && 'dashboard' in result ? result.dashboard.filter(row => !filter || (filter === 1 ? row.mine : row.review)) : [];
    return <>
        <div className="gc-heading">
            <button autoFocus onClick={back}><i className="codicon codicon-arrow-left" /> Repository</button>
            <button disabled={!result} onClick={refresh}><i className="codicon codicon-refresh" /> Refresh</button>
        </div>
        <h2>Workspace · Open pull requests</h2>
        <div className="gh-filters"><div>{filters.map((name, index) =>
            <button key={name} aria-pressed={filter === index} onClick={() => setFilter(index)}>{name}</button>)}</div></div>
        {!result ? <PullListSkeleton label="Loading workspace" rows={5} /> : 'error' in result ?
            <ViewState error message={result.error} action={refresh} /> : 'dashboard' in result && <>
            {!!result.unavailable.length && <ViewState error message={'Unavailable: ' + result.unavailable.join(', ')} action={refresh} />}
            {!rows.length && !result.unavailable.length && <ViewState message="No matching pull requests" />}
            {rows.map(row => <article key={activityKey(row.repo.slug, row.number)} className="gh-pull">
                <i className="codicon codicon-git-pull-request" />
                <div><h3><button className="pr-open" onClick={() => setOpen(row)}>{row.repo.slug} #{row.number} · {row.title}</button></h3>
                    <div className="gh-meta">{row.mine && 'Created by me · '}{row.review && 'Awaiting my review · '}{date.format(new Date(row.updated))}</div>
                </div>
            </article>)}
        </>}
    </>;
}
