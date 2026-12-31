import { useState } from 'react';
import type { CommitAnalysisModelOption } from '../../../src/core/models';
import { RepoDialog } from './RepoDialog';

interface CommitAnalysisModelModalProps {
    currentSelection: string;
    options: CommitAnalysisModelOption[];
    onSelect: (selection: string) => void;
    onClose: () => void;
}

function matchesQuery(option: CommitAnalysisModelOption, query: string): boolean {
    if (!query) {
        return true;
    }

    const haystack = [
        option.label,
        option.provider,
        option.family,
        option.version,
        option.description,
        option.costPriority
    ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

    return haystack.includes(query.toLowerCase());
}

export function CommitAnalysisModelModal({ currentSelection, options, onSelect, onClose }: Readonly<CommitAnalysisModelModalProps>) {
    const [query, setQuery] = useState('');
    const models = Array.from(new Map(options.filter(option => option.id !== 'auto').map(option => [option.id, option])).values());
    const choices: CommitAnalysisModelOption[] = [{ id: 'auto', label: 'Auto', provider: 'GitHub Copilot', family: 'Best available model', version: '' }, ...models];
    const filtered = choices.filter(option => matchesQuery(option, query.trim()));
    return <RepoDialog focusInput title="Choose model" context="Commit analysis" className="model-chooser" onClose={onClose} dismissOnBackdrop={!query.trim()}>
        <label className="model-search">
            <i className="codicon codicon-search" />
            <input type="search" placeholder="Search models" aria-label="Search models" value={query} onChange={e => setQuery(e.target.value)} />
            <small>{filtered.length}</small>
        </label>
        <div className="model-options">
            {!filtered.length && <p className="dialog-empty">No matching models</p>}
            {filtered.map(model => <button type="button" key={model.id} aria-pressed={model.id === currentSelection}
                title={[model.provider, model.family, model.version, model.costPriority, model.description, model.id].filter(Boolean).join(' · ')}
                onClick={() => onSelect(model.id)}>
                <i className={'codicon codicon-' + (model.id === 'auto' ? 'sparkle' : 'copilot')} />
                <span><strong>{model.label}</strong><small>{model.provider} · {model.family}</small></span>
                {model.id === currentSelection && <i className="codicon codicon-check" aria-label="Current" />}
            </button>)}
        </div>
    </RepoDialog>;
}
