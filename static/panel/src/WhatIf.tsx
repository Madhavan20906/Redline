// What if: drag a decision's value across its red line, or point at edits on the graph, and the engine re-walks a copy
// of the safety case (the existing simulate resolver). Nothing is written to Jira. Every verdict shown here is the engine's.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ImpactResult } from '../../../src/engine/model';
import type { PanelSimulation } from '../../../src/engine/simulate';
import { ROLE_LABEL } from '../../../src/engine/signoffs';
import { Gauge, fmt, limitText, limits } from './Gauge';
import { Alert, Info } from './icons';
import { TraceGraph } from './TraceGraph';

const KEY = /\b[A-Z][A-Z0-9]*-\d+\b/g;
const DEBOUNCE_MS = 400;
/** The edit as the engine parsed it, so the result names exactly what it answers. */
const editText = (e: PanelSimulation['edits'][number]) => e.op === 'set' ? `${e.parameter} = ${e.value} ${e.unit}` : e.op === 'remove' ? `remove ${e.key}`
  : e.op === 'asil' ? `asil ${e.key} ${e.asil ?? 'unknown'}` : `${e.op} ${e.a} ${e.b}`;

/** Edits a reviewer can point at, built from what the walk returned. */
function suggestions(r: ImpactResult) {
  const out: { edit: string; label: string }[] = [];
  const goal = r.goals.find((g) => g.asil);
  if (goal?.asil && goal.asil !== 'D') out.push({ edit: `asil ${goal.key} D`, label: `${goal.key} to ASIL D` });
  if (goal?.asil && goal.asil !== 'QM') out.push({ edit: `asil ${goal.key} QM`, label: `${goal.key} to QM` });
  const req = r.start[0]?.key;
  const up = r.links?.find(([, l]) => l === req)?.[0];
  if (req && up) out.push({ edit: `unlink ${req} ${up}`, label: `Cut ${req} from ${up}` });
  for (const t of r.reverify.slice(0, 2)) out.push({ edit: `remove ${t.key}`, label: `Remove ${t.key}` });
  return out;
}

