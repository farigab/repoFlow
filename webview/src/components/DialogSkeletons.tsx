import { Bar } from './Skeleton';

const rows = [0, 1, 2, 3, 4];

export function CompareSkeleton() {
    return <section className="dialog-section compare-result sk" role="status" aria-label="Comparing branches">
        <h3 className="dialog-caption">Result</h3>
        <div className="compare-metrics">
            {['ahead', 'behind', 'files'].map(label => <div className="compare-metric" key={label}>
                <span className="compare-metric__value"><Bar w={26} h={16} /></span>
                <span className="compare-metric__label">{label}</span>
            </div>)}
        </div>
        <p className="compare-summary"><Bar w="40%" /></p>
        <div className="compare-columns">
            {['Commits in target', 'Commits in base'].map(title => <div key={title}>
                <h4>{title}</h4>
                <div className="compare-list">
                    {[0, 1].map(i => <div className="compare-list__item" key={i}>
                        <code><Bar w={54} /></code><span><Bar w={i ? '55%' : '80%'} /></span>
                    </div>)}
                </div>
            </div>)}
        </div>
        <div>
            <h4>Changed files</h4>
            <div className="compare-list">
                {rows.slice(0, 3).map(i => <div className="compare-file" key={i}>
                    <Bar w={16} h={16} /><span className="compare-file__path"><Bar w={i % 2 ? '43%' : '64%'} /></span><Bar w={60} />
                </div>)}
            </div>
        </div>
    </section>;
}

export function PlanSkeleton() {
    return <div className="sk sk-plan" role="status" aria-label="Loading commits">
        {rows.map(i => <article className="rebase-commit" key={i}>
            <div className="rebase-commit__content">
                <strong><Bar w={i % 2 ? '76%' : '58%'} /></strong>
                <small><Bar w={78} h={8} /></small>
            </div>
            <code><Bar w={58} /></code>
            <div className="rebase-commit__controls"><Bar w={120} h={28} /><Bar w={16} h={16} /><Bar w={16} h={16} /></div>
        </article>)}
    </div>;
}

export function PreviewSkeleton() {
    return <div className="sk" aria-hidden="true">
        {rows.map(i => <div className="rebase-preview__commit" key={i}>
            <span><Bar w={i % 2 ? '58%' : '80%'} /></span><div><Bar w={52} /></div>
        </div>)}
    </div>;
}

export function ReviewSkeleton() {
    return <div className="rebase-review__file-list sk" role="status" aria-label="Loading commit changes">
        {rows.map(i => <div className="rebase-review__file" key={i}>
            <Bar w={14} h={14} /><Bar w={14} h={14} />
            <span className="rebase-review__path"><Bar w={i % 2 ? '45%' : '63%'} /></span>
            <span className="rebase-review__counts"><Bar w={26} /><Bar w={22} /></span>
            <span className="rebase-review__open"><Bar w={68} /></span>
        </div>)}
    </div>;
}

export function RepositoryListSkeleton({ list }: { list: 'stashes' | 'worktrees' | 'operations' }) {
    return <div className="sk" role="status" aria-label={'Loading ' + list}>
        <ul aria-hidden="true">
            {rows.slice(0, list === 'operations' ? 4 : 2).map(i => {
                const width = i % 2 ? '48%' : '72%';
                if (list === 'stashes') return <li key={i} className="stash-entry">
                    <div className="stash-entry__info"><Bar w={68} /><Bar w={80} h={19} /><Bar w={110} /></div>
                    <strong><Bar w={width} /></strong>
                    <div className="dialog-actions"><Bar w={76} h={30} /><Bar w={60} h={30} /><Bar w={45} h={30} /><Bar w={18} h={18} /></div>
                </li>;
                if (list === 'worktrees') return <li key={i} className="worktree-entry">
                    <div className="worktree-entry__top"><Bar w={112} /><Bar w={64} /></div>
                    <code className="worktree-entry__path"><Bar w={width} /></code>
                    <small className="worktree-entry__status"><Bar w={100} /></small>
                    <div className="worktree-actions"><Bar w={18} h={18} /><Bar w={18} h={18} /><Bar w={18} h={18} /></div>
                </li>;
                return <li key={i} className="undo-entry">
                    <div style={{ flex: 1 }}><Bar w={width} />
                        <div className="undo-entry__refs"><Bar w={65} /><Bar w={56} h={17} /></div>
                    </div>
                    <Bar w={98} h={32} />
                </li>;
            })}
        </ul>
    </div>;
}
