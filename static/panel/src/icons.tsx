// One stroke icon set (24px grid, 2px stroke, round caps). Decorative unless labelled.
type P = { size?: number; className?: string };
const base = (size = 16) => ({
  width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
  strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true,
});

export const Refresh = ({ size, className }: P) => (
  <svg {...base(size)} className={className}><path d="M20 12a8 8 0 1 1-2.6-5.9L20 8.5" /><path d="M20 3.5v5h-5" /></svg>
);
export const Check = ({ size, className }: P) => (
  <svg {...base(size)} strokeWidth={2.4} className={className}><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
);
export const Chevron = ({ size, className }: P) => (
  <svg {...base(size)} className={className}><path d="M9 6l6 6-6 6" /></svg>
);
export const Alert = ({ size, className }: P) => (
  <svg {...base(size)} className={className}><circle cx="12" cy="12" r="9" /><path d="M12 7.5v5.5M12 16.5v.01" /></svg>
);
export const Warning = ({ size, className }: P) => (
  <svg {...base(size)} className={className}><path d="M12 3.5l9.5 16.5h-19z" /><path d="M12 10v4.5M12 17.5v.01" /></svg>
);
export const Info = ({ size, className }: P) => (
  <svg {...base(size)} className={className}><circle cx="12" cy="12" r="9" /><path d="M12 11v5.5M12 7.5v.01" /></svg>
);
export const Close = ({ size, className }: P) => (
  <svg {...base(size)} className={className}><path d="M6 6l12 12M18 6L6 18" /></svg>
);
export const External = ({ size, className }: P) => (
  <svg {...base(size)} className={className}><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></svg>
);
/** The shackle is its own path so the gate can lift it when the last condition is met. */
export const Lock = ({ size, className, open }: P & { open?: boolean }) => (
  <svg {...base(size)} className={`lock${open ? ' lock-open' : ''}${className ? ` ${className}` : ''}`}>
    <rect x="5" y="11" width="14" height="9" rx="2" /><path className="lock-shackle" d="M8 11V8a4 4 0 0 1 8 0v3" />
  </svg>
);
export const Fingerprint = ({ size, className }: P) => (
  <svg {...base(size)} className={className}><path d="M7 19.5c1.2-2 1.8-4.5 1.8-7.5a3.2 3.2 0 0 1 6.4 0c0 1.6-.1 3.1-.4 4.5" /><path d="M4.5 15.5c.5-1.1.8-2.3.8-3.5a6.7 6.7 0 0 1 11.7-4.5" /><path d="M12 12c0 3.2-.7 6-2 8.3M18.6 10.5c.1.5.1 1 .1 1.5 0 2.6-.4 5-1.2 7" /></svg>
);

/** The Redline mark: a gauge whose needle crosses into the red arc. */
export const Mark = ({ size = 24 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 36 36" aria-hidden="true" className="mark">
    <rect width="36" height="36" rx="9" className="mark-bg" />
    <path d="M8 25a10 10 0 0 1 15-8.7" fill="none" className="mark-arc" strokeWidth="3" strokeLinecap="round" />
    <path d="M23 16.3A10 10 0 0 1 28 25" fill="none" className="mark-red" strokeWidth="3" strokeLinecap="round" />
    <path d="M18 25l6-8" className="mark-needle" strokeWidth="2.5" strokeLinecap="round" />
  </svg>
);
