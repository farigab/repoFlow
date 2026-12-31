import { useReadError, ViewState } from './ViewState';
import { Bar } from './Skeleton';
import { useEffect, useRef, useState } from 'react';
import type { ExtensionToWebviewMessage, GitHubRemote, PullRequestTemplate } from '../../../src/shared/protocol';
import { vscode } from '../vscode';
import { MarkdownPreview } from './MarkdownPreview';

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

export function PullDescription({ repoRoot, githubRepo, restored, onManualEdit, description, setDescription }: {
    restored?: boolean;
    onManualEdit?: () => void;
    githubRepo?: GitHubRemote;
    repoRoot: string; description: string; setDescription: (text: string) => void;
}) {
    const [templates, setTemplates] = useState<PullRequestTemplate[] | null>(null);
    const read = useReadError('loadPullRequestTemplates', repoRoot);
    const [retry, setRetry] = useState(0);
    const [templateError, setTemplateError] = useState('');
    const [selectedTemplatePath, setSelectedTemplatePath] = useState('');
    const [loadedTemplatePath, setLoadedTemplatePath] = useState('');
    const [descriptionView, setDescriptionView] = useState<'edit' | 'preview'>('edit');
    const descriptionEditedRef = useRef(!!restored);

    useEffect(() => {
        if (restored) descriptionEditedRef.current = true;
    }, [restored]);

    useEffect(() => {
        const request = crypto.randomUUID();
        const applyTemplates = (items: PullRequestTemplate[]) => {
            setTemplates(items);
            const rememberedPath = getLastTemplatePath(repoRoot);
            const rememberedTemplate = items.find(template => template.path === rememberedPath);
            const standard = items.find(template => /(^|\/)pull_request_template\.md$/i.test(template.path));
            const initialTemplate = rememberedTemplate ?? standard ?? (items.length === 1 ? items[0] : undefined);
            if (initialTemplate) {
                setSelectedTemplatePath(initialTemplate.path);
                if (!descriptionEditedRef.current) {
                    setLoadedTemplatePath(initialTemplate.path);
                    setDescription(initialTemplate.content);
                    rememberTemplatePath(repoRoot, initialTemplate.path);
                }
            }
        };

        const handleMessage = ({ data }: MessageEvent<ExtensionToWebviewMessage>) => {
            if (data.type === 'pullRequestTemplates' && data.payload.repoRoot === repoRoot) {
                if (githubRepo && !data.payload.templates.length) {
                    vscode.postMessage({ type: 'githubCompose', payload: { request, repo: githubRepo, input: { action: 'templates' } } });
                } else {
                    applyTemplates(data.payload.templates);
                }
            } else if (data.type === 'githubComposeResult' && data.payload.request === request) {
                const result = data.payload.result;
                if ('templates' in result) applyTemplates(result.templates);
                else if ('error' in result) setTemplateError('Could not load templates from GitHub. You can still enter a description.');
            }
        };

        window.addEventListener('message', handleMessage);
        vscode.postMessage({ type: 'loadPullRequestTemplates', payload: { repoRoot: repoRoot } });
        return () => {
            window.removeEventListener('message', handleMessage);
            vscode.postMessage({ type: 'cancelGitHubRead', payload: { request } });
        };
    }, [repoRoot, githubRepo, setDescription, retry]);

    const loadSelectedTemplate = () => {
        const template = templates?.find((candidate) => candidate.path === selectedTemplatePath);
        if (!template) return;
        descriptionEditedRef.current = true;
        onManualEdit?.();
        setDescription(template.content);
        setLoadedTemplatePath(template.path);
        rememberTemplatePath(repoRoot, template.path);
        setDescriptionView('edit');
    };

    return <>
        <div className="pr-template-picker">
            {templateError || read.error ? <ViewState error message={templateError || read.error} action={() => { read.reset(); setTemplateError(''); setRetry(retry + 1); }} /> : templates === null ? (
                <div className="sk" role="status" aria-label="Looking for a pull request template">
                    <span className="dialog-field">Template</span>
                    <div className="pr-template-picker__controls"><Bar w="100%" h={40} /><Bar w={115} h={40} /></div>
                </div>
            ) : templates.length === 0 ? (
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
                    {loadedTemplatePath ? <small className="pr-template-picker__loaded">Loaded · {loadedTemplatePath}</small> : null}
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
    </>;
}
