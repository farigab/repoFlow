import { saveDraft } from './pullSession';
import { ComparisonSkeleton } from './PullSkeletons';
import { Bar } from './Skeleton';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ExtensionToWebviewMessage, GitHubRemote, PullOptions, PullAction, PullResult } from '../../../src/shared/protocol';
import { vscode } from '../vscode';
import { PullDescription } from './PullDescription';
import './composer.css';
import { PullFiles } from './PullFiles';
import { Assignments } from './PullTools';
import { MarkdownPreview } from './MarkdownPreview';

interface Draft { head: string; base: string; title: string; body: string; draft: boolean; options: PullOptions }
type ViewState = { pullDrafts?: Record<string, Draft> };

interface Props { account?: string; inspect: (number: number) => void; repo: GitHubRemote; onClose: (created: boolean) => void }

export function GitHubComposer({ repo, account, onClose, inspect }: Props) {
    const key = JSON.stringify([account, repo.root, repo.remote, repo.slug]);
    const [saved] = useState(() => vscode.getState<ViewState>()?.pullDrafts?.[key]);
    const [generated, setGenerated] = useState(false);
    const [dirty, setDirty] = useState(!!saved);
    const [options, setOptions] = useState<PullOptions>(saved?.options ?? { reviewers: [], assignees: [], labels: [] });
    const [audit, setAudit] = useState('');
    const [suggestion, setSuggestion] = useState<{ title: string; body: string }>();
    const [notice, setNotice] = useState('');
    const [branches, setBranches] = useState<string[]>([]);
    const [head, setHead] = useState('');
    const [base, setBase] = useState('');
    const [title, setTitle] = useState(saved?.title ?? '');
    const [body, setBody] = useState(saved?.body ?? '');
    const [draft, setDraft] = useState(saved?.draft ?? false);
    const [diff, setDiff] = useState<Extract<PullResult, { ahead: number }>>();
    const [busy, setBusy] = useState<PullAction['action']>();
    const [error, setError] = useState('');
    const [created, setCreated] = useState<number>();
    const active = useRef('');
    const send = useCallback((input: PullAction) => {
        const request = crypto.randomUUID();
        if (active.current) vscode.postMessage({ type: 'cancelGitHubRead', payload: { request: active.current } });
        active.current = request;
        setBusy(input.action);
        setError('');
        vscode.postMessage({ type: 'githubCompose', payload: { request, repo, input } });
    }, [repo]);

    useEffect(() => {
        const receive = ({ data }: MessageEvent<ExtensionToWebviewMessage>) => {
            if (data.type !== 'githubComposeResult' || data.payload.request !== active.current) return;
            active.current = '';
            setBusy(undefined);
            const result = data.payload.result;
            if ('error' in result) setError(result.error);
            else if ('audit' in result) setAudit(result.audit);
            else if ('number' in result) {
                setNotice(result.warning ?? '');
                setCreated(result.number);
            } else if ('suggestion' in result) setSuggestion(result.suggestion);
            else if ('ahead' in result) setDiff(result);
            else if ('branches' in result) {
                setBranches(result.branches);
                if (saved && result.branches.includes(saved.base) && result.branches.includes(saved.head)) {
                    setBase(saved.base);
                    setHead(saved.head);
                    return;
                }
                setBase(result.base);
                setHead(repo.current && repo.current !== result.base && result.branches.includes(repo.current) ? repo.current : '');
            }
        };
        window.addEventListener('message', receive);
        send({ action: 'prepare' });
        return () => {
            window.removeEventListener('message', receive);
            if (active.current) vscode.postMessage({ type: 'cancelGitHubRead', payload: { request: active.current } });
        };
    }, [repo, send, saved]);

    useEffect(() => {
        const state = vscode.getState<ViewState>() ?? {};
        const pullDrafts = { ...state.pullDrafts };
        if (created) delete pullDrafts[key];
        else if (dirty) {
            pullDrafts[key] = { head: branches.length ? head : saved?.head ?? '', base: branches.length ? base : saved?.base ?? '', title, body, draft, options };
        } else return;
        saveDraft(key, pullDrafts[key]);
    }, [created, dirty, branches, title, body, draft, head, base, key, options, saved]);

    useEffect(() => {
        if (head && base && head !== base) send({ action: 'compare', head, base });
    }, [head, base, send]);

    const publishing = busy === 'create';
    const warning = busy === 'prepare' || error ? '' : branches.length < 2
        ? 'Push another branch to GitHub to create a pull request.'
        : !head || !base || head === base ? 'Source and target branches must be different.' : '';
    const ready = !diff?.duplicate && !suggestion && !busy && !!title.trim() && !!diff?.ahead && !!head && !!base && head !== base;
    const change = (source: string, target: string) => {
        if (active.current) vscode.postMessage({ type: 'cancelGitHubRead', payload: { request: active.current } });
        active.current = '';
        setBusy(undefined);
        setDirty(true);
        setSuggestion(undefined);
        setAudit('');
        setDiff(undefined);
        setError('');
        setHead(source);
        setBase(target);
    };
    const branch = (source: boolean) => <label>
        {source ? 'Source' : 'Target'}
        {busy === 'prepare' ? <span className="sk"><Bar w="100%" h={36} /></span> :
        <select value={source ? head : base} disabled={!branches.length} aria-describedby={warning ? 'gc-warning' : undefined}
            onChange={event => source ? change(event.target.value, base) : change(head, event.target.value)}>
            <option value="" disabled>Select a branch</option>
            {branches.map(name => <option key={name} disabled={name === (source ? base : head)}>{name}</option>)}
        </select>}
    </label>;

    if (created) return <section className="gh-empty" role="status">
        <i className="codicon codicon-pass-filled" />
        <h2>{draft ? 'Draft pull request created' : 'Pull request created'} · #{created}</h2>
        <p>{repo.slug} · {title}</p>
        {notice && <p role="alert">{notice}</p>}
        <button className="gh-primary" autoFocus onClick={() => onClose(true)}>View pull requests</button>
        <button onClick={() => vscode.postMessage({ type: 'githubLink', payload: { slug: repo.slug, number: created, copy: false } })}>
            Open on GitHub <i className="codicon codicon-link-external" />
        </button>
    </section>;

    return <section className="gh-compose">
        <div className="gc-heading">
            <button type="button" autoFocus disabled={publishing} onClick={() => onClose(false)}>
                <i className="codicon codicon-arrow-left" /> Pull requests
            </button>
            <span><i className="codicon codicon-repo" /> {repo.slug} · {repo.remote}</span>
        </div>
        <h2>New pull request</h2>
        <fieldset onChange={() => setDirty(true)} disabled={publishing || busy === 'generate' || busy === 'audit'}>
            <div className="gc-branches">
                {branch(true)}
                <button type="button" title="Swap branches" aria-label="Swap branches" disabled={!head || !base} onClick={() => change(base, head)}>
                    <i className="codicon codicon-arrow-swap" />
                </button>
                {branch(false)}
                {warning && <p id="gc-warning" className="dialog-warning" role="alert">
                    <i className="codicon codicon-warning" aria-hidden="true" />{warning}
                </p>}
            </div>
            <div className="gc-columns">
                <section>
                    <label>Title
                        <input required maxLength={256} placeholder="Summarize your changes" value={title} onChange={e => setTitle(e.target.value)} />
                    </label>
                    <div className="gc-heading">
                        <button type="button" disabled={!diff?.ahead || !!busy || !!suggestion}
                            title="Send the title, description, commit subjects and a limited diff to Copilot"
                            onClick={() => send({ action: 'generate', head, base, title, body })}>
                            <i className="codicon codicon-sparkle" /> {busy === 'generate' ? 'Generating…' : 'Draft with Copilot'}
                        </button>
                        <button type="button" disabled={!diff?.ahead || !!busy} title="Send a limited diff to Copilot for review"
                            onClick={() => send({ action: 'audit', head, base })}>
                            <i className="codicon codicon-checklist" /> {busy === 'audit' ? 'Reviewing…' : 'Review with Copilot'}
                        </button>
                        {dirty && <small>{saved ? 'Draft restored · ' : ''}Autosaved in this workspace</small>}
                    </div>
                    {audit && <details open className="pr-changes">
                        <summary>Copilot review · partial diff</summary>
                        <MarkdownPreview markdown={audit} />
                    </details>}
                    {suggestion && <div className="pr-suggestion">
                        <strong>{suggestion.title}</strong>
                        <MarkdownPreview markdown={suggestion.body} />
                        <div className="gc-heading">
                            <button type="button" onClick={() => setSuggestion(undefined)}>Dismiss</button>
                            <button type="button" className="gh-primary" onClick={() => {
                                setGenerated(true); setDirty(true); setTitle(suggestion.title); setBody(suggestion.body); setSuggestion(undefined);
                            }}>Apply suggestion</button>
                        </div>
                    </div>}
                    <PullDescription restored={!!saved || generated} onManualEdit={() => setDirty(true)} repoRoot={repo.root} githubRepo={repo} description={body} setDescription={setBody} />
                    {diff && <details className="pr-changes">
                        <summary>Changed files ({diff.files.length}{diff.files.length === 300 && '+'})</summary>
                        <PullFiles repo={repo} base={diff.mergeBase} files={diff.files} />
                    </details>}
                </section>
                <aside>
                    <h3><i className="codicon codicon-git-compare" /> Comparison</h3>
                    <div aria-live="polite">
                        {busy === 'prepare' ? <div className="sk" role="status" aria-label="Loading branches from GitHub"><Bar w="88%" /><br /><Bar w="52%" /></div>
                        : busy === 'compare' ? <ComparisonSkeleton />
                        : diff ? <>
                            {diff.duplicate && <button className="pr-existing" type="button" onClick={() => inspect(diff.duplicate!)}>
                                Open existing pull request #{diff.duplicate} <i className="codicon codicon-arrow-right" />
                            </button>}
                            <div className="gc-counts">
                                <span><b>{diff.ahead}</b> {diff.ahead === 1 ? 'commit' : 'commits'}</span>
                                <span><b>{diff.files.length}{diff.files.length === 300 && '+'}</b> {diff.files.length === 1 ? 'file' : 'files'}</span>
                            </div>
                            {!diff.ahead && <p>The source branch has no new commits to merge.</p>}
                            {diff.behind > 0 && <p>The source branch is {diff.behind} {diff.behind === 1 ? 'commit' : 'commits'} behind the target.</p>}
                            {diff.commits.map((commit, index) => <div className="gc-commit" key={index}>
                                <i className="codicon codicon-git-commit" /><span>{commit}</span>
                            </div>)}
                            {diff.ahead > diff.commits.length && <p>Showing the first {diff.commits.length} commits.</p>}
                        </> : !error && branches.length >= 2 && <p>Select a source branch to compare branches on GitHub.</p>}
                    </div>
                    {error && <div role="alert"><p>{error}</p>
                        {!diff && <button type="button" onClick={() => send(head && base ? { action: 'compare', head, base } : { action: 'prepare' })}>Try again</button>}
                    </div>}
                    <Assignments repo={repo} value={options} update={setOptions} />
                    <label className="gc-draft"><input type="checkbox" checked={draft} onChange={e => setDraft(e.target.checked)} /> Create as draft</label>
                    <button className="gh-primary" type="button" disabled={!ready} onClick={() => {
                        if (ready && !active.current) send({ action: 'create', head, base, title, body, draft, options });
                    }}>
                        <i className="codicon codicon-git-pull-request-create" />
                        {publishing ? 'Creating…' : draft ? 'Create draft' : 'Create pull request'}
                    </button>
                    <p>This pull request will be created in <strong>{repo.slug}</strong>.</p>
                </aside>
            </div>
        </fieldset>
    </section>;
}
