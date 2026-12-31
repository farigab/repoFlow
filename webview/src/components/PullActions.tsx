import { saveDraft } from './pullSession';
import { useEffect, useRef, useState } from 'react';
import type { ExtensionToWebviewMessage, GitHubRemote, MergeMethod, PullAction, PullComment, PullResult } from '../../../src/shared/protocol';
import { vscode } from '../vscode';
import { MarkdownPreview } from './MarkdownPreview';

type Task = Extract<PullAction, { action: 'manage' }>['task'];
type Info = Extract<PullResult, { details: unknown }>['details'];

export function usePullActions(repo: GitHubRemote, number: number) {
    const draftKey = JSON.stringify(['review', repo.slug, number]);
    const submitted = useRef(false);
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState('');
    const [error, setError] = useState('');
    const [version, setVersion] = useState(0);
    const [changed, setChanged] = useState(false);
    const active = useRef('');
    useEffect(() => {
        const receive = ({ data }: MessageEvent<ExtensionToWebviewMessage>) => {
            if (data.type !== 'githubComposeResult' || data.payload.request !== active.current) return;
            active.current = '';
            setBusy(false);
            const result = data.payload.result;
            if ('error' in result) setError(result.error);
            if ('completed' in result) {
                if (submitted.current) saveDraft(draftKey);
                setMessage(result.completed);
                setChanged(true);
                setVersion(value => value + 1);
            }
        };
        window.addEventListener('message', receive);
        return () => window.removeEventListener('message', receive);
    }, []);
    const run = (sha: string, task: Task) => {
        if (active.current) return;
        submitted.current = task.kind === 'review' || task.kind === 'comment';
        active.current = crypto.randomUUID();
        setBusy(true);
        setMessage('');
        setError('');
        vscode.postMessage({ type: 'githubCompose', payload: {
            request: active.current, repo, input: { action: 'manage', number, sha, task }
        } });
    };
    return { draftKey, run, busy, error, message, changed, version, refresh: () => { setError(''); setMessage(''); setVersion(value => value + 1); } };
}

type Controls = { info: Info; actions: ReturnType<typeof usePullActions> };

export function MergeControls({ info, actions }: Controls) {
    const [method, setMethod] = useState<MergeMethod | undefined>(info.methods[0]);
    const [confirm, setConfirm] = useState(false);
    const conflict = info.state === 'open' && (info.mergeable === false || info.mergeState === 'dirty');
    const allowed = method && info.mergeable && !info.draft && ['clean', 'has_hooks'].includes(info.mergeState);
    const status = info.state !== 'open' ? info.state : conflict ? 'Merge conflicts' :
        info.draft ? 'Draft' : info.mergeable == null ? 'GitHub is checking for conflicts. Refresh to update.' :
        allowed ? 'No merge conflicts' : 'No conflicts · merge status: ' + info.mergeState;
    return <div className="pr-controls">
        <code>{info.head} → {info.base}</code>
        <strong role="status" data-conflict={conflict}>{status}</strong>
        <button disabled={actions.busy} onClick={() => actions.run(info.sha, { kind: 'checkout' })}>
            <i className="codicon codicon-git-branch" /> Check out PR
        </button>
        {info.state === 'open' && method && <>
            <select aria-label="Merge method" disabled={actions.busy || confirm} value={method} onChange={e => setMethod(e.target.value as MergeMethod)}>
                {info.methods.map(value => <option value={value} key={value}>
                    {{ merge: 'Merge commit', squash: 'Squash and merge', rebase: 'Rebase and merge' }[value]}
                </option>)}
            </select>
            {(info.autoMerge || (info.allowAutoMerge && !info.draft && !allowed)) && <button disabled={actions.busy || confirm}
                onClick={() => actions.run(info.sha, { kind: 'autoMerge', enable: !info.autoMerge, method, base: info.base })}>
                <i className="codicon codicon-git-merge" /> {info.autoMerge ? 'Disable auto-merge…' : 'Enable auto-merge…'}
            </button>}
            {!confirm ? <button className="gh-primary" disabled={!allowed || actions.busy} onClick={() => setConfirm(true)}>Merge…</button> :
                <div className="pr-confirm">
                    <p>Merge {info.head} at {info.sha.slice(0, 8)} into {info.base} using {method}?</p>
                    <button disabled={actions.busy} onClick={() => setConfirm(false)}>Cancel</button>
                    <button className="gh-primary" disabled={!allowed || actions.busy}
                        onClick={() => actions.run(info.sha, { kind: 'merge', method, base: info.base })}>Confirm merge</button>
                </div>}
        </>}
    </div>;
}

