import { useEffect, useState } from 'react';
import type { ExtensionToWebviewMessage } from '../../../src/shared/protocol';

type FailedRead = Extract<ExtensionToWebviewMessage, { type: 'readError' }>['payload'];
export function useReadError(request: FailedRead['request'], root: string | undefined, key = '') {
    const [error, setError] = useState('');
    useEffect(() => {
        setError('');
        const listen = ({ data }: MessageEvent<ExtensionToWebviewMessage>) => {
            if (data.type !== 'readError') return;
            const payload = data.payload;
            if (payload.request === request && payload.root === root && payload.key === key) setError(payload.message);
        };
        window.addEventListener('message', listen);
        return () => window.removeEventListener('message', listen);
    }, [request, root, key]);
    return { error, reset: () => setError('') };
}

interface Props {
    message: string;
    icon?: string;
    error?: boolean;
    action?: () => void;
    label?: string;
}

export function ViewState({ message, icon = 'inbox', error, action, label = 'Retry' }: Props) {
    return <div className="view-state" role={error ? 'alert' : 'status'}>
        <i className={'codicon codicon-' + (error ? 'warning' : icon)} aria-hidden="true" />
        <span>{message}</span>
        {action && <button type="button" onClick={action}>{label}</button>}
    </div>;
}
