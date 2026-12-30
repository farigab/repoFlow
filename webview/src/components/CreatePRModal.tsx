import { useEffect, useRef, useState } from 'react';
import type { BranchSummary, GraphSnapshot } from '../../../src/core/models';
import type { ExtensionToWebviewMessage, PullRequestTemplate } from '../../../src/shared/protocol';
import { vscode } from '../vscode';
import { BranchPair } from './BranchPair';
import { MarkdownPreview } from './MarkdownPreview';
import { RepoDialog } from './RepoDialog';

interface CreatePRModalProps {
    snapshot: GraphSnapshot;
    onClose: () => void;
}

function branchSort(left: BranchSummary, right: BranchSummary): number {
    if (left.current && !right.current) return -1;
    if (!left.current && right.current) return 1;
    return left.shortName.localeCompare(right.shortName);
}

function getLastTemplatePath(repoRoot: string): string | undefined {
    const state = vscode.getState<{ lastPullRequestTemplates?: Record<string, string> }>();
    return state?.lastPullRequestTemplates?.[repoRoot];
}

function rememberTemplatePath(repoRoot: string, templatePath: string): void {
    const state = vscode.getState<Record<string, unknown>>() ?? {};
    const lastPullRequestTemplates = state.lastPullRequestTemplates && typeof state.lastPullRequestTemplates === 'object'
        ? state.lastPullRequestTemplates as Record<string, string>
        : {};
    vscode.setState({
        ...state,
        lastPullRequestTemplates: { ...lastPullRequestTemplates, [repoRoot]: templatePath }
    });
}

