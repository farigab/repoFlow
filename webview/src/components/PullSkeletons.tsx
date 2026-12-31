import { Bar, Lines } from './Skeleton';

export function ChecksSkeleton() {
    return <div className="pr-files sk" role="status" aria-label="Loading checks">
        {[0, 1, 2].map(i => <details key={i} aria-hidden="true" inert>
            <summary><Bar w={i === 1 ? '29%' : '42%'} /> · <Bar w={58} /></summary>
        </details>)}
    </div>;
}

export function PullSkeleton({ tab }: { tab: number }) {
    return <div role="status" aria-label="Loading pull request">
        <div className="sk" aria-hidden="true">
            <h3><Bar w="61%" h={15} /></h3>
            <div className="pr-controls">
                <Bar w={156} h={18} /><strong><Bar w={105} /></strong>
                <Bar w={118} h={34} /><Bar w={143} h={34} /><Bar w={78} h={34} />
            </div>
            <div className="gh-filters"><div>
                {['Description', 'Review & discussion', 'Files', 'Checks'].map((name, i) =>
                    <button key={name} disabled aria-pressed={tab === i}>{name}</button>)}
            </div></div>
        </div>
        <PullTabSkeleton tab={tab} />
    </div>;
}

export function PullTabSkeleton({ tab }: { tab: number }) {
    return <div role="status" aria-label={tab === 2 ? 'Loading files' : tab === 1 ? 'Loading discussion' : 'Loading pull request'}>
        {tab === 3 ? <ChecksSkeleton /> : tab === 2 ? <div className="sk">
            <div className="pf-progress"><Bar w={120} /><Bar w={104} /><Bar w={155} /></div>
            <div className="pf-tools"><Bar w="38%" h={32} /><Bar w={124} h={32} /><Bar w={85} /></div>
            {[68, 40, 54, 38].map(w => <div className="pf-line" key={w}>
                <Bar w={14} h={14} /><Bar w={16} h={16} /><Bar w={w + '%'} /><Bar w={54} />
            </div>)}
        </div> : tab === 1 ? <div className="sk">
            <div className="pr-editor"><Bar w="100%" h={90} /><Bar w={124} h={34} /></div>
            <Lines />
        </div> : <div className="sk pr-preview"><Lines /><Lines /></div>}
    </div>;
}

export function AssignSkeleton() {
    return <div className="pr-assign sk" role="status" aria-label="Loading reviewers, assignees and labels">
        {['Reviewers', 'Assignees', 'Labels'].map(name => <details key={name} aria-hidden="true" inert>
            <summary>{name} · <Bar w={42} /></summary>
        </details>)}
    </div>;
}

export function ComparisonSkeleton() {
    return <div className="sk" role="status" aria-label="Comparing branches">
        <div className="gc-counts"><Bar w={85} h={14} /><Bar w={54} h={14} /></div>
        {[68, 51, 75].map(w => <div key={w} className="gc-commit">
            <i className="codicon codicon-git-commit" /><Bar w={w + '%'} />
        </div>)}
    </div>;
}