export function Discussion({ info, comments, actions }: Controls & { comments: PullComment[] }) {
    const [saved] = useState(() => vscode.getState<{ pullDrafts?: Record<string, { body: string; thread?: number }> }>()?.pullDrafts?.[actions.draftKey]);
    const [body, setBody] = useState(saved?.body ?? '');
    const [mode, setMode] = useState<'COMMENT' | 'APPROVE' | 'REQUEST_CHANGES'>('COMMENT');
    const [thread, setThread] = useState<number | undefined>(saved?.thread);
    useEffect(() => {
        saveDraft(actions.draftKey, body ? { body, thread } : undefined);
    }, [body, thread, actions.draftKey]);
    const editor = useRef<HTMLTextAreaElement>(null);
    const [preview, setPreview] = useState(false);
    const [hideBots, setHideBots] = useState(false);
    const isBot = (comment: PullComment) => comment.author.endsWith('[bot]');
    const visible = comments.filter(comment => !hideBots || !isBot(comment));
    const reply = (comment: PullComment) => {
        setMode('COMMENT');
        setThread(comment.thread);
        setPreview(false);
        if (!comment.thread) setBody(previous => previous || '@' + comment.author + ' ');
        requestAnimationFrame(() => {
            editor.current?.focus();
            editor.current?.scrollIntoView({ block: 'center' });
        });
    };
    return <>
        <div className="review-box">
            <div className="review-bar">
                <button aria-pressed={!preview} onClick={() => setPreview(false)}><i className="codicon codicon-edit" /> Write</button>
                <button aria-pressed={preview} onClick={() => setPreview(true)}><i className="codicon codicon-open-preview" /> Preview</button>
                {thread && <button onClick={() => setThread(undefined)}>Cancel reply</button>}
            </div>
            {thread && <div className="review-target"><i className="codicon codicon-reply" /> Replying in {comments.find(c => c.thread === thread)?.path ?? 'review thread'}</div>}
            {preview ? <MarkdownPreview markdown={body || 'Nothing to preview.'} /> :
                <textarea aria-label="Review message" ref={editor} disabled={actions.busy} value={body} onChange={event => setBody(event.target.value)}
                    placeholder={mode === 'APPROVE' ? 'Optional review message' : 'Write a message in Markdown…'} />}
            <div className="review-bar">
                <select aria-label="Review action" value={mode} disabled={actions.busy || !!thread} onChange={event => setMode(event.target.value as typeof mode)}>
                    <option value="COMMENT">{thread ? 'Reply in thread' : 'Comment'}</option>
                    {info.state === 'open' && <option value="APPROVE">Approve</option>}
                    {info.state === 'open' && <option value="REQUEST_CHANGES">Request changes</option>}
                </select>
                <button className="gh-primary" disabled={actions.busy || (mode !== 'APPROVE' && !body.trim())}
                    onClick={() => actions.run(info.sha, mode === 'COMMENT' ? { kind: 'comment', body, thread } : { kind: 'review', event: mode, body })}>
                    <i className="codicon codicon-send" />
                    {mode === 'APPROVE' ? 'Submit approval' : mode === 'REQUEST_CHANGES' ? 'Request changes' : thread ? 'Post reply' : 'Post comment'}
                </button>
            </div>
        </div>
        <div className="review-feed-title">
            <strong>Conversation · {visible.length}</strong>
            {comments.some(isBot) && <label><input type="checkbox" checked={hideBots} onChange={e => setHideBots(e.target.checked)} /> Hide bots</label>}
        </div>
        {!visible.length && <p>{comments.length ? 'Bot comments are hidden.' : 'No comments yet.'}</p>}
        {visible.map((comment, index) => {
            const bot = isBot(comment);
            const date = new Date(comment.date);
            return <article className="review-card" key={[comment.author, comment.date, index].join(':')}>
                <div className="review-bar">
                    <i className={'codicon codicon-' + (bot ? 'hubot' : 'account')} />
                    <strong>@{comment.author.replace(/\[bot\]$/, '')}</strong>
                    {bot && <small>Bot</small>}
                    <time dateTime={comment.date}>{Number.isFinite(date.getTime()) && date.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}</time>
                    <button disabled={actions.busy} title={comment.thread ? 'Reply in thread' : 'Reply with mention'} onClick={() => reply(comment)}>
                        <i className="codicon codicon-reply" /> Reply
                    </button>
                </div>
                {comment.path && <div className="review-target"><i className="codicon codicon-file-code" /> {comment.path}</div>}
                <MarkdownPreview markdown={comment.body} />
            </article>;
        })}
    </>;
}
