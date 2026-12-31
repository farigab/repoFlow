import { Skeleton } from './Skeleton';
import { PullFiles } from './PullFiles';
import { useEffect, useState } from 'react';
import type { ExtensionToWebviewMessage, GitHubRemote, PullAction, PullOptions, PullResult, PullStats } from '../../../src/shared/protocol';
import { vscode } from '../vscode';
import { MarkdownPreview } from './MarkdownPreview';
import './pullTools.css';
import { Discussion, MergeControls, usePullActions } from './PullActions';

export function usePullQuery(repo: GitHubRemote | undefined, input: PullAction | undefined) {
    const [reply, setReply] = useState<{ key: string; result: PullResult }>();
    const key = JSON.stringify({ repo, input });
    useEffect(() => {
        const params = JSON.parse(key);
        if (!params.repo || !params.input) return;
        const request = crypto.randomUUID();
        const receive = ({ data }: MessageEvent<ExtensionToWebviewMessage>) => {
            if (data.type === 'githubComposeResult' && data.payload.request === request) {
                setReply({ key, result: data.payload.result });
            }
        };
        window.addEventListener('message', receive);
        vscode.postMessage({ type: 'githubCompose', payload: { request, ...params } });
        return () => window.removeEventListener('message', receive);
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
    </span>;
}

export function PullDetails({ repo, number, back, stats }: {
    repo: GitHubRemote; number: number; back: (changed: boolean) => void; stats?: PullStats;
}) {
    const actions = usePullActions(repo, number);
    const result = usePullQuery(repo, { action: 'details', number, version: actions.version });
    const [tab, setTab] = useState(0);
    const info = result && 'details' in result ? result.details : undefined;
    const runs = usePullQuery(repo, info ? { action: 'checks', sha: info.sha, version: actions.version } : undefined);
    return <div className="pr-inspect">
        <div className="gc-heading">
            <button autoFocus disabled={actions.busy} onClick={() => back(actions.changed)}><i className="codicon codicon-arrow-left" /> Pull requests</button>
            <button onClick={() => vscode.postMessage({ type: 'githubLink', payload: { slug: repo.slug, number, copy: false } })}>Open on GitHub <i className="codicon codicon-link-external" /></button>
        </div>
        <h2>{repo.slug} · #{number}</h2>
        <div className="gc-heading">
            {actions.version === 0 && <Stats value={stats} />}
            <button disabled={actions.busy} onClick={actions.refresh}><i className="codicon codicon-refresh" /> Refresh</button>
        </div>
        {actions.error && <p role="alert">{actions.error}</p>}
        {(actions.message || actions.busy) && <p role="status">{actions.busy ? 'Working…' : actions.message}</p>}
        {!result ? <Skeleton label="Loading pull request" variant="details" rows={5} /> : 'error' in result ? <p role="alert">{result.error}</p> : info && <>
            <h3>{info.title}</h3>
            <MergeControls info={info} actions={actions} />
            <div className="gh-filters"><div>
                {['Description', 'Review & discussion (' + info.comments.length + ')', 'Files (' + info.files.length + ')', 'Checks'].map((name, index) =>
                    <button key={index} disabled={actions.busy} aria-pressed={tab === index} onClick={() => setTab(index)}>{name}</button>)}
            </div></div>
            {tab === 0 && <MarkdownPreview markdown={info.body || 'No description provided.'} />}
            <div hidden={tab !== 1}><Discussion info={info} actions={actions} /></div>
            {tab === 3 && (!runs ? <Skeleton label="Loading checks" /> : 'checks' in runs ? <div className="pr-files">
                {runs.incomplete && <p>Some checks could not be loaded. Check your GitHub permissions.</p>}
                {!runs.incomplete && !runs.checks.length && <p>No checks reported for this commit.</p>}
                {runs.checks.map((check, index) => <details key={index} open={['failure', 'timed_out', 'error', 'action_required'].includes(check.state)}>
                    <summary>{check.name} · <strong>{check.state.replaceAll('_', ' ')}</strong></summary>
                    <pre>{check.detail || 'No additional details reported.'}</pre>
                    {check.url?.startsWith('https://') && <a href={check.url} rel="noreferrer">View check logs</a>}
                </details>)}
            </div> : <p role="alert">Could not load checks.</p>)}
            {tab === 2 && <PullFiles number={number} repo={repo} base={info.baseSha} head={info.sha} files={info.files} />}
        </>}
    </div>;
}

export function Assignments({ repo, value, update }: {
    repo: GitHubRemote; value: PullOptions; update: (value: PullOptions) => void;
}) {
    const result = usePullQuery(repo, { action: 'options' });
    if (!result) return <Skeleton label="Loading reviewers, assignees and labels" rows={3} />;
    if (!('options' in result)) return <p>Repository options unavailable.</p>;
    return <div className="pr-assign">
        {(['reviewers', 'assignees', 'labels'] as const).map(key => <details key={key}>
            <summary>{key} · {value[key].length || 'None'}</summary>
            <div>{Array.from(new Set([...value[key], ...result.options[key]])).map(name =>
                <label key={name}><input type="checkbox" checked={value[key].includes(name)}
                    onChange={event => update({ ...value, [key]: event.target.checked ? [...value[key], name] : value[key].filter(item => item !== name) })} />{name}</label>)}
                {!result.options[key].length && <p>No options available.</p>}
            </div>
        </details>)}
        {result.unavailable.length > 0 && <p>Could not load {result.unavailable.join(', ')}.</p>}
    </div>;
}
