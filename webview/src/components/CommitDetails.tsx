import { useEffect, useMemo, useState } from 'react';
import type { CommitAnalysisMode, CommitAnalysisModelOption, CommitAnalysisResult, CommitDetail, CommitFileChange } from '../../../src/core/models';

type CommitAnalysisViewState =
    | { status: 'idle' }
    | { status: 'loading' }
    | { status: 'success'; result: CommitAnalysisResult }
    | { status: 'error'; message: string };

interface CommitDetailsProps {
    fileThemeIcons: Record<string, string>;
    detail: CommitDetail | null;
    repoRoot?: string;
    analysisMode: CommitAnalysisMode;
    analysisModelSelection: string;
    analysisModelOptions: CommitAnalysisModelOption[];
    analysisState: CommitAnalysisViewState;
    onChangeAnalysisMode: (mode: CommitAnalysisMode) => void;
    onChooseAnalysisModel: () => void;
    onAnalyze: (detail: CommitDetail, mode: CommitAnalysisMode) => void;
    onCopyAnalysis: (result: CommitAnalysisResult) => void;
    onInsertAnalysisNote: (detail: CommitDetail, result: CommitAnalysisResult) => void;
    onOpenDiff: (file: CommitFileChange, detail: CommitDetail) => void;
    onClose: () => void;
}

const ANALYSIS_KEYWORDS = [
    { pattern: /\bbreaking changes?\b/gi, className: 'details__keyword details__keyword--breaking' },
    { pattern: /\brenam(?:e|ed|es|ing)\b/gi, className: 'details__keyword details__keyword--rename' },
    { pattern: /\btests?\b|\btesting\b/gi, className: 'details__keyword details__keyword--test' },
    { pattern: /\brisks?\b|\brisky\b/gi, className: 'details__keyword details__keyword--risk' }
];

const fullDateFormatter = new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
});

function formatFullDate(input: string): string {
    return fullDateFormatter.format(new Date(input));
}

interface DirNode {
    children: Map<string, DirNode>;
    files: CommitFileChange[];
}

function buildTree(files: CommitFileChange[]): DirNode {
    const root: DirNode = { children: new Map(), files: [] };
    for (const file of files) {
        const segments = file.path.split('/');
        let node = root;
        for (let i = 0; i < segments.length - 1; i++) {
            const seg = segments[i];
            if (!node.children.has(seg)) {
                node.children.set(seg, { children: new Map(), files: [] });
            }
            node = node.children.get(seg)!;
        }
        node.files.push(file);
    }
    return root;
}

interface FolderGroupProps {
    labelParts: string[];
    node: DirNode;
    depth: number;
    detail: CommitDetail;
    onOpenDiff: (file: CommitFileChange, detail: CommitDetail) => void;
    fileThemeIcons: Record<string, string>;
    expansionRevision: number;
    expandFolders: boolean;
    forceExpanded: boolean;
}

function compressFolder(labelParts: string[], node: DirNode): { labelParts: string[]; node: DirNode } {
    let currentLabelParts = labelParts;
    let currentNode = node;

    while (currentNode.files.length === 0 && currentNode.children.size === 1) {
        const [childName, childNode] = [...currentNode.children.entries()][0];
        currentLabelParts = [...currentLabelParts, childName];
        currentNode = childNode;
    }

    return { labelParts: currentLabelParts, node: currentNode };
}

function getFileIconClass(path: string): string {
    const extension = path.split('/').at(-1)?.split('.').at(-1)?.toLowerCase() ?? '';
    if (['ts', 'tsx', 'java', 'class', 'kt', 'kts', 'cs', 'cpp', 'cc', 'h', 'hpp', 'rs', 'go'].includes(extension)) return 'codicon-symbol-class';
    if (['js', 'jsx', 'mjs', 'cjs', 'vue', 'svelte', 'py', 'rb', 'php', 'sh'].includes(extension)) return 'codicon-file-code';
    if (['css', 'scss', 'sass', 'less'].includes(extension)) return 'codicon-symbol-color';
    if (['json', 'jsonc'].includes(extension)) return 'codicon-json';
    if (['html', 'htm', 'xml', 'svg'].includes(extension)) return 'codicon-code';
    if (['md', 'mdx', 'txt', 'rst'].includes(extension)) return 'codicon-file-text';
    if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'ico'].includes(extension)) return 'codicon-file-media';
    if (extension === 'pdf') return 'codicon-file-pdf';
    if (['zip', 'gz', 'tar', '7z'].includes(extension)) return 'codicon-file-zip';
    return 'codicon-file';
}

