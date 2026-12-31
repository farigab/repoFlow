import { useFileWindow } from '../hooks/useFileWindow';
import { vscode } from '../vscode';
import { useState } from 'react';
import { FileIcon } from './FileIcon';
import type { WorkingTreeFile, WorkingTreeStatus } from '../../../src/core/models';

const statuses: Record<string, string> = { M: 'Modified', A: 'Added', D: 'Deleted', R: 'Renamed', C: 'Copied', U: 'Conflict', '?': 'Untracked', T: 'Type changed' };

function splitPath(path: string): { dir: string; name: string } {
    const i = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
    return i === -1 ? { dir: '', name: path } : { dir: path.slice(0, i + 1), name: path.slice(i + 1) };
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
    title: string;
    sectionType: 'staged' | 'unstaged' | 'conflicts';
    files: WorkingTreeFile[];
    onPrimaryAction: (file: WorkingTreeFile) => void;
    primaryLabel: string;
    onDiscard: (file: WorkingTreeFile) => void;
}

function FileSection({ root, title, sectionType, files, onPrimaryAction, primaryLabel, onDiscard, query, icons, onOpen }: FileSectionProps) {
    const [collapsed, setCollapsed] = useState(false);
    const visible = files.filter(file => file.path.toLowerCase().includes(query));
    const { list, start, end, before, after } = useFileWindow(collapsed ? 0 : visible.length);
    if (!visible.length) return null;
    const staged = sectionType === 'staged';
    return <section className={'changes__section changes__section--' + sectionType}>
        <button className="changes__section-header" aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)}>
            <i className={'codicon codicon-chevron-' + (collapsed ? 'right' : 'down')} />
            {title} <span className="changes__section-count">{visible.length}</span>
        </button>
        {!collapsed && <div ref={list} className="changes__list" role="list">
            {before > 0 && <div aria-hidden="true" style={{ height: before }} />}
            {visible.slice(start, end).map((file, index) => {
                const code = sectionType === 'conflicts' ? 'U' : (staged ? file.indexStatus : file.workTreeStatus).trim() || '?';
                const { dir, name } = splitPath(file.path);
                const deleted = file.workTreeStatus === 'D' || (staged && code === 'D');
                return <div key={file.path} role="listitem" aria-posinset={start + index + 1} aria-setsize={visible.length} className="change-item">
                    <button className="change-item__info" disabled={deleted} title={file.path} onClick={() => onOpen(file.path)}>
                        <FileIcon path={file.path} icons={icons} />
                        <strong>{name}</strong>
                        {dir && <span>{dir.slice(0, -1)}</span>}
                    </button>
                    <div className="change-item__actions">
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
    const [filter, setFilter] = useState('');
    const query = filter.trim().toLowerCase();
    const paths = new Set([...status.staged, ...status.unstaged, ...status.conflicted].map(file => file.path));
    const totalChanges = paths.size;
    const matches = query ? [...paths].filter(path => path.toLowerCase().includes(query)).length : totalChanges;
    const links = { root, icons, onOpen, query };
    const conflictedPaths = new Set(status.conflicted.map((file) => file.path));
    const stageableCount = status.unstaged.filter((file) => !conflictedPaths.has(file.path)).length;

    return (
        <section className="changes panel">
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

            <div className="changes-scroll">
            {query && totalChanges > 0 && !matches && <p className="changes__empty">No matching files</p>}
            <FileSection {...links} title="Conflicts" sectionType="conflicts" files={status.conflicted} onPrimaryAction={onStage} primaryLabel="Stage" onDiscard={onDiscard} />
            <FileSection {...links} title="Staged" sectionType="staged" files={status.staged} onPrimaryAction={onUnstage} primaryLabel="Unstage" onDiscard={onDiscard} />
            <FileSection {...links} title="Unstaged" sectionType="unstaged" files={status.unstaged} onPrimaryAction={onStage} primaryLabel="Stage" onDiscard={onDiscard} />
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
