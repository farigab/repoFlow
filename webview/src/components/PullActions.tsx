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
    return <>
        <div className="pr-editor">
            <select aria-label="Review action" value={mode} disabled={actions.busy || !!thread} onChange={event => setMode(event.target.value as typeof mode)}>
                <option value="COMMENT">{thread ? 'Reply to review thread' : 'Comment'}</option>
                {info.state === 'open' && <option value="APPROVE">Approve</option>}
                {info.state === 'open' && <option value="REQUEST_CHANGES">Request changes</option>}
            </select>
            {thread && <button onClick={() => setThread(undefined)}>Cancel reply</button>}
            <textarea aria-label="Review message" ref={editor} disabled={actions.busy} value={body} onChange={event => setBody(event.target.value)}
                placeholder={mode === 'APPROVE' ? 'Optional review message' : 'Write a message in Markdown…'} />
            <button className="gh-primary" disabled={actions.busy || (mode !== 'APPROVE' && !body.trim())}
                onClick={() => actions.run(info.sha, mode === 'COMMENT' ? { kind: 'comment', body, thread } : { kind: 'review', event: mode, body })}>
                {mode === 'APPROVE' ? 'Submit approval' : mode === 'REQUEST_CHANGES' ? 'Request changes' : thread ? 'Post reply' : 'Post comment'}
            </button>
        </div>
        {comments.map((comment, index) => <section key={index}>
            <strong>@{comment.author}</strong> · {new Date(comment.date).toLocaleString('en-US')} {comment.path}
            <MarkdownPreview markdown={comment.body} />
            <button disabled={actions.busy} onClick={() => {
                setMode('COMMENT');
                setThread(comment.thread);
                setBody(previous => previous || (comment.thread ? '' : '@' + comment.author + ' '));
                editor.current?.focus();
            }}>{comment.thread ? 'Reply in thread' : 'Reply with mention'}</button>
        </section>)}
    </>;
}
