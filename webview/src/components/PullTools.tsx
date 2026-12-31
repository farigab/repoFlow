import { useScrollMemory } from '../hooks/useScrollMemory';
import { reviewTabs } from './pullSession';
import { recentDetail, rememberDetail, activityKey } from './pullSession';
import { ViewState } from './ViewState';
import { AssignSkeleton, ChecksSkeleton, PullSkeleton, PullTabSkeleton } from './PullSkeletons';
import { PullFiles } from './PullFiles';
import { useEffect, useState } from 'react';
import type { ExtensionToWebviewMessage, GitHubRemote, PullAction, PullOptions, PullResult, PullStats } from '../../../src/shared/protocol';
import { vscode } from '../vscode';
import { MarkdownPreview } from './MarkdownPreview';
import './pullTools.css';
import { Discussion, MergeControls, usePullActions } from './PullActions';

export function usePullQuery(repo: GitHubRemote | undefined, input: PullAction | undefined, retry = 0) {
    const [reply, setReply] = useState<{ key: string; result: PullResult }>();
    const [connection, setConnection] = useState(0);
    const key = JSON.stringify({ repo, input, retry, connection });
    useEffect(() => {
        if (reply?.key !== key || !('error' in reply.result) || !reply.result.offline ||
            !input || !['details', 'files', 'checks', 'discussion', 'progress', 'readiness', 'hub', 'stats'].includes(input.action)) return;
        const resume = () => setConnection(value => value + 1);
        window.addEventListener('online', resume, { once: true });
        return () => window.removeEventListener('online', resume);
    }, [reply, key]);
    useEffect(() => {
        const { repo, input } = JSON.parse(key);
        if (!repo || !input) return;
        const request = crypto.randomUUID();
        const receive = ({ data }: MessageEvent<ExtensionToWebviewMessage>) => {
            if (data.type === 'githubComposeResult' && data.payload.request === request) {
                setReply({ key, result: data.payload.result });
            }
        };
        window.addEventListener('message', receive);
        const send = () => vscode.postMessage({ type: 'githubCompose', payload: { request, repo, input } });
        const timer = input.action === 'stats' ? window.setTimeout(send, 120) : undefined;
        if (!timer) send();
        return () => {
            window.clearTimeout(timer);
            window.removeEventListener('message', receive);
            vscode.postMessage({ type: 'cancelGitHubRead', payload: { request } });
        };
    }, [key]);
    return reply?.key === key ? reply.result : undefined;
}

export function Stats({ value }: { value?: PullStats }) {
    if (!value) return null;
    const label = ({ SUCCESS: 'Passed', FAILURE: 'Failed', ERROR: 'Error', EXPECTED: 'Expected', PENDING: 'Pending', NONE: 'No checks' } as Record<string, string>)[value.checks];
    return <span className="pr-stats">
        <span data-check={value.checks}>CI · {label ?? 'Unknown'}</span>
        <span title="Conversation comments"><i className="codicon codicon-comment" /> {value.comments}</span>
        <span title="Approvals"><i className="codicon codicon-thumbsup" /> {value.approvals}</span>
        {value.total !== undefined && value.viewed !== undefined && <span className="pr-viewed" title="Files viewed on GitHub">
            <progress aria-label="Files viewed" max={value.total || 1} value={value.viewed} /> {value.viewed}/{value.total} viewed · {Math.round(value.viewed * 100 / (value.total || 1))}%
        </span>}
    </span>;
}

