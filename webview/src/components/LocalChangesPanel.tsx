import { useScrollMemory } from '../hooks/useScrollMemory';
import { useFileWindow } from '../hooks/useFileWindow';
import { vscode } from '../vscode';
import { useEffect, useRef, useState } from 'react';
import { FileIcon } from './FileIcon';
import type { WorkingTreeFile, WorkingTreeStatus } from '../../../src/core/models';

const statuses: Record<string, string> = { M: 'Modified', A: 'Added', D: 'Deleted', R: 'Renamed', C: 'Copied', U: 'Conflict', '?': 'Untracked', T: 'Type changed' };

function splitPath(path: string): { dir: string; name: string } {
    const i = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
    return i === -1 ? { dir: '', name: path } : { dir: path.slice(0, i + 1), name: path.slice(i + 1) };
}

function FolderTree({ groups, active, choose }: { groups: Set<string>; active: string; choose: (path: string) => void }) {
    const children = new Map<string, string[]>();
    for (const path of [...groups].sort()) {
        const parent = path.slice(0, path.lastIndexOf('/', path.length - 2) + 1);
        const items = children.get(parent) ?? [];
        items.push(path);
        children.set(parent, items);
    }
    const render = (folder: string): React.ReactNode => children.get(folder)?.map(path => {
        const name = path.slice(folder.length) || './';
        const button = <button type="button" title={path} aria-pressed={active === path} onClick={event => { event.preventDefault(); choose(path); }}>
            <i className="codicon codicon-folder" /> {name}
        </button>;
        return children.has(path) ? <details key={path}><summary>{button}</summary>{render(path)}</details> : <div key={path}>{button}</div>;
    });
    return <div className="rf-folders"><button aria-pressed={!active} onClick={() => choose('')}>All folders</button>{render('')}</div>;
}

interface FileLinks {
    root: string;
    icons: Record<string, string>;
    onOpen: (path: string) => void;
}

interface LocalChangesPanelProps extends FileLinks {
    status: WorkingTreeStatus;
    onStage: (file: WorkingTreeFile) => void;
    onUnstage: (file: WorkingTreeFile) => void;
    onDiscard: (file: WorkingTreeFile) => void;
    onStageAll: () => void;
    onUnstageAll: () => void;
    onDiscardAll: () => void;
    onCommit: () => void;
}

interface FileSectionProps extends FileLinks {
    query: string;
    grouping: string;
    drag: { current: { paths: string[]; staged: boolean } | null };
    title: string;
    sectionType: 'staged' | 'unstaged' | 'conflicts';
    files: WorkingTreeFile[];
    onPrimaryAction: (file: WorkingTreeFile) => void;
    primaryLabel: string;
    onDiscard: (file: WorkingTreeFile) => void;
}