export function CreatePRModal({ snapshot, onClose }: CreatePRModalProps) {
    const localBranches = snapshot.branches.filter((b) => !b.remote).sort(branchSort);
    const currentBranch = snapshot.localChanges.currentBranch ?? localBranches[0]?.shortName ?? '';
    const defaultTargetBranch = localBranches.find((branch) =>
        (branch.shortName === 'main' || branch.shortName === 'master') && branch.shortName !== currentBranch
    )?.shortName
        ?? localBranches.find((branch) => branch.shortName !== currentBranch)?.shortName
        ?? currentBranch;

    const [title, setTitle] = useState('');
    const [sourceBranch, setSourceBranch] = useState(currentBranch);
    const [targetBranch, setTargetBranch] = useState(defaultTargetBranch);
    const [description, setDescription] = useState('');
    const [templates, setTemplates] = useState<PullRequestTemplate[] | null>(null);
    const [selectedTemplatePath, setSelectedTemplatePath] = useState('');
    const [loadedTemplatePath, setLoadedTemplatePath] = useState('');
    const [descriptionView, setDescriptionView] = useState<'edit' | 'preview'>('edit');
    const descriptionEditedRef = useRef(false);
    const canSubmit = sourceBranch && targetBranch && sourceBranch !== targetBranch;

    useEffect(() => {
        const handleMessage = (event: MessageEvent<ExtensionToWebviewMessage>) => {
            const message = event.data;
            if (message.type !== 'pullRequestTemplates' || message.payload.repoRoot !== snapshot.repoRoot) return;
            setTemplates(message.payload.templates);
            const rememberedPath = getLastTemplatePath(snapshot.repoRoot);
            const rememberedTemplate = message.payload.templates.find((template) => template.path === rememberedPath);
            const onlyTemplate = message.payload.templates.length === 1 ? message.payload.templates[0] : undefined;
            const initialTemplate = rememberedTemplate ?? onlyTemplate;
            if (initialTemplate) {
                setSelectedTemplatePath(initialTemplate.path);
                if (!descriptionEditedRef.current) {
                    setLoadedTemplatePath(initialTemplate.path);
                    setDescription(initialTemplate.content);
                    rememberTemplatePath(snapshot.repoRoot, initialTemplate.path);
                }
            }
        };

        window.addEventListener('message', handleMessage);
        vscode.postMessage({ type: 'loadPullRequestTemplates', payload: { repoRoot: snapshot.repoRoot } });
        return () => window.removeEventListener('message', handleMessage);
    }, [snapshot.repoRoot]);

    const loadSelectedTemplate = () => {
        const template = templates?.find((candidate) => candidate.path === selectedTemplatePath);
        if (!template) return;
        descriptionEditedRef.current = true;
        setDescription(template.content);
        setLoadedTemplatePath(template.path);
        rememberTemplatePath(snapshot.repoRoot, template.path);
        setDescriptionView('edit');
    };

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!canSubmit) return;
        vscode.postMessage({
            type: 'openPullRequest',
            payload: {
                repoRoot: snapshot.repoRoot,
                sourceBranch,
                targetBranch,
                title: title.trim(),
                description: description.trim()
            }
        });
        onClose();
    };

    return (
        <RepoDialog
            title="Create pull request"
            context="Repository tools"
            onClose={onClose}
            dismissOnBackdrop={!title.trim() && !description.trim()}
            action={<button type="submit" form="create-pr" className="dialog-primary" disabled={!canSubmit}>Open pull request</button>}
        >
            <form id="create-pr" onSubmit={handleSubmit}>
                <BranchPair
                    branches={localBranches}
                    source={sourceBranch}
                    target={targetBranch}
                    onSourceChange={setSourceBranch}
                    onTargetChange={setTargetBranch}
                />
                <section className="pr-details">
                    <label className="dialog-field">
                        Title
                        <input
                            type="text"
                            value={title}
                            onChange={(e) => setTitle(e.target.value)}
                            placeholder={sourceBranch ? `Merge ${sourceBranch} → ${targetBranch}` : 'Pull request title'}
                        />
                    </label>
                    <div className="pr-template-picker">
                        {templates === null ? <small>Looking for a pull request template…</small> : templates.length === 0 ? (
                            <small>No pull request template found in this repository.</small>
                        ) : (
                            <>
                                <label className="dialog-field" htmlFor="pr-template-select">Template</label>
                                <div className="pr-template-picker__controls">
                                    <select
                                        id="pr-template-select"
                                        value={selectedTemplatePath}
                                        onChange={(event) => setSelectedTemplatePath(event.target.value)}
                                    >
                                        {templates.length > 1 ? <option value="">Choose a template…</option> : null}
                                        {templates.map((template) => <option key={template.path} value={template.path}>{template.path}</option>)}
                                    </select>
                                    <button type="button" onClick={loadSelectedTemplate} disabled={!selectedTemplatePath}>Load template</button>
                                </div>
                                {loadedTemplatePath ? <small className="pr-template-picker__loaded">Loaded: {loadedTemplatePath}</small> : null}
                            </>
                        )}
                    </div>
                    <div className="dialog-field pr-description">
                        <div className="pr-description__header">
                            <span>Description</span>
                            <div className="pr-editor-tabs" role="tablist" aria-label="Description view">
                                <button type="button" role="tab" aria-selected={descriptionView === 'edit'} onClick={() => setDescriptionView('edit')}>Edit</button>
                                <button type="button" role="tab" aria-selected={descriptionView === 'preview'} onClick={() => setDescriptionView('preview')}>Preview</button>
                            </div>
                        </div>
                        {descriptionView === 'edit' ? (
                            <textarea
                                aria-label="Pull request description in Markdown"
                                value={description}
                                onChange={(event) => {
                                    descriptionEditedRef.current = true;
                                    setDescription(event.target.value);
                                }}
                                placeholder="Optional description…"
                            />
                        ) : description.trim() ? (
                            <MarkdownPreview markdown={description} />
                        ) : (
                            <div className="pr-preview pr-preview--empty">Nothing to preview yet.</div>
                        )}
                    </div>
                </section>
            </form>
        </RepoDialog>
    );
}
