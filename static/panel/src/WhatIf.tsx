// What-if on the panel: try edits against an in-memory copy of the safety case and see what would change.
import { useState } from 'react';
import type { PanelSimulation } from '../../../src/engine/simulate';
import { Alert } from './icons';
import { ROLE_LABEL } from '../../../src/engine/signoffs';

const EXAMPLES = ['set charge_cutoff_voltage = 4.20 V', 'asil {goal} D', 'remove {test}', 'unlink {req} {up}'];

export function WhatIf({ simulate, open, hints }: { simulate: (edits: string) => Promise<PanelSimulation>; open: (key: string) => void; hints: { goal?: string; test?: string; req?: string; up?: string } }) {
  const examples = EXAMPLES.map((e) => e.replace(/\{(\w+)\}/g, (_, k: keyof typeof hints) => hints[k] ?? '')).filter((e) => !/\s$|\s\s/.test(e));
  const [edits, setEdits] = useState(examples[0] ?? '');
  const [res, setRes] = useState<PanelSimulation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true); setError(null);
    try { setRes(await simulate(edits)); } catch (e) { setRes(null); setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  const keys = (xs: string[], tone: 'add' | 'del') => xs.map((k) => <button key={k} type="button" className={`keylink keylink-${tone}`} onClick={() => open(k)}>{tone === 'add' ? '+' : '−'} {k}</button>);
  const rows = res ? ([['Safety goals', res.goals], ['Hazards', res.hazards], ['Requirements', res.requirements], ['Tests to re-run', res.tests]] as const).filter(([, x]) => x.added.length || x.removed.length) : [];
  return (
    <div className="whatif">
      <p className="meta">Try edits on a copy of the safety case. Nothing is written to Jira. One per line: <code>set parameter = value unit</code>, <code>remove KEY</code>, <code>asil KEY D</code>, <code>unlink KEY KEY</code>, <code>link KEY KEY</code>.</p>
      <div className="chips">{examples.map((e) => <button key={e} type="button" className="chip" onClick={() => setEdits(e)}>{e}</button>)}</div>
      <label className="field">
        <span className="sr-only">Edits</span>
        <textarea rows={3} spellCheck={false} value={edits} onChange={(e) => setEdits(e.target.value)} />
      </label>
      <button type="button" className="btn" disabled={busy || !edits.trim()} aria-busy={busy} onClick={() => void run()}>{busy ? 'Simulating…' : 'Simulate'}</button>
      {error && <div className="flash" role="alert"><Alert size={16} /><span>{error}</span></div>}
      {res && (
        <div className="whatif-result" role="status">
          <p className={`whatif-asil whatif-${res.asil.direction}`}>ASIL {res.asil.before} → {res.asil.after}{res.asil.direction === 'same' ? ' (unchanged)' : ''}</p>
          <ul className="whatif-risk">{res.risk.map((r) => <li key={r}>{r}</li>)}</ul>
          {rows.map(([label, x]) => <p key={label} className="whatif-row"><span className="field-label">{label}</span>{keys(x.added, 'add')}{keys(x.removed, 'del')}</p>)}
          {!!(res.signoffs.added.length || res.signoffs.removed.length) && <p className="whatif-row"><span className="field-label">Sign-offs</span>{[...res.signoffs.added.map((s) => `+ ${(ROLE_LABEL as Record<string, string>)[s] ?? s}`), ...res.signoffs.removed.map((s) => `− ${(ROLE_LABEL as Record<string, string>)[s] ?? s}`)].join(', ')}</p>}
          {[...res.lostTraceability.map((t) => `Loses traceability: ${t}`), ...res.invalidTests.map((t) => `Invalid test: ${t}`), ...res.gaps.added.map((g) => `New gap: ${g.replace(/^\w[\w-]* [^:]*: /, '')}`)].map((t) => <p key={t} className="meta">{t}</p>)}
        </div>
      )}
    </div>
  );
}
