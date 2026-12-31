import { ViewState } from './ViewState';
import { useEffect, useRef, useState, useMemo } from 'react';
import type { ExtensionToWebviewMessage, GitHubRemote, PullFile, PullAction, ReviewProgress } from '../../../src/shared/protocol';
import { MarkdownPreview } from './MarkdownPreview';
import { FileIcon } from './FileIcon';
import { vscode } from '../vscode';
import './pullFiles.css';

interface Props { onViewed?: () => void; number?: number; files: PullFile[]; repo: GitHubRemote; base: string; head?: string }
const codes: Record<string, string> = { added: 'A', modified: 'M', removed: 'D', renamed: 'R', copied: 'C', changed: 'M' };

function groupFiles(files: PullFile[], prefix: string) {
    const folders = new Map<string, PullFile[]>();
    const leaves: PullFile[] = [];
    for (const file of files) {
        const rest = file.filename.slice(prefix.length);
        const slash = rest.indexOf('/');
        if (slash < 0) leaves.push(file);
        else {
            const folder = rest.slice(0, slash);
            if (!folders.has(folder)) folders.set(folder, []);
            folders.get(folder)!.push(file);
        }
    }
    return { folders, leaves };
}

function treeOrder(files: PullFile[], prefix = ''): PullFile[] {
    const { folders, leaves } = groupFiles(files, prefix);
    return [...Array.from(folders, ([folder, children]) => treeOrder(children, prefix + folder + '/')).flat(), ...leaves];
}

function Tree({ files, prefix, row, expanded }: { expanded: boolean; files: PullFile[]; prefix: string; row: (file: PullFile) => React.ReactNode }) {
    const { folders, leaves } = groupFiles(files, prefix);
    return <>
        {Array.from(folders, ([folder, children]) => <details open={expanded} key={folder} className="pf-folder">
            <summary><i className="codicon codicon-chevron-right" /><i className="codicon codicon-folder" />
                {folder} <span>{children.length}</span>
            </summary>
            <div><Tree expanded={expanded} files={children} prefix={prefix + folder + '/'} row={row} /></div>
        </details>)}
        {leaves.map(row)}
    </>;
}

// Keep lightweight slots in the tree so native folder collapse and variable patch heights still work.
const visibility = new WeakMap<Element, (visible: boolean) => void>();
function FileSlot({ observer, pinned, render }: { observer: IntersectionObserver; pinned: boolean; render: () => React.ReactNode }) {
    const slot = useRef<HTMLDivElement>(null);
    const [visible, setVisible] = useState(false);
    const [focused, setFocused] = useState(false);
    useEffect(() => {
        const node = slot.current!;
        visibility.set(node, setVisible);
        observer.observe(node);
        return () => { visibility.delete(node); observer.unobserve(node); };
    }, [observer]);
    const show = visible || focused || pinned;
    return <div ref={slot} className="pf-slot" onFocus={() => setFocused(true)}
        onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false); }}>
        {show && render()}
    </div>;
}