function getSafeThemeIcon(value: string | undefined): string | undefined {
    if (!value || !/^data:image\/(?:png|gif|jpeg|webp);base64,[a-z\d+/]+={0,2}$/i.test(value)) return undefined;
    return value;
}

function renderCommitFile(
    file: CommitFileChange,
    detail: CommitDetail,
    onOpenDiff: (file: CommitFileChange, detail: CommitDetail) => void,
    fileThemeIcons: Record<string, string>
) {
    const filename = file.path.split('/').at(-1) ?? file.path;
    const extension = filename.includes('.') ? filename.split('.').at(-1)!.toLowerCase() : '';
    const origFilename = file.originalPath ? (file.originalPath.split('/').at(-1) ?? file.originalPath) : null;
    const themedIcon = getSafeThemeIcon(fileThemeIcons[`name:${filename.toLowerCase()}`] ?? fileThemeIcons[`ext:${extension}`]);

    return (
        <button
            key={`${detail.hash}-${file.path}`}
            type="button"
            className="file-card"
            onClick={() => onOpenDiff(file, detail)}
        >
            {themedIcon ? <img className="file-card__theme-icon" src={themedIcon} aria-hidden="true" /> : <i className={`codicon ${getFileIconClass(file.path)}`} aria-hidden="true" />}
            <span className={`status-badge status-badge--${file.status.toLowerCase()}`} title={`${file.status} file`} aria-label={`${file.status} file`}>{file.status}</span>
            <span className="file-card__path">
                {origFilename ? <span className="file-card__rename">{origFilename} {'->'} </span> : null}
                <strong>{filename}</strong>
            </span>
            <span className="file-card__stats">
                <span className="file-card__stats--add">+{file.additions}</span>
                <span className="file-card__stats--del">-{file.deletions}</span>
            </span>
        </button>
    );
}

interface AnalysisSection {
    title: string;
    items: string[];
}