export function PullDetails({ repo, number, back, stats, onViewed }: {
    repo: GitHubRemote; number: number; back: (changed: boolean) => void; onViewed: () => void; stats?: PullStats;
}) {
    const actions = usePullActions(repo, number);
    const cacheKey = activityKey(repo.slug, number);
    const [initial] = useState(() => recentDetail(cacheKey));
    const cached = actions.version === 0 ? initial : undefined;
    const response = usePullQuery(repo, cached ? undefined : { action: 'details', number, version: actions.version });
    const latest = cached ?? response;
    useEffect(() => {
        if (response && 'details' in response) rememberDetail(cacheKey, response);
        else if (actions.version) rememberDetail(cacheKey);
    }, [cacheKey, response, actions.version]);
    const [previous, setPrevious] = useState<typeof latest>();
    useEffect(() => {
        if (latest && 'details' in latest) setPrevious(latest);
    }, [latest]);
    const result = latest ?? previous;
    const controls = !latest ? { ...actions, busy: true } : actions;
    const tabKey = repo.slug + '#' + number;
    const [tab, setTab] = useState(() => reviewTabs.get(tabKey) ?? 0);
    useScrollMemory(JSON.stringify(['pull', tabKey, tab]), true);
    const [visited, setVisited] = useState({ files: tab === 2, discussion: tab === 1, checks: tab === 3 });
    const info = result && 'details' in result ? result.details : undefined;
    const [showReady, setShowReady] = useState(false);
    const ready = usePullQuery(repo, showReady && info ? { action: 'readiness', version: actions.version, sha: info.sha, number } : undefined);
    const [auditSha, setAuditSha] = useState('');
    const audit = usePullQuery(repo, info && info.sha === auditSha ? {
        action: 'auditPull', number, sha: info.sha, baseSha: info.baseSha, count: info.fileCount
    } : undefined);
    const thread = usePullQuery(repo, visited.discussion && info ? { action: 'discussion', number, version: actions.version } : undefined);
    const changes = usePullQuery(repo, visited.files && info ? { action: 'files', number, sha: info.sha, baseSha: info.baseSha, version: actions.version } : undefined);
    const runs = usePullQuery(repo, info && visited.checks && latest ? { action: 'checks', sha: info.sha, version: actions.version } : undefined);
    return <div className="pr-inspect">
        <div className="gc-heading">
            <button autoFocus disabled={actions.busy} onClick={() => back(actions.changed)}><i className="codicon codicon-arrow-left" /> Pull requests</button>
            <div className="pr-header-actions">
                <button type="button" title="Refresh pull request" aria-label="Refresh pull request" disabled={controls.busy} onClick={actions.refresh}>
                    <i className="codicon codicon-refresh" aria-hidden="true" />
                </button>
                <button onClick={() => vscode.postMessage({ type: 'githubLink', payload: { slug: repo.slug, number, copy: false } })}>Open on GitHub <i className="codicon codicon-link-external" /></button>
            </div>
        </div>
        <h2>{repo.slug} · #{number}</h2>
        {actions.version === 0 && stats && <div className="gc-heading"><Stats value={stats} /></div>}
        {actions.error && <p role="alert">{actions.error}</p>}
        {(actions.message || actions.busy) && <p role="status">{actions.busy ? 'Working…' : actions.message}</p>}
        {!result ? <PullSkeleton tab={tab} /> : 'error' in result ? <ViewState error message={result.error} action={actions.refresh} /> : info && <>
            <h3>{info.title}</h3>
            <MergeControls info={info} actions={controls} />
            {info.state === 'open' && <details className="merge-ready" onToggle={event => setShowReady(event.currentTarget.open)}>
                <summary><i className="codicon codicon-checklist" /> Merge readiness</summary>
                {!ready ? <p role="status">Checking requirements…</p> : 'error' in ready ? <ViewState error message={ready.error} action={actions.refresh} /> :
                    'readiness' in ready && <>
                    <div className="hub-nav">
                        <span>{info.draft ? 'Draft' : info.mergeable === null ? 'Checking conflicts' : info.mergeable ? 'No conflicts' : 'Conflicts'}</span>
                        <span>Checks · {ready.readiness.checks}</span>
                        <span>Approvals · {ready.readiness.approvals}</span>
                        <span>Review · {ready.readiness.decision.replaceAll('_', ' ')}</span>
                        <span>Unresolved · {ready.readiness.unresolved}</span>
                    </div>
                    {!!ready.readiness.dependencies?.length && <div><strong>Open PRs on the base branch</strong>
                        {ready.readiness.dependencies.map(item => <p key={item}>{item}</p>)}</div>}
                    {ready.readiness.partial && <p>Counts cover the first 100 reviews and threads.</p>}
                    <small>GitHub merge status · {info.mergeState}</small>
                </>}
            </details>}
            <button disabled={controls.busy} onClick={() => setAuditSha(auditSha === info.sha ? '' : info.sha)}>
                <i className="codicon codicon-sparkle" /> {auditSha !== info.sha ? 'Review PR with Copilot' : audit ? 'Dismiss review' : 'Cancel review'}
            </button>
            {auditSha === info.sha && (!audit ? <p role="status">Reviewing available patches…</p> : 'audit' in audit
                ? <MarkdownPreview markdown={audit.audit} /> : 'error' in audit && <p role="alert">{audit.error}</p>)}
            <div className="gh-filters"><div>
                {['Description', 'Review & discussion (' + info.commentCount + ')', 'Files (' + info.fileCount + ')', 'Checks'].map((name, index) =>
                    <button key={index} disabled={actions.busy} aria-pressed={tab === index} onClick={() => {
                        reviewTabs.set(tabKey, index);
                        setTab(index);
                        if (index) setVisited(old => ({ ...old, [index === 1 ? 'discussion' : index === 2 ? 'files' : 'checks']: true }));
                    }}>{name}</button>)}
            </div></div>
            {tab === 0 && <MarkdownPreview markdown={info.body || 'No description provided.'} />}
            {visited.discussion && <div hidden={tab !== 1}>
                {!thread ? <PullTabSkeleton tab={1} /> : 'comments' in thread ?
                    <Discussion info={info} comments={thread.comments} actions={controls} /> :
                    <ViewState error message={'error' in thread ? thread.error : 'Discussion unavailable.'} action={actions.refresh} />}
            </div>}
            {tab === 3 && (!runs ? <ChecksSkeleton /> : 'checks' in runs ? <div className="pr-files">
                {runs.incomplete && <p>Some checks could not be loaded. Check your GitHub permissions.</p>}
                {!runs.incomplete && !runs.checks.length && <ViewState icon="checklist" message="No checks reported for this commit." />}
                {runs.checks.map((check, index) => <details key={index} open={['failure', 'timed_out', 'error', 'action_required'].includes(check.state)}>
                    <summary>{check.name} · <strong>{check.state.replaceAll('_', ' ')}</strong></summary>
                    <pre>{check.detail || 'No additional details reported.'}</pre>
                    {check.url?.startsWith('https://') && <a href={check.url} rel="noreferrer">View check logs</a>}
                </details>)}
            </div> : <ViewState error message="Could not load checks." action={actions.refresh} />)}
            {visited.files && <div hidden={tab !== 2}>
                {!changes ? <PullTabSkeleton tab={2} /> : 'files' in changes ?
                    <PullFiles key={info.sha} onViewed={onViewed} number={number} repo={repo} base={info.baseSha} head={info.sha} files={changes.files} /> :
                    <ViewState error message={'error' in changes ? changes.error : 'Files unavailable.'} action={actions.refresh} />}
            </div>}
        </>}
    </div>;
}