function FileSection({ grouping, drag, root, title, sectionType, files, onPrimaryAction, primaryLabel, onDiscard, query, icons, onOpen }: FileSectionProps) {
    const [collapsed, setCollapsed] = useState(false);
    const [selection, setSelection] = useState<string[]>([]);
    const [group, setGroup] = useState('');
    const anchor = useRef('');
    const filtered = files.filter(file => file.path.toLowerCase().includes(query));
    const key = (file: WorkingTreeFile) => grouping === 'folder' ? splitPath(file.path).dir || './'
        : splitPath(file.path).name.match(/\.[^.]+$/)?.[0].toLowerCase() || 'No extension';
    const groups = new Set<string>();
    if (grouping) for (const file of filtered) {
        const name = key(file);
        groups.add(name);
        if (grouping === 'folder') for (let i = name.indexOf('/'); i >= 0; i = name.indexOf('/', i + 1)) groups.add(name.slice(0, i + 1));
    }
    const active = groups.has(group) ? group : '';
    const visible = active ? filtered.filter(file => grouping === 'folder' && active !== './' ? file.path.startsWith(active) : key(file) === active) : filtered;
    const { list, start, end, before, after } = useFileWindow(collapsed ? 0 : visible.length);
    const staged = sectionType === 'staged';
    const selectable = sectionType !== 'conflicts';
    const selected = new Set(selection);
    const chosen = visible.filter(f => selected.has(f.path)).map(f => f.path);
    const submit = (paths: string[], fromStage = staged) => {
        vscode.postMessage({ type: 'localBatch', payload: { root, paths, staged: fromStage } });
        setSelection([]);
    };
    const select = (file: WorkingTreeFile, range: boolean) => {
        const first = visible.findIndex(f => f.path === anchor.current);
        const last = visible.indexOf(file);
        if (range && first >= 0) setSelection(visible.slice(Math.min(first, last), Math.max(first, last) + 1).map(f => f.path));
        else {
            anchor.current = file.path;
            if (selected.has(file.path)) selected.delete(file.path); else selected.add(file.path);
            setSelection([...selected]);
        }
    };
    if (!visible.length && !groups.size && (!selectable || query)) return null;
    return <section className={'changes__section changes__section--' + sectionType}
        onDragOver={e => { if (selectable && drag.current && drag.current.staged !== staged) { e.preventDefault(); e.currentTarget.dataset.drop = 'yes'; } }}
        onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) delete e.currentTarget.dataset.drop; }}
        onDrop={e => {
            delete e.currentTarget.dataset.drop;
            if (!selectable || !drag.current || drag.current.staged === staged) return;
            e.preventDefault();
            submit(drag.current.paths, drag.current.staged);
            drag.current = null;
        }}>
        <button className="changes__section-header" aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)}>
            <i className={'codicon codicon-chevron-' + (collapsed ? 'right' : 'down')} />
            {title} <span className="changes__section-count">{visible.length}</span>
        </button>
        {!collapsed && grouping && filtered.length > 0 && <div className="rf-file-tools">
            {grouping === 'folder' ? <FolderTree groups={groups} active={active} choose={value => { setGroup(value); setSelection([]); }} /> :
            <select aria-label={title + ' group'} value={active} onChange={e => { setGroup(e.target.value); setSelection([]); }}>
                <option value="">All groups</option>
                {[...groups].sort().map(name => <option key={name} value={name}>{name}</option>)}
            </select>}
            {active && selectable && <button onClick={() => submit(visible.map(f => f.path))}>{primaryLabel} group ({visible.length})</button>}
        </div>}
        {!collapsed && !!chosen.length && <div className="rf-file-tools rf-selection">
            <button onClick={() => submit(chosen)}>{primaryLabel} selected ({chosen.length})</button>
            <button onClick={() => setSelection([])}>Clear</button>
        </div>}
        {!collapsed && <div ref={list} className="changes__list" role="list">
            {before > 0 && <div aria-hidden="true" style={{ height: before }} />}
            {visible.slice(start, end).map((file, index) => {
                const code = sectionType === 'conflicts' ? 'U' : (staged ? file.indexStatus : file.workTreeStatus).trim() || '?';
                const { dir, name } = splitPath(file.path);
                const deleted = file.workTreeStatus === 'D' || (staged && code === 'D');
                return <div key={file.path} role="listitem" aria-posinset={start + index + 1} aria-setsize={visible.length} className="change-item" data-selected={selected.has(file.path)} draggable={selectable}
                    onDragStart={e => {
                        if (!selectable) return;
                        drag.current = { staged, paths: selected.has(file.path) ? chosen : [file.path] };
                        e.dataTransfer.setData('application/x-repoflow-files', 'internal');
                        e.dataTransfer.effectAllowed = 'move';
                    }} onDragEnd={() => { drag.current = null; setSelection([]); }}>
                    {selectable && <input type="checkbox" aria-label={'Select ' + file.path} checked={selected.has(file.path)}
                        onChange={e => select(file, (e.nativeEvent as MouseEvent).shiftKey)} />}
                    <button className="change-item__info" disabled={deleted} title={file.path} onClick={e => selectable && (e.shiftKey || e.ctrlKey || e.metaKey) ? select(file, e.shiftKey) : onOpen(file.path)}>
                        <FileIcon path={file.path} icons={icons} />
                        <strong>{name}</strong>
                        {dir && <span>{dir.slice(0, -1)}</span>}
                    </button>
                    <div className="change-item__actions">
                        {sectionType === 'unstaged' && code === '?' && file.path !== '.gitignore' &&
                            <button title="Add to .gitignore…" aria-label={'Ignore ' + file.path}
                                onClick={() => vscode.postMessage({ type: 'workspaceTool', payload: { root, tool: 'ignore', path: file.path.replace(/\/$/, '') } })}>
                                <i className="codicon codicon-exclude" />
                            </button>}
                        {sectionType !== 'conflicts' && <button title={staged ? 'Open staged diff · Unstage selected ranges' : 'Open diff · Stage selected ranges'} aria-label={'Open changes for ' + file.path}
                            onClick={() => vscode.postMessage({ type: 'workspaceTool', payload: { root, tool: 'stage', path: file.path, staged } })}><i className="codicon codicon-diff" /></button>}
                        <button title={primaryLabel} aria-label={primaryLabel + ' ' + file.path} onClick={() => onPrimaryAction(file)}>
                            <i className={'codicon codicon-' + (staged ? 'remove' : 'add')} />
                        </button>
                        <button title="Discard changes" aria-label={'Discard changes to ' + file.path} onClick={() => onDiscard(file)}>
                            <i className="codicon codicon-discard" />
                        </button>
                    </div>
                    <strong className="change-code" data-code={code} title={statuses[code] ?? code}>{code}</strong>
                </div>;
            })}
            {after > 0 && <div aria-hidden="true" style={{ height: after }} />}
        </div>}
    </section>;
}