export function WhatIf({ r, simulate, open }: { r: ImpactResult; simulate: (edits: string) => Promise<PanelSimulation>; open: (key: string) => void }) {
  const lims = useMemo(() => limits(r), [r]);
  const sugg = useMemo(() => suggestions(r), [r]);
  const start = () => Object.fromEntries(lims.map((l) => [l.decision, l.proposed ?? l.max ?? l.min!]));
  const [values, setValues] = useState<Record<string, number>>(start);
  const [moved, setMoved] = useState<Set<string>>(new Set());
  const [picked, setPicked] = useState<string[]>([]);
  const [typed, setTyped] = useState('');
  const [res, setRes] = useState<PanelSimulation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const req = useRef(0);

  const edits = [...lims.filter((l) => moved.has(l.decision)).map((l) => `set ${l.parameter} = ${values[l.decision]} ${l.unit}`), ...picked, ...typed.split('\n').map((x) => x.trim()).filter(Boolean)].join('\n');

  useEffect(() => {
    if (!edits) { setRes(null); setError(null); setBusy(false); return; }
    const id = ++req.current;
    setBusy(true);
    const t = setTimeout(() => {
      simulate(edits).then((x) => { if (id === req.current) { setRes(x); setError(null); } },
        (e) => { if (id === req.current) { setRes(null); setError(e instanceof Error ? e.message : String(e)); } })
        .finally(() => { if (id === req.current) setBusy(false); });
    }, DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [edits, simulate]);

  const reset = () => { req.current++; setValues(start()); setMoved(new Set()); setPicked([]); setTyped(''); setRes(null); setError(null); setBusy(false); };
  const ghost = useMemo(() => {
    if (!res) return undefined;
    const nodes = new Set([res.goals, res.hazards, res.requirements, res.tests].flatMap((x) => x.removed));
    for (const e of res.edits) if (e.op === 'remove') nodes.add(e.key);
    const lost = new Set(res.lostTraceability.flatMap((t) => t.match(KEY)?.slice(0, 1) ?? []));
    const edges = new Set(res.edits.flatMap((e) => e.op === 'unlink' ? [`${e.a}>${e.b}`, `${e.b}>${e.a}`] : []));
    const invalid = new Set(res.invalidTests.flatMap((t) => t.match(KEY)?.slice(0, 1) ?? []));
    return { nodes, lost, edges, invalid };
  }, [res]);
  const keys = (xs: string[], tone: 'add' | 'del') => xs.map((k) => <button key={k} type="button" className={`keylink keylink-${tone}`} onClick={() => open(k)}>{tone === 'add' ? '+' : '−'} {k}</button>);
  const rows = res ? ([['Safety goals', res.goals], ['Hazards', res.hazards], ['Requirements', res.requirements], ['Tests to re-run', res.tests]] as const).filter(([, x]) => x.added.length || x.removed.length) : [];
  const role = (s: string) => (ROLE_LABEL as Record<string, string>)[s] ?? s;

  return (
    <div className="whatif">
      <div className="sim-banner" role="note">
        <Info size={16} /><span><strong>Simulation.</strong> Nothing is written to Jira. Redline re-walks a copy of the safety case.</span>
        <button type="button" className="btn btn-quiet btn-sm" onClick={reset} disabled={!edits && !res}>Reset</button>
      </div>

      {lims.map((l) => {
        const v = values[l.decision];
        return (
          <div key={l.decision} className="wi-block">
            <p className="wi-label"><code>{l.parameter}</code> <span className="muted">against {l.decision} ({limitText(l)})</span></p>
            <Gauge l={l} value={v} label={fmt(v, l)}>
              <input type="range" className="gauge-input" min={l.lo} max={l.hi} step={l.step} value={v}
                aria-label={`${l.parameter}, simulated value`} aria-valuetext={`${fmt(v, l)}; ${l.decision} accepts ${limitText(l)}`}
                onChange={(e) => { const v = +e.target.value; setValues((x) => ({ ...x, [l.decision]: v })); setMoved((m) => new Set(m).add(l.decision)); }} />
            </Gauge>
          </div>
        );
      })}

      {sugg.length > 0 && (
        <div className="wi-block">
          <p className="wi-label">Point at an edit <span className="muted">(select several to combine)</span></p>
          <div className="chips">
            {sugg.map((s) => (
              <button key={s.edit} type="button" className={`chip${picked.includes(s.edit) ? ' chip-on' : ''}`} aria-pressed={picked.includes(s.edit)} title={s.edit}
                onClick={() => setPicked((p) => p.includes(s.edit) ? p.filter((x) => x !== s.edit) : [...p, s.edit])}>{s.label}</button>
            ))}
          </div>
        </div>
      )}

      <details className="wi-typed">
        <summary>Type edits</summary>
        <p className="meta">One per line: <code>set parameter = value unit</code>, <code>remove KEY</code>, <code>asil KEY D</code>, <code>unlink KEY KEY</code>, <code>link KEY KEY</code>.</p>
        <label className="field"><span className="sr-only">Edits</span>
          <textarea rows={3} spellCheck={false} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={lims[0] ? `set ${lims[0].parameter} = ${lims[0].max ?? lims[0].min} ${lims[0].unit}` : 'remove KEY'} /></label>
      </details>

      <div className="wi-result" aria-live="polite" aria-busy={busy}>
        {error ? <div className="flash" role="alert"><Alert size={16} /><span>{error}</span></div>
          : busy ? <p className="meta">Re-walking the safety case…</p>
            : !res ? <p className="meta">Move the value or pick an edit to see what the engine would decide.</p> : (
              <>
                <p className="wi-for"><span className="wi-row-label">Engine result for</span>{res.edits.map((e, i) => <code key={i}>{editText(e)}</code>)}</p>
                <p className={res.asil.direction === 'same' ? 'meta' : `wi-asil wi-${res.asil.direction}`}>ASIL {res.asil.before} → {res.asil.after}{res.asil.direction === 'same' ? ' (unchanged)' : ''}</p>
                {res.risk.length > 0 && <ul className="wi-risk">{res.risk.map((x) => <li key={x}>{x}</li>)}</ul>}
                {rows.map(([label, x]) => <p key={label} className="wi-row"><span className="wi-row-label">{label}</span>{keys(x.added, 'add')}{keys(x.removed, 'del')}</p>)}
                {!!(res.signoffs.added.length || res.signoffs.removed.length) && <p className="wi-row"><span className="wi-row-label">Sign-offs</span>{[...res.signoffs.added.map((s) => `+ ${role(s)}`), ...res.signoffs.removed.map((s) => `− ${role(s)}`)].join(', ')}</p>}
                {res.gaps.added.map((g) => <p key={g} className="meta">New gap: {g.replace(/^\w[\w-]* [^:]*: /, '')}</p>)}
                {ghost && (ghost.nodes.size > 0 || ghost.lost.size > 0 || ghost.edges.size > 0 || ghost.invalid.size > 0) && <TraceGraph r={r} onOpen={open} ghost={ghost} />}
              </>
            )}
      </div>
    </div>
  );
}
