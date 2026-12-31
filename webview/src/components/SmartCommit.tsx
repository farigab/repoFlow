import { useEffect, useState } from 'react';
import type { ExtensionToWebviewMessage } from '../../../src/shared/protocol';
import { RepoDialog } from './RepoDialog';
import { vscode } from '../vscode';

export function SmartCommit({ root, count, close }: { root: string; count: number; close: () => void }) {
    const [type, setType] = useState('');
    const [scope, setScope] = useState('');
    const [body, setBody] = useState('');
    const [history, setHistory] = useState<string[]>([]);
    const [amend, setAmend] = useState(false);
    const [busy, setBusy] = useState(false);
    const [draft, setDraft] = useState('');
    const [error, setError] = useState('');
    const [request] = useState(() => crypto.randomUUID());
    const prefix = type ? type + (scope.trim() ? '(' + scope.trim() + ')' : '') + ': ' : '';
    useEffect(() => {
        const receive = ({ data }: MessageEvent<ExtensionToWebviewMessage>) => {
            if (data.type !== 'commitReply' || data.payload.request !== request) return;
            const { messages, suggestion, error } = data.payload;
            if (messages) { setHistory(messages); return; }
            setBusy(false);
            if (error) setError(error);
            else if (suggestion) setDraft(suggestion);
            else close();
        };
        window.addEventListener('message', receive);
        vscode.postMessage({ type: 'smartCommit', payload: { root, request, action: 'history' } });
        return () => window.removeEventListener('message', receive);
    }, [root, request, close]);
    const send = (action: 'draft' | 'commit') => {
        setBusy(true);
        setError('');
        vscode.postMessage({ type: 'smartCommit', payload: { root, request, action, message: prefix + body.trim(), amend } });
    };
    return <RepoDialog title="Smart commit" context={count + ' staged'} onClose={close} busy={busy} dismissOnBackdrop={!body}
        action={<button className="dialog-primary" disabled={!count || !body.trim() || busy} onClick={() => send('commit')}>{busy ? 'Working…' : amend ? 'Amend…' : 'Commit'}</button>}>
        <fieldset disabled={busy} className="dialog-section smart-commit">
            <div className="dialog-actions">
                <select aria-label="Commit type" value={type} onChange={e => setType(e.target.value)}>
                    <option value="">Free text</option>
                    {['feat','fix','docs','style','refactor','perf','test','build','ci','chore','revert'].map(t => <option key={t}>{t}</option>)}
                </select>
                {type && <input placeholder="Scope (optional)" value={scope} onChange={e => setScope(e.target.value)} />}
                <select value="" aria-label="Recent messages" onChange={e => { setBody(e.target.value); setType(''); }}>
                    <option disabled value="">Recent messages</option>
                    {history.map(message => <option key={message}>{message}</option>)}
                </select>
            </div>
            <textarea value={body} onChange={e => setBody(e.target.value)} placeholder="Summary and optional description" />
            {prefix && <small>{prefix + body.split('\n')[0]}</small>}
            {draft && <div className="dialog-section"><strong>Copilot suggestion</strong><span>{draft}</span>
                <div className="dialog-actions">
                    <button onClick={() => { setType(''); setBody(draft); setDraft(''); }}>Use suggestion</button>
                    <button onClick={() => setDraft('')}>Dismiss</button>
                </div>
            </div>}
            <div className="dialog-toolbar">
                <label className="dialog-choice"><input type="checkbox" checked={amend} onChange={e => setAmend(e.target.checked)} /> Amend last commit</label>
                <button type="button" disabled={!count} onClick={() => send('draft')}><i className="codicon codicon-sparkle" /> Draft with Copilot</button>
            </div>
            {error && <p role="alert">{error}</p>}
        </fieldset>
    </RepoDialog>;
}