export function LocalChangesPanel({ root, status, icons, onOpen, onStage, onUnstage, onDiscard, onStageAll, onUnstageAll, onDiscardAll, onCommit }: LocalChangesPanelProps) {
    const [grouping, setGrouping] = useState('');
    const [stats, setStats] = useState('');
    const request = useRef('');
    const drag = useRef<{ paths: string[]; staged: boolean } | null>(null);
    useEffect(() => {
        request.current = '';
        setStats('');
        const receive = (event: MessageEvent) => {
            if (event.data?.type === 'changeTotals' && event.data.payload.request === request.current) setStats(event.data.payload.summary);
        };
        window.addEventListener('message', receive);
        return () => window.removeEventListener('message', receive);
    }, [status]);
    const [filter, setFilter] = useState('');
    const scroll = useScrollMemory(JSON.stringify(['local', root, grouping, filter]));
    const query = filter.trim().toLowerCase();
    const paths = new Set([...status.staged, ...status.unstaged, ...status.conflicted].map(file => file.path));
    const totalChanges = paths.size;
    const matches = query ? [...paths].filter(path => path.toLowerCase().includes(query)).length : totalChanges;
    const links = { grouping, drag, root, icons, onOpen, query };
    const conflictedPaths = new Set(status.conflicted.map((file) => file.path));
    const stageableCount = status.unstaged.filter((file) => !conflictedPaths.has(file.path)).length;

    return (
        <section className="changes panel" onDragStart={e => { if (drag.current) e.currentTarget.dataset.drag = drag.current.staged ? 'unstage' : 'stage'; }}
            onDragEnd={e => { delete e.currentTarget.dataset.drag; drag.current = null; }}
            onDrop={e => { delete e.currentTarget.dataset.drag; }}>
            <div className="rf-drop" onDragOver={e => { if (drag.current) e.preventDefault(); }} onDrop={e => {
                if (!drag.current) return;
                e.preventDefault();
                vscode.postMessage({ type: 'localBatch', payload: { root, ...drag.current } });
                drag.current = null;
            }} />
            <header className="panel__header">
                <div className="changes__header-identity">
                    <span className="panel__eyebrow">Working Tree</span>
                    <div className="changes__title-row">
                        <h2>Local Changes</h2>
                        {status.currentBranch && (
                            <span className="changes__branch-chip" title={status.currentBranch}><i className="codicon codicon-git-branch" /> {status.currentBranch}</span>
                        )}
                    </div>
                </div>
                <button type="button" className="changes__commit-btn" onClick={onCommit} disabled={status.staged.length === 0}>
                    <i className="codicon codicon-check" aria-hidden="true" />
                    Commit
                </button>
            </header>

            <div className="changes__summary">
                <label><i className="codicon codicon-search" /><input type="search" placeholder="Filter files…" aria-label="Filter files" value={filter} onChange={e => setFilter(e.target.value)} /></label>
                <span>{query && matches + ' of '}{totalChanges} {totalChanges === 1 ? 'file' : 'files'}</span>
                <span title="Ahead" aria-label={status.ahead + ' ahead'}>↑ {status.ahead}</span>
                <span title="Behind" aria-label={status.behind + ' behind'}>↓ {status.behind}</span>
            </div>
            {totalChanges > 0 && <div className="rf-file-tools">
                <select aria-label="Group changes" value={grouping} onChange={e => setGrouping(e.target.value)}>
                    <option value="">List</option><option value="folder">By folder</option><option value="type">By file type</option>
                </select>
                <button title="Tracked files only" onClick={() => { request.current = crypto.randomUUID(); vscode.postMessage({ type: 'changeStats', payload: { root, request: request.current } }); }}>
                    <i className="codicon codicon-diff" /> Diff stats
                </button>
                {stats && <small role="status">{stats}</small>}
            </div>}
            {totalChanges > 0 && !query ? (
                <div className="changes__bulk-actions" aria-label="Actions for all local changes">
                    <button type="button" onClick={onStageAll} disabled={stageableCount === 0}>
                        <i className="codicon codicon-add" aria-hidden="true" /> Stage all
                    </button>
                    <button type="button" onClick={onUnstageAll} disabled={status.staged.length === 0}>
                        <i className="codicon codicon-remove" aria-hidden="true" /> Unstage all
                    </button>
                    <button type="button" className="changes__bulk-discard" onClick={onDiscardAll}>
                        <i className="codicon codicon-trash" aria-hidden="true" /> Discard all
                    </button>
                </div>
            ) : null}

            <div className="changes-scroll" ref={scroll}>
            {query && totalChanges > 0 && !matches && <p className="changes__empty">No matching files</p>}
            <FileSection {...links} title="Conflicts" sectionType="conflicts" files={status.conflicted} onPrimaryAction={onStage} primaryLabel="Stage" onDiscard={onDiscard} />
            {totalChanges > 0 && <FileSection {...links} title="Staged" sectionType="staged" files={status.staged} onPrimaryAction={onUnstage} primaryLabel="Unstage" onDiscard={onDiscard} />}
            {totalChanges > 0 && <FileSection {...links} title="Unstaged" sectionType="unstaged" files={status.unstaged} onPrimaryAction={onStage} primaryLabel="Stage" onDiscard={onDiscard} />}
            </div>
            {totalChanges === 0 ? (
                <div className="changes__empty">
                    <i className="codicon codicon-check" aria-hidden="true" />
                    <span>Working tree clean</span>
                </div>
            ) : null}
        </section>
    );
}