export function Assignments({ repo, value, update }: {
    repo: GitHubRemote; value: PullOptions; update: (value: PullOptions) => void;
}) {
    const [retry, setRetry] = useState(0);
    const [search, setSearch] = useState('');
    const result = usePullQuery(repo, { action: 'options' }, retry);
    if (!result) return <AssignSkeleton />;
    if (!('options' in result)) return <ViewState error message="Repository options unavailable." action={() => setRetry(retry + 1)} />;
    return <div className="pr-assign">
        {(['reviewers', 'assignees', 'labels'] as const).map((key, index) => {
            const names = [...new Set([...value[key], ...result.options[key]])];
            const matches = names.filter(name => name.toLowerCase().includes(search.trim().toLowerCase()));
            return <details key={key} name="pr-options" onToggle={event => { if (event.currentTarget.open) setSearch(''); }}>
            <summary><i className={'codicon codicon-' + ['organization', 'person', 'tag'][index]} />
                {['Reviewers', 'Assignees', 'Labels'][index]}<small title={value[key].join(', ')}>{value[key].length || 'None'}</small>
                <i className="codicon codicon-chevron-down" /></summary>
            <div>{names.length > 6 && <input type="search" placeholder={'Filter ' + key} aria-label={'Filter ' + key} value={search} onChange={e => setSearch(e.target.value)} />}
                {matches.map(name =>
                <label key={name}><input type="checkbox" checked={value[key].includes(name)}
                    onChange={event => update({ ...value, [key]: event.target.checked ? [...value[key], name] : value[key].filter(item => item !== name) })} />{name}</label>)}
                {!matches.length && <p>No matching options.</p>}
            </div>
        </details>; })}
        {result.unavailable.length > 0 && <p>Could not load {result.unavailable.join(', ')}.</p>}
    </div>;
}
