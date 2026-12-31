import './skeleton.css';

export function Bar({ w, h = 10 }: { w: number | string; h?: number }) {
    return <span className="sk-bar" style={{ width: w, height: h }} aria-hidden="true" />;
}

export function Lines() {
    return <div className="sk-lines">
        <Bar w="38%" h={14} /><Bar w="93%" /><Bar w="81%" /><Bar w="58%" />
    </div>;
}

export function PullListSkeleton({ label, rows }: { label: string; rows: number }) {
    return (
        <div className="sk sk--pulls" role="status" aria-label={label}>
            {Array.from({ length: rows }, (_, index) => (
                <article key={index} aria-hidden="true">
                    <i className="gh-placeholder" />
                    <div>
                        <h3><span className="gh-placeholder" /><span className="gh-placeholder" /></h3>
                        <div className="gh-meta">
                            <span className="gh-placeholder" />
                            <span className="gh-branches">
                                <span className="gh-placeholder" />
                                <i className="codicon codicon-arrow-right" />
                                <span className="gh-placeholder" />
                            </span>
                            <span className="gh-placeholder" />
                            <span className="gh-placeholder" />
                        </div>
                    </div>
                    <span className="gh-placeholder" />
                    <span className="gh-placeholder" />
                    <span className="gh-placeholder" />
                </article>
            ))}
        </div>
    );
}
