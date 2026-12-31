import { useEffect, useState } from 'react';
import type { ExtensionToWebviewMessage } from '../../../../src/shared/protocol';
import { vscode } from '../../vscode';
import { RepoDialog } from '../RepoDialog';

export function ActivityCalendar({ root, close }: { root: string; close: () => void }) {
    const [counts, setCounts] = useState<Record<string, number>>();
    const [error, setError] = useState('');
    useEffect(() => {
        const request = crypto.randomUUID();
        const receive = ({ data }: MessageEvent<ExtensionToWebviewMessage>) => {
            if (data.type !== 'activityResult' || data.payload.request !== request) return;
            setCounts(data.payload.counts);
            setError(data.payload.error ?? '');
        };
        window.addEventListener('message', receive);
        vscode.postMessage({ type: 'activityDays', payload: { root, request } });
        return () => window.removeEventListener('message', receive);
    }, [root]);
    const today = new Date();
    const length = 52 * 7 + today.getDay() + 1;
    const days = Array.from({ length }, (_, i) => {
        const d = new Date(today);
        d.setDate(d.getDate() + i + 1 - length);
        const day = [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
        return { day, count: counts?.[day] ?? 0 };
    });
    const peak = Math.max(1, ...days.map(d => d.count));
    return <RepoDialog title="Commit activity" context="Past year" onClose={close} className="rf-calendar">
        <section className="dialog-section">
            {!counts || error ? <p role="status">{error || 'Loading activity…'}</p> : <>
                <strong>{days.reduce((total, d) => total + d.count, 0)} commits · {days.filter(d => d.count).length} active days</strong>
                <div className="rf-days">{days.map(({ day, count }) => {
                    const label = day + ' · ' + count + ' commits';
                    return <button key={day} title={label} disabled={!count} aria-label={label}
                        style={{ opacity: count ? 0.3 + 0.7 * Math.sqrt(count / peak) : 0.12 }}
                        onClick={() => { close(); vscode.postMessage({ type: 'workspaceTool', payload: { tool: 'heatmap', root, day } }); }} />;
                })}</div>
                <small>{days[0].day} → {days[length - 1].day} · Choose a day to browse commits.</small>
            </>}
        </section>
    </RepoDialog>;
}
