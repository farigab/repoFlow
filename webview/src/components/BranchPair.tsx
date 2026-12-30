import { ArrowRight, TriangleAlert } from 'lucide-react';
import type { BranchSummary } from '../../../src/core/models';

interface BranchPairProps {
    branches: BranchSummary[];
    source: string;
    target: string;
    onSourceChange: (branch: string) => void;
    onTargetChange: (branch: string) => void;
    compare?: boolean;
}

export function BranchPair({ branches, source, target, onSourceChange, onTargetChange, compare }: BranchPairProps) {
    const first = compare ? 'Base' : 'Source';
    const same = Boolean(source && source === target);
    const warning = branches.length < 2
        ? 'Create or fetch another branch to open a pull request.'
        : same && !compare ? `${first} and target branches must be different.` : null;
    const options = branches.map((branch) => (
        <option key={branch.name} value={branch.shortName}>
            {branch.shortName}
        </option>
    ));

    return (
        <section className="dialog-section">
            <h3 className="dialog-caption">{compare ? 'Select branches' : 'Branches'}</h3>
            <div className="branch-pair">
                <label className="dialog-field">
                    {first}
                    <select title={source} value={source} onChange={(e) => onSourceChange(e.target.value)} aria-invalid={same}>
                        {options}
                    </select>
                </label>
                <ArrowRight aria-hidden="true" />
                <label className="dialog-field">
                    Target
                    <select title={target} value={target} onChange={(e) => onTargetChange(e.target.value)} aria-invalid={same}>
                        {options}
                    </select>
                </label>
            </div>
            {warning && <p className="dialog-warning" role="status"><TriangleAlert aria-hidden="true" />{warning}</p>}
        </section>
    );
}