export function PullFiles({ onViewed, files, repo, base, head, number }: Props) {
    const [query, setQuery] = useState('');
    const [status, setStatus] = useState('');
    const [expandedAll, setExpandedAll] = useState(true);
    const [onlyNew, setOnlyNew] = useState(false);
    const [onlyThreads, setOnlyThreads] = useState(false);
    const [progress, setProgress] = useState<ReviewProgress>();
    const [sync, setSync] = useState(0);
    const [syncing, setSyncing] = useState(false);
    const [notice, setNotice] = useState('');
    const [audit, setAudit] = useState<{ path: string; text: string }>();
    const [discussion, setDiscussion] = useState('');
    const [tree, setTree] = useState(true);
    const [preview, setPreview] = useState('');
    const [optimistic, setOptimistic] = useState<{ path: string; viewed: boolean }>();
    const [busy, setBusy] = useState('');
    const [error, setError] = useState<{ path: string; message: string }>();
    const active = useRef<{ request: string; path: string } | null>(null);
    useEffect(() => {
        if (!number || !head) return;
        setSyncing(true);
        const request = crypto.randomUUID();
        const listener = ({ data }: MessageEvent<ExtensionToWebviewMessage>) => {
            if (data.type === 'reviewThreadChanged' && data.payload.number === number && data.payload.slug === repo.slug) {
                setSync(value => value + 1);
            }
            if (data.type !== 'githubComposeResult' || data.payload.request !== request) return;
            setSyncing(false);
            const result = data.payload.result;
            if ('progress' in result) {
                setProgress(result.progress);
                setNotice('');
            } else if ('error' in result) setNotice(result.error);
        };
        window.addEventListener('message', listener);
        vscode.postMessage({ type: 'githubCompose', payload: { repo, request, input: { action: 'progress', number, head } } });
        return () => {
            window.removeEventListener('message', listener);
            vscode.postMessage({ type: 'cancelGitHubRead', payload: { request } });
        };
    }, [repo, number, head, sync]);
    useEffect(() => {
        const receive = ({ data }: MessageEvent<ExtensionToWebviewMessage>) => {
            if (data.type !== 'githubComposeResult' || data.payload.request !== active.current?.request) return;
            const path = active.current.path;
            active.current = null;
            setBusy('');
            setOptimistic(undefined);
            const result = data.payload.result;
            if ('error' in result) setError({ path, message: result.error });
            else if ('viewed' in result) {
                onViewed?.();
                setProgress(previous => {
                    if (!previous) return previous;
                    const viewed = new Set(previous.viewed);
                    if (result.viewed) viewed.add(path); else viewed.delete(path);
                    return { ...previous, viewed: [...viewed] };
                });
            }
            else if ('audit' in result) setAudit({ path, text: result.audit });
            else if ('completed' in result && result.completed === 'Path copied') setNotice(result.completed);

        };
        window.addEventListener('message', receive);
        return () => window.removeEventListener('message', receive);
    }, [onViewed]);
    useEffect(() => {
        if (notice !== 'Path copied') return;
        const timer = window.setTimeout(() => setNotice(''), 1800);
        return () => window.clearTimeout(timer);
    }, [notice]);
    const send = (filename: string, input: PullAction) => {
        if (active.current) return;
        active.current = { request: crypto.randomUUID(), path: filename };
        if (input.action === 'viewed') setOptimistic({ path: filename, viewed: input.viewed });
        setBusy(filename);
        setError(undefined);
        vscode.postMessage({ type: 'githubCompose', payload: { repo, request: active.current.request, input } });
    };
    const viewed = new Set(progress?.viewed);
    if (optimistic) {
        if (optimistic.viewed) viewed.add(optimistic.path); else viewed.delete(optimistic.path);
    }
    const count = files.filter(file => viewed.has(file.filename)).length;
    const unresolved = new Set(progress?.threads.map(thread => thread.path));
    const term = query.trim().toLowerCase();
    const visible = files.filter(file => (!status || file.status === status) &&
        (!onlyNew || !viewed.has(file.filename)) && (!onlyThreads || unresolved.has(file.filename)) &&
        [file.filename, file.previous_filename].some(path => path?.toLowerCase().includes(term)));
    const ref = ({ filename, previous_filename, status, sha }: PullFile) => ({ filename, previous_filename, status, sha });
    const open = (file: PullFile, image = false) => send(file.filename, {
        action: 'fileDiff', base, head, number, image, file: ref(file), sequence: (tree ? treeOrder(visible) : visible).map(ref)
    });
    const large = visible.length > 100;
    const observer = useMemo(() => large && typeof IntersectionObserver !== 'undefined' ? new IntersectionObserver(entries => {
        for (const entry of entries) visibility.get(entry.target)?.(entry.isIntersecting);
    }, { rootMargin: '600px 0px' }) : undefined, [large]);
    useEffect(() => () => observer?.disconnect(), [observer]);
    const row = (file: PullFile) => observer ? <FileSlot key={file.filename} observer={observer}
        pinned={[discussion, preview, error?.path, audit?.path].includes(file.filename)} render={() => render(file)} /> : render(file);
    const render = (file: PullFile) => {
        const path = file.filename;
        const threads = progress?.threads.filter(thread => thread.path === path) ?? [];
        const code = codes[file.status] ?? 'M';
        const slash = path.lastIndexOf('/');
        const expanded = preview === path;
        return <div key={path}>
            <div className="pf-line" data-viewed={viewed.has(path)}>
                {number && head && <input type="checkbox" checked={viewed.has(path)} disabled={!progress || syncing || !!busy}
                    aria-label={'Viewed: ' + path} title="Mark as viewed on GitHub"
                    onChange={event => send(path, { action: 'viewed', number, head, path, viewed: event.target.checked })} />}

                <button type="button" className="pf-file" onClick={() => open(file)} aria-disabled={!!busy}
                    title={'Open diff in VS Code · ' + path} aria-label={'Open diff in VS Code for ' + path + ', ' + file.status}>
                    <FileIcon path={path} />
                    <span className={'status-badge status-badge--' + code.toLowerCase()} title={file.status}>{code}</span>
                    <span className="pf-name">{path.slice(slash + 1)}</span>
                    {file.previous_filename ? <span className="pf-path">from {file.previous_filename}</span>
                        : !tree && slash >= 0 && <span className="pf-path">{path.slice(0, slash)}</span>}
                    <span className="file-card__stats--add">+{file.additions}</span>
                    <span className="file-card__stats--del">−{file.deletions}</span>
                    <i className={busy === path ? 'codicon codicon-loading codicon-modifier-spin' : 'codicon codicon-diff'} />
                </button>
                {threads.length > 0 && <button type="button" title="Unresolved threads" aria-expanded={discussion === path}
                    onClick={() => setDiscussion(discussion === path ? '' : path)}><i className="codicon codicon-comment" />{threads.length}</button>}
                {/\.svg$/i.test(path) && <button type="button" title="Compare images" aria-label="Compare images" onClick={() => open(file, true)}><i className="codicon codicon-file-media" /></button>}
                <button type="button" title="Copy file path" aria-label={'Copy path for ' + path} onClick={() => send(path, { action: 'copyPath', path })}><i className="codicon codicon-copy" /></button>
                {file.patch && <button type="button" disabled={!!busy} title="Review this patch with Copilot" aria-label={'Review ' + path + ' with Copilot'}
                    onClick={() => send(path, { action: 'reviewFile', path, patch: file.patch! })}><i className="codicon codicon-sparkle" /></button>}
                <button type="button" title="Preview patch" aria-label={'Preview patch for ' + path}
                    aria-expanded={expanded} onClick={() => setPreview(expanded ? '' : path)}>
                    <i className={'codicon codicon-chevron-' + (expanded ? 'up' : 'down')} />
                </button>
            </div>
            {discussion === path && threads.map(thread => <section key={thread.id} className="pf-note">
                <strong>Unresolved · {thread.isOutdated ? 'Outdated' : thread.line ? 'Line ' + thread.line : 'File'}</strong>
                {thread.comments.map(comment => <p key={comment.databaseId}><b>@{comment.author?.login ?? 'ghost'}</b> {comment.body}</p>)}
            </section>)}
            {audit?.path === path && <section className="pf-note">
                <button type="button" onClick={() => setAudit(undefined)}>Dismiss review</button>
                <strong>Copilot review · patch preview</strong><MarkdownPreview markdown={audit.text} />
            </section>}
            {error?.path === path && <p role="alert">{error.message}</p>}
            {expanded && <pre>{file.patch ? file.patch.split('\n').map((line, i) =>
                <span key={i} data-change={line[0]}>{line + '\n'}</span>) : 'No text patch available.'}
                {file.patch?.length === 12000 && 'Preview truncated. Open the native diff for the full file.'}</pre>}
        </div>;
    };
    return <div className="pf" onKeyDown={event => {
        if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key) || !(event.target instanceof Element) || !event.target.matches('.pf-file')) return;
        const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(observer ? '.pf-slot' : '.pf-file')).filter(button => button.getClientRects().length);
        const index = buttons.indexOf((observer ? event.target.closest<HTMLElement>('.pf-slot') : event.target as HTMLElement)!);
        const target = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : index + (event.key === 'ArrowUp' ? -1 : 1);
        event.preventDefault();
        const slot = buttons[target];
        if (!slot) return;
        if (!observer) { slot.focus(); return; }
        slot.scrollIntoView({ block: 'nearest' });
        visibility.get(slot)?.(true);
        requestAnimationFrame(() => slot.querySelector<HTMLButtonElement>('.pf-file')?.focus());
    }}>
        {number && <div className="pf-progress">
            <progress value={count} max={files.length || 1} aria-label="Review progress" />
            <strong>{progress ? count + '/' + files.length + ' viewed · ' + Math.round(100 * count / (files.length || 1)) + '%' : 'Review progress'}</strong>
            <label><input type="checkbox" disabled={!progress} checked={onlyNew} onChange={e => setOnlyNew(e.target.checked)} /> Show unreviewed only</label>
            <label><input type="checkbox" disabled={!progress} checked={onlyThreads} onChange={e => setOnlyThreads(e.target.checked)} /> Unresolved ({progress?.threads.length ?? 0})</label>
            <button type="button" title="Sync with GitHub" aria-label="Sync with GitHub" disabled={!!busy || syncing} onClick={() => setSync(value => value + 1)}><i className={'codicon codicon-sync' + (syncing ? ' codicon-modifier-spin' : '')} /></button>
        </div>}
        {notice && (notice === 'Path copied' ? <p role="status">{notice}</p>
            : <ViewState error message={notice} action={() => { setNotice(''); setSync(value => value + 1); }} />)}
        <div className="pf-tools">
            <input type="search" placeholder="Filter files by path" aria-label="Filter files by path" value={query} onChange={event => { setQuery(event.target.value); setExpandedAll(true); }} />
            <select aria-label="Filter by change type" value={status} onChange={e => setStatus(e.target.value)}>
                <option value="">All changes</option>
                {[...new Set(files.map(file => file.status))].sort().map(value => <option value={value} key={value}>{value[0].toUpperCase() + value.slice(1)}</option>)}
            </select>
            <span>{visible.length} {visible.length === 1 ? 'file' : 'files'}</span>
            <span className="file-card__stats--add">+{visible.reduce((sum, file) => sum + file.additions, 0)}</span>
            <span className="file-card__stats--del">−{visible.reduce((sum, file) => sum + file.deletions, 0)}</span>
            {tree && <button type="button" title={expandedAll ? 'Collapse all' : 'Expand all'} aria-label={expandedAll ? 'Collapse all' : 'Expand all'}
                onClick={() => setExpandedAll(!expandedAll)}><i className={'codicon codicon-' + (expandedAll ? 'collapse-all' : 'expand-all')} /></button>}
            <button type="button" title="Tree view" aria-label="Tree view" aria-pressed={tree} onClick={() => setTree(true)}><i className="codicon codicon-list-tree" /></button>
            <button type="button" title="List view" aria-label="List view" aria-pressed={!tree} onClick={() => setTree(false)}><i className="codicon codicon-list-flat" /></button>
        </div>
        {!visible.length ? <ViewState icon="files" message={files.length ? 'No matching files.' : 'No files changed.'}
            label="Clear filters" action={files.length ? () => { setQuery(''); setStatus(''); setOnlyNew(false); setOnlyThreads(false); } : undefined} /> : tree ? <Tree expanded={expandedAll} key={term + expandedAll} prefix="" files={visible} row={row} /> : visible.map(row)}
    </div>;
}
