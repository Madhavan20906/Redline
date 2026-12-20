// The red line, drawn: a decision's accepted limit on a scale, with the change's value marked against it.
// The decision card shows it read-only; What if makes it a slider. Where a value sits against the line is geometry;
// what that means for the change (priority, conflicts) is only ever the engine's answer.
import type { ImpactResult } from '../../../src/engine/model';

export interface Limit { decision: string; title: string; parameter: string; min?: number; max?: number; unit: string; proposed?: number; lo: number; hi: number; step: number }

const nice = (x: number) => { const p = 10 ** Math.floor(Math.log10(x)); return [1, 2, 5, 10].map((m) => m * p).find((v) => v >= x)!; };
const decimals = (step: number) => Math.max(0, -Math.floor(Math.log10(step)));
export const fmt = (v: number, l: Pick<Limit, 'step' | 'unit'>) => `${v.toFixed(decimals(l.step))} ${l.unit}`;
export const limitText = (l: Limit) => l.min !== undefined && l.max !== undefined ? `${l.min}–${l.max} ${l.unit}` : l.max !== undefined ? `≤ ${l.max} ${l.unit}` : `≥ ${l.min} ${l.unit}`;

/** Accepted decisions with a numeric constraint. The proposed value is read from the engine's own reason, same unit only. */
export function limits(r: ImpactResult): Limit[] {
  return r.decisions.flatMap((d) => {
    const c = d.record?.status === 'accepted' ? d.record.constraint : undefined;
    if (!c || (c.min === undefined && c.max === undefined)) return [];
    const m = /sets \S+ to (-?\d+(?:\.\d+)?) (\S+?),/.exec(d.reason ?? '');
    const proposed = m && m[2] === c.unit ? +m[1] : undefined;
    const edges = [c.min, c.max, proposed].filter((x): x is number => x !== undefined);
    const a = Math.min(...edges), b = Math.max(...edges);
    const span = Math.max(b - a, Math.abs(c.max ?? c.min!) * 0.04, 1e-6);
    const step = nice(span / 40);
    const pad = Math.max(span * 0.75, step * 10);
    return [{ decision: d.title.split(' ')[0], title: d.title, parameter: c.parameter, min: c.min, max: c.max, unit: c.unit, proposed,
      lo: Math.floor((a - pad) / step) * step, hi: Math.ceil((b + pad) / step) * step, step }];
  });
}

const pct = (v: number, l: Limit) => `${Math.min(100, Math.max(0, ((v - l.lo) / (l.hi - l.lo)) * 100))}%`;

/** Track with the accepted band, the red line(s) at the limit, and a marker for the value. children: the slider, when interactive. */
export function Gauge({ l, value, label, children }: { l: Limit; value?: number; label: string; children?: React.ReactNode }) {
  const live = !!children;   // a slider: the round thumb means draggable; read-only values are a tick
  const outside = value !== undefined && ((l.max !== undefined && value > l.max) || (l.min !== undefined && value < l.min));
  return (
    <div className={`gauge${outside ? ' gauge-outside' : ''}${live ? '' : ' gauge-static'}`}>
      <div className="gauge-track">
        {l.max !== undefined && <span className="gauge-beyond" style={{ left: pct(l.max, l), right: 0 }} />}
        {l.min !== undefined && <span className="gauge-beyond" style={{ left: 0, right: `calc(100% - ${pct(l.min, l)})` }} />}
        {l.max !== undefined && <span className="gauge-line" style={{ left: pct(l.max, l) }} />}
        {l.min !== undefined && <span className="gauge-line" style={{ left: pct(l.min, l) }} />}
        {value !== undefined && <span className="gauge-mark" style={{ left: pct(value, l) }}><span className="gauge-mark-label">{label}</span></span>}
        {children}
      </div>
      <div className="gauge-scale" aria-hidden="true">
        <span>{fmt(l.lo, l)}</span><span>{fmt(l.hi, l)}</span>
        <span className="gauge-limit" style={{ left: pct(l.max ?? l.min!, l) }}>{l.decision} limit {limitText(l)}</span>
      </div>
    </div>
  );
}
