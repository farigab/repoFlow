import type { CSSProperties } from 'react';
import { Bar, Lines } from './Skeleton';
import { GRAPH_INSET, GRAPH_ROW_HEIGHT, laneX } from './graph/graphUtils';

export function HistoryColumns() {
    return <div className="graph__columns" aria-hidden="true">
        <span>Commit</span><span>Author</span><span>Date</span><span>Hash</span>
    </div>;
}

export function HistoryRows({ more = false }: { more?: boolean }) {
    return <div className="sk sk-history" role="status" aria-label={more ? 'Loading more commits' : 'Opening repository history'}>
        {Array.from({ length: more ? 3 : 48 }, (_, i) =>
            <div key={i} className="graph-row" aria-hidden="true">
                <span className="graph-row__title-line">
                    <Bar w={['63%', '40%', '78%', '55%'][i % 4]} />
                    {i % 4 === 0 && <Bar w={62} h={19} />}
                </span>
                <span className="graph-row__author"><Bar w={i % 3 ? 84 : 110} /></span>
                <time><Bar w={105} /></time>
                <code><Bar w={58} h={18} /></code>
            </div>)}
    </div>;
}

export function HistorySkeleton() {
    return <section className="graph panel sk-graph">
        <header className="panel__header">
            <div className="graph__heading"><h2>History</h2><Bar w={84} /></div>
            <div className="panel__header-actions">
                {Array.from({ length: 6 }, (_, i) => <span key={i} className={i >= 2 && i < 5 ? 'graph-toolbar__wide-action' : ''}><Bar w={16} h={16} /></span>)}
            </div>
        </header>
        <div className="graph__body">
            <div className="graph__history" style={{ '--graph-width': laneX(0) + GRAPH_INSET + 'px', '--row-height': GRAPH_ROW_HEIGHT + 'px' } as CSSProperties}>
                <HistoryColumns />
                <HistoryRows />
            </div>
        </div>
    </section>;
}

export function CommitSkeleton({ analysis, onClose }: { analysis: boolean; onClose: () => void }) {
    return <section className="details panel" role="status" aria-label="Loading commit details">
        <header className="panel__header panel__header--stacked">
            <div className="details__header-main">
                <div className="sk sk-revision">
                    <div className="details__revision"><Bar w={66} h={18} /><Bar w={140} /></div>
                    <h2><Bar w="85%" h={15} /></h2>
                    <div className="details__author"><Bar w={90} /><Bar w={120} /></div>
                </div>
                <div className="panel__header-actions">
                    <button className="panel__settings-btn" onClick={onClose} aria-label="Close Commit Details">
                        <i className="codicon codicon-close" aria-hidden="true" />
                    </button>
                </div>
            </div>
        </header>
        <div className="details__scroll-body sk" aria-hidden="true">
            <div className="details__file-summary"><Bar w={52} h={20} /><Bar w={52} h={20} /><Bar w={78} h={20} /></div>
            <div className="details__tabs">
                <span className={'details__tab-btn' + (!analysis ? ' details__tab-btn--active' : '')}>Changed files</span>
                <span className={'details__tab-btn' + (analysis ? ' details__tab-btn--active' : '')}>AI analysis</span>
            </div>
            {analysis ? <div className="details__tab-panel details__tab-panel--analysis">
                <div className="details__analysis-controls"><Bar w="45%" h={30} /><Bar w="35%" h={30} /></div>
                <Lines />
            </div> : <div className="details__tab-panel details__tab-panel--files">
                <div className="details__files-toolbar"><Bar w="50%" h={30} /><Bar w={36} /><Bar w="30%" /></div>
                {Array.from({ length: 6 }, (_, i) => <div className="file-card" key={i}>
                    <Bar w={16} h={16} /><span className="file-card__path"><Bar w={i % 2 ? '52%' : '76%'} /></span>
                    <span className="file-card__stats"><Bar w={26} /><Bar w={22} /></span>
                </div>)}
            </div>}
        </div>
    </section>;
}