function parseAnalysisSections(content: string): AnalysisSection[] {
    const normalized = content.replace(/\r\n/g, '\n').trim();
    if (!normalized) {
        return [];
    }

    const sections: AnalysisSection[] = [];
    let current: AnalysisSection | null = null;

    for (const rawLine of normalized.split('\n')) {
        const line = rawLine.trim();
        if (!line) {
            continue;
        }

        const headingMatch = /^(?:##\s+|)(Summary|What Changed|Risks|Validation|Suggested Follow-up):?$/i.exec(line);
        if (headingMatch) {
            current = { title: headingMatch[1], items: [] };
            sections.push(current);
            continue;
        }

        if (!current) {
            continue;
        }

        current.items.push(line.replace(/^[-*]\s+/, ''));
    }

    return sections.filter((section) => section.items.length > 0);
}

function renderStructuredAnalysis(content: string) {
    const sections = parseAnalysisSections(content);
    if (sections.length === 0) {
        return <pre className="details__analysis-content">{highlightAnalysisText(content)}</pre>;
    }

    return (
        <div className="details__analysis-sections">
            {sections.map((section) => (
                <section key={section.title} className="details__analysis-section">
                    <h4>{section.title}</h4>
                    <ul>
                        {section.items.map((item) => <li key={`${section.title}-${item}`}>{highlightAnalysisText(item)}</li>)}
                    </ul>
                </section>
            ))}
        </div>
    );
}

function findKeywordMatch(text: string, startIndex: number): { index: number; length: number; value: string; className: string } | null {
    let bestMatch: { index: number; length: number; value: string; className: string } | null = null;

    for (const keyword of ANALYSIS_KEYWORDS) {
        keyword.pattern.lastIndex = 0;
        const slice = text.slice(startIndex);
        const match = keyword.pattern.exec(slice);
        if (!match || match.index < 0) {
            continue;
        }

        const candidate = {
            index: startIndex + match.index,
            length: match[0].length,
            value: match[0],
            className: keyword.className
        };

        if (!bestMatch || candidate.index < bestMatch.index) {
            bestMatch = candidate;
        }
    }

    return bestMatch;
}

function highlightAnalysisText(text: string) {
    const parts: React.ReactNode[] = [];
    let cursor = 0;

    while (cursor < text.length) {
        const match = findKeywordMatch(text, cursor);
        if (!match) {
            parts.push(text.slice(cursor));
            break;
        }

        if (match.index > cursor) {
            parts.push(text.slice(cursor, match.index));
        }

        parts.push(
            <mark key={`${match.className}-${match.index}`} className={match.className}>
                {match.value}
            </mark>
        );

        cursor = match.index + match.length;
    }

    return parts;
}

function FolderGroup({ labelParts, node, depth, detail, onOpenDiff, fileThemeIcons, expansionRevision, expandFolders, forceExpanded }: Readonly<FolderGroupProps>) {
    const compressed = compressFolder(labelParts, node);
    const label = compressed.labelParts.join(' / ');
    const groupClass = depth === 0 ? 'tree-group' : 'tree-subgroup';
    const [expanded, setExpanded] = useState(true);

    useEffect(() => {
        setExpanded(expandFolders || forceExpanded);
    }, [expansionRevision, expandFolders, forceExpanded]);

    return (
        <div className={groupClass}>
            {label && (
                <button
                    type="button"
                    className="tree-folder"
                    onClick={() => setExpanded((value) => !value)}
                    aria-expanded={expanded}
                >
                    <i className={`codicon ${expanded ? 'codicon-chevron-down' : 'codicon-chevron-right'} tree-folder__chevron`} aria-hidden="true" />
                    <i className={`codicon ${expanded ? 'codicon-folder-opened' : 'codicon-folder'} tree-folder__icon`} aria-hidden="true" />
                    <span>{label}</span>
                </button>
            )}
            {expanded ? (
                <div className="tree-folder__children">
                    {compressed.node.files.map((file) => renderCommitFile(file, detail, onOpenDiff, fileThemeIcons))}
                    {[...compressed.node.children.entries()].map(([name, child]) => (
                        <FolderGroup
                            key={`${detail.hash}-${label}-${name}`}
                            labelParts={[name]}
                            node={child}
                            depth={depth + 1}
                            detail={detail}
                            onOpenDiff={onOpenDiff}
                            fileThemeIcons={fileThemeIcons}
                            expansionRevision={expansionRevision}
                            expandFolders={expandFolders}
                            forceExpanded={forceExpanded}
                        />
                    ))}
                </div>
            ) : null}
        </div>
    );
}

function renderAnalysisContent(state: CommitAnalysisViewState) {
    switch (state.status) {
        case 'loading':
            return <p className="details__analysis-placeholder">Generating analysis from the commit message and diff...</p>;
        case 'error':
            return <p className="details__analysis-error">{state.message}</p>;
        case 'success':
            return (
                <>
                    <div className="details__analysis-meta">
                        <span>{state.result.provider}</span>
                        <span>{state.result.modelLabel}</span>
                        <span>{new Date(state.result.generatedAt).toLocaleString()}</span>
                        {state.result.contextTruncated ? <span>Diff truncated</span> : null}
                    </div>
                    {renderStructuredAnalysis(state.result.content)}
                </>
            );
        default:
            return <p className="details__analysis-placeholder">Run AI analysis to summarize intent, changed areas, risks, and follow-up checks.</p>;
    }
}

function getSelectedModelLabel(selection: string, options: CommitAnalysisModelOption[]): string {
    if (selection === 'auto') {
        return 'Auto';
    }

    return options.find((option) => option.id === selection)?.label ?? selection;
}

export function CommitDetails({ detail, repoRoot, fileThemeIcons, analysisMode, analysisModelSelection, analysisModelOptions, analysisState, onChangeAnalysisMode, onChooseAnalysisModel, onAnalyze, onCopyAnalysis, onInsertAnalysisNote, onOpenDiff, onClose }: Readonly<CommitDetailsProps>) {
    const [fileQuery, setFileQuery] = useState('');
    const [expandFolders, setExpandFolders] = useState(true);
    const [expansionRevision, setExpansionRevision] = useState(0);
    const filteredFiles = useMemo(() => {
        if (!detail) return [];
        const query = fileQuery.trim().toLowerCase();
        return query
            ? detail.files.filter((file) => file.path.toLowerCase().includes(query) || file.originalPath?.toLowerCase().includes(query))
            : detail.files;
    }, [detail, fileQuery]);
    const tree = useMemo(() => detail ? buildTree(filteredFiles) : null, [detail, filteredFiles]);
    const [activeTab, setActiveTab] = useState<'analysis' | 'files'>('files');

    if (!detail || !tree) {
        return null;
    }

    const analysisButtonLabel = analysisState.status === 'loading'
        ? 'Analyzing...'
        : analysisState.status === 'success'
            ? 'Re-run Analysis'
            : analysisState.status === 'error'
                ? 'Try Again'
                : 'Analyze with AI';
    const selectedModelLabel = getSelectedModelLabel(analysisModelSelection, analysisModelOptions);
    const setAllFoldersExpanded = (expanded: boolean) => {
        setExpandFolders(expanded);
        setExpansionRevision((value) => value + 1);
    };

    return (
        <section className="details panel">
            <header className="panel__header panel__header--stacked">
                <div className="details__header-main">
                    <div>
                        <div className="details__revision">
                            <code title={detail.hash}>{detail.shortHash}</code>
                            {detail.isHead && <span>HEAD</span>}
                            <time dateTime={detail.authoredAt}>{formatFullDate(detail.authoredAt)}</time>
                        </div>
                        <h2 title={detail.subject}>{detail.subject}</h2>
                        <div className="details__author">
                            <span>{detail.authorName}</span>
                            <span>{detail.authorEmail}</span>
                        </div>
                    </div>
                    <div className="panel__header-actions">
                        <button
                            type="button"
                            className="panel__settings-btn"
                            onClick={onClose}
                            title="Close Commit Details"
                            aria-label="Close Commit Details"
                        >
                            <i className="codicon codicon-close" aria-hidden="true" />
                        </button>
                    </div>
                </div>
            </header>

            <div className="details__scroll-body">
                {detail.body ? <pre className="details__body">{detail.body}</pre> : null}

                <div className="details__file-summary" aria-label="Commit file summary">
                    <span className="details__file-summary-item details__file-summary-item--add">
                        <i className="codicon codicon-add" aria-hidden="true" />
                        {detail.stats.additions} {detail.stats.additions === 1 ? 'addition' : 'additions'}
                    </span>
                    <span className="details__file-summary-item details__file-summary-item--del">
                        <i className="codicon codicon-remove" aria-hidden="true" />
                        {detail.stats.deletions} {detail.stats.deletions === 1 ? 'deletion' : 'deletions'}
                    </span>
                    <span className="details__file-summary-item">
                        <i className="codicon codicon-files" aria-hidden="true" />
                        {detail.stats.filesChanged} {detail.stats.filesChanged === 1 ? 'file' : 'files'}
                    </span>
                </div>

                <div className="details__tabs" role="tablist" aria-label="Commit detail sections">
                    <button
                        type="button"
                        role="tab"
                        className={`details__tab-btn${activeTab === 'files' ? ' details__tab-btn--active' : ''}`}
                        aria-selected={activeTab === 'files'}
                        aria-controls="commit-files-panel"
                        onClick={() => setActiveTab('files')}
                    >
                        <i className="codicon codicon-files" aria-hidden="true" />
                        <span>Changed files</span>
                    </button>
                    <button
                        type="button"
                        role="tab"
                        className={`details__tab-btn${activeTab === 'analysis' ? ' details__tab-btn--active' : ''}`}
                        aria-selected={activeTab === 'analysis'}
                        aria-controls="commit-analysis-panel"
                        onClick={() => setActiveTab('analysis')}
                    >
                        <i className="codicon codicon-sparkle" aria-hidden="true" />
                        <span>AI analysis</span>
                    </button>
                </div>

                {activeTab === 'analysis' ? (
                    <div id="commit-analysis-panel" role="tabpanel" className="details__tab-panel details__tab-panel--analysis">
                        <div className="details__analysis-controls">
                            <div className="details__analysis-mode-switch" role="tablist" aria-label="Analysis mode">
                                <button
                                    type="button"
                                    className={`details__analysis-mode-btn${analysisMode === 'executive' ? ' details__analysis-mode-btn--active' : ''}`}
                                    onClick={() => onChangeAnalysisMode('executive')}
                                >
                                    Executive Summary
                                </button>
                                <button
                                    type="button"
                                    className={`details__analysis-mode-btn${analysisMode === 'technical' ? ' details__analysis-mode-btn--active' : ''}`}
                                    onClick={() => onChangeAnalysisMode('technical')}
                                >
                                    Technical Review
                                </button>
                            </div>
                            <div className="details__analysis-model-picker">
                                <span>Model</span>
                                <button type="button" className="details__analysis-model-btn" onClick={onChooseAnalysisModel}>
                                    <span>{selectedModelLabel}</span>
                                    <i className="codicon codicon-chevron-down" aria-hidden="true" />
                                </button>
                            </div>
                            <button
                                type="button"
                                className="details__analyze-btn"
                                onClick={() => onAnalyze(detail, analysisMode)}
                                disabled={analysisState.status === 'loading' || !repoRoot}
                                title="Generate AI analysis for this commit"
                            >
                                <i className="codicon codicon-sparkle" aria-hidden="true" />
                                <span>{analysisButtonLabel}</span>
                            </button>
                            {analysisState.status === 'success' ? (
                                <div className="details__analysis-actions">
                                    <button type="button" className="details__analysis-action-btn" onClick={() => onCopyAnalysis(analysisState.result)}>
                                        <i className="codicon codicon-copy" aria-hidden="true" />
                                        <span>Copy analysis</span>
                                    </button>
                                    <button type="button" className="details__analysis-action-btn" onClick={() => onInsertAnalysisNote(detail, analysisState.result)}>
                                        <i className="codicon codicon-note" aria-hidden="true" />
                                        <span>Insert into commit note</span>
                                    </button>
                                </div>
                            ) : null}
                        </div>
                        {renderAnalysisContent(analysisState)}
                    </div>
                ) : (
                    <div id="commit-files-panel" role="tabpanel" className="details__tab-panel details__tab-panel--files">
                        <div className="details__files-toolbar">
                            <label className="details__file-filter">
                                <i className="codicon codicon-search" aria-hidden="true" />
                                <input type="search" value={fileQuery} onChange={(event) => setFileQuery(event.target.value)} placeholder="Filter changed files" aria-label="Filter changed files" />
                            </label>
                            <span className="details__file-filter-count">{filteredFiles.length} / {detail.files.length}</span>
                            <div className="details__folder-actions">
                                <button type="button" onClick={() => setAllFoldersExpanded(true)}>Expand all</button>
                                <button type="button" onClick={() => setAllFoldersExpanded(false)}>Collapse all</button>
                            </div>
                        </div>
                        {filteredFiles.length === 0 ? <p className="details__files-empty">No changed files match this filter.</p> : null}
                        {tree.files.map((file) => renderCommitFile(file, detail, onOpenDiff, fileThemeIcons))}
                        {[...tree.children.entries()].map(([name, child]) => (
                            <FolderGroup
                                key={`${detail.hash}-${name}`}
                                labelParts={[name]}
                                node={child}
                                depth={0}
                                detail={detail}
                                onOpenDiff={onOpenDiff}
                                fileThemeIcons={fileThemeIcons}
                                expansionRevision={expansionRevision}
                                expandFolders={expandFolders}
                                forceExpanded={Boolean(fileQuery.trim())}
                            />
                        ))}
                    </div>
                )}
            </div>
        </section>
    );
}
