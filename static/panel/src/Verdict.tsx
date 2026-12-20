// The first thing anyone reads: the verdict, the line it sits behind, and what is left before the gate opens.
// The meter only draws conditions(); whether Approve is enabled is still gate()'s call alone.
import { useEffect, useId, useState } from 'react';
import type { Gate, PanelData } from '../../../src/panel/view';
import { conditions } from './conditions';
import { Fingerprint, Lock } from './icons';

export type Tone = 'blocked' | 'ready' | 'approved' | 'unknown';
const WORD: Record<Tone, string> = { blocked: 'Blocked', ready: 'Ready to approve', approved: 'Approved', unknown: 'Manual review' };

/** Opens a collapsed section and moves focus to it, so a meter segment leads straight to the work. */
export function jumpTo(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  if (el instanceof HTMLDetailsElement) el.open = true;
  el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  el.querySelector<HTMLElement>('summary')?.focus({ preventScroll: true });
}

export function VerdictStrip({ d, g, tone, badge, headline, meta, children }: {
  d: PanelData; g: Gate; tone: Tone; badge: React.ReactNode; headline: React.ReactNode; meta: string; children?: React.ReactNode;
}) {
  const cs = conditions(d);
  const met = cs.filter((c) => c.met).length;
  const open = tone === 'approved' || g.canApprove;
  return (
    <section className={`verdict verdict-${tone}`} aria-labelledby="headline">
      <div className="verdict-top">
        {badge}
        <p className="verdict-word" aria-live="polite">{WORD[tone]}</p>
        {d.assessment && <Assessment id={d.assessment.id} />}
      </div>
      <h2 id="headline" className="headline">{headline}</h2>
      {children}
      <div className="meter">
        <div className="meter-track" aria-hidden="true">
          {cs.map((c) => (
            <span key={c.id} className={`seg-bar seg-${c.state}`}>
              {c.ticks && c.ticks.total > 1 && Array.from({ length: c.ticks.total }, (_, i) => <span key={i} className={i < c.ticks!.done ? 'tick tick-on' : 'tick'} />)}
            </span>
          ))}
          <span className={`meter-line${open ? ' meter-line-open' : ''}`}><Lock size={16} open={open} /></span>
        </div>
        <ol className="meter-legend" aria-label={`Approval gate: ${met} of ${cs.length} conditions met`}>
          {cs.map((c) => (
            <li key={c.id}>
              <button type="button" className={`seg seg-${c.state}`} onClick={() => jumpTo(c.target)}
                aria-label={`${c.label}: ${c.value}${c.met ? ', met' : ', not met'}. Go to ${c.label.toLowerCase()}.`}>
                <span className="seg-label">{c.label}</span>
                <span className="seg-value">{c.value}</span>
              </button>
            </li>
          ))}
        </ol>
      </div>
      <p className="meta">{meta}</p>
    </section>
  );
}

/** The assessment fingerprint: signatures are bound to it, so it is worth being able to read. */
function Assessment({ id }: { id: string }) {
  const [shown, setShown] = useState(false);
  const tip = useId();
  useEffect(() => {
    if (!shown) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setShown(false);
    addEventListener('keydown', esc);
    return () => removeEventListener('keydown', esc);
  }, [shown]);
  return (
    <span className="fp-wrap">
      <button type="button" className="fp" aria-expanded={shown} aria-describedby={tip} onClick={() => setShown(!shown)} onBlur={() => setShown(false)}>
        <Fingerprint size={14} /><code>{id.slice(0, 8)}</code>
      </button>
      <span id={tip} role="tooltip" className={`fp-tip${shown ? ' fp-tip-shown' : ''}`}>
        Assessment <code>{id}</code>: a hash of what this analysis decided, with the policy and role-map versions. Sign-offs are bound to it. If the safety case changes, the hash changes and those sign-offs stop counting.
      </span>
    </span>
  );
}
