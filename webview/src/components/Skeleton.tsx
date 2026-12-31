import './skeleton.css';

type Props = {
    label: string;
    variant?: 'history' | 'pulls' | 'details' | 'files' | 'text';
    rows?: number;
};

export function Skeleton({ label, variant = 'files', rows = 4 }: Props) {
    return (
        <div className={`sk sk--${variant}`} role="status" aria-label={label}>
            {Array.from({ length: rows }, (_, index) => (
                <div key={index} className="sk__row" aria-hidden="true">
                    {variant !== 'text' && <span className="sk__icon" />}
                    <div className="sk__body">
                        <span />
                        {(variant === 'pulls' || variant === 'details') && <span />}
                    </div>
                    {variant === 'history' && <><span /><span /><span /></>}
                </div>
            ))}
        </div>
    );
}
