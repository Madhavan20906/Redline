// Traceability graph: hazard → goal → FSR → TSR → SW/HW (with its code files) → test, drawn only from the links
// the engine actually retrieved (result.links). Nothing is laid out that the engine did not return.
// The replay shows the walk's order: outward from the changed items, one hop at a time. Nodes are buttons; edges are decoration.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { testState } from '../../../src/engine/evidence';
import type { ImpactResult, SafetyNode } from '../../../src/engine/model';
import { Close, Refresh, Warning } from './icons';

const COLS = [
  { id: 'hazard', label: 'Hazard' }, { id: 'goal', label: 'Safety goal' }, { id: 'fsr', label: 'FSR' }, { id: 'tsr', label: 'TSR' },
  { id: 'req', label: 'SW / HW · code' }, { id: 'test', label: 'Test' },
] as const;
type Col = (typeof COLS)[number]['id'];
const colOf = (n: SafetyNode): Col => (n.kind === 'swreq' || n.kind === 'hwreq' ? 'req' : n.kind as Col);
const KIND: Record<string, string> = { hazard: 'Hazard', goal: 'Safety goal', fsr: 'Functional safety requirement', tsr: 'Technical safety requirement',
  swreq: 'Software requirement', hwreq: 'Hardware requirement', test: 'Test', change: 'Change' };
const RESULT = { PASSED: 'Passed', FAILED: 'Failed', STALE: 'Out of date', MISSING: 'No result', UNAVAILABLE: 'Unreadable' };   // the same state the test list and the gate use
const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

interface GNode { id: string; col: Col; node: SafetyNode; changed: boolean; gap?: string; hop: number }
const W = 104, H = 40, GX = 14, GY = 10, TOP = 22, ROW = H + 20, GUTTER = 96;   // top-down: level label in a left gutter, beside its row
const REPLAY_MS = 1200;

/** Width of the element, so the layout can turn top-down in a narrow Jira column. */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(el.clientWidth);
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/** ghost: a simulation's before → after drawn on today's graph. Items that drop out, links that are cut, requirements that lose traceability. */
export interface Ghost { nodes: Set<string>; lost: Set<string>; edges: Set<string>; invalid: Set<string> }

export function TraceGraph({ r, onOpen, ghost }: { r: ImpactResult; onOpen: (key: string) => void; ghost?: Ghost }) {
  const [sel, setSel] = useState<string | null>(null);
  const [run, setRun] = useState(0);              // bumping it remounts the canvas, which replays the walk
  const [box, width] = useWidth();
  const vertical = width > 0 && width < 600;

  const g = useMemo(() => {
    const start = new Set(r.start.map((n) => n.key));
    const gapOf = new Map(r.gaps.filter((x) => x.key).map((x) => [x.key!, x.message]));
    const items = [...r.hazards, ...r.goals, ...r.affected, ...r.reverify].filter((n, i, a) => a.findIndex((m) => m.key === n.key) === i);
    const keys = new Set(items.map((n) => n.key));
    const edges = (r.links ?? []).filter(([a, b]) => keys.has(a) && keys.has(b));
    // Hops from the changed items over retrieved links, both directions: the order the walk reached them.
    const hop = new Map([...start].filter((k) => keys.has(k)).map((k) => [k, 0]));
    for (let frontier = [...hop.keys()]; frontier.length;) {
      const next: string[] = [];
      for (const k of frontier) for (const [a, b] of edges) {
        const o = a === k ? b : b === k ? a : null;
        if (o && !hop.has(o)) { hop.set(o, hop.get(k)! + 1); next.push(o); }
      }
      frontier = next;
    }
    const maxHop = Math.max(0, ...hop.values());
    const nodes: GNode[] = items.map((n) => ({ id: n.key, col: colOf(n), node: n, changed: start.has(n.key), gap: gapOf.get(n.key), hop: hop.get(n.key) ?? maxHop + 1 }));
    // The red path: from the changed items up to the hazards, following links upward only.
    const up = new Set(start);
    for (let grew = true; grew;) { grew = false; for (const [a, b] of edges) if (up.has(b) && !up.has(a)) { up.add(a); grew = true; } }
    const cols = COLS.filter((c) => nodes.some((n) => n.col === c.id));   // empty levels are gaps, shown in the list
    return { nodes, edges, cols, up, steps: maxHop + 2 };
  }, [r]);

  const layout = useMemo(() => {
    const pos = new Map<string, { x: number; y: number }>();
    const byCol = g.cols.map((c) => g.nodes.filter((n) => n.col === c.id).sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true })));
    if (!vertical) {
      byCol.forEach((ns, i) => ns.forEach((n, row) => pos.set(n.id, { x: i * (W + GX), y: TOP + row * (H + GY) })));
      const rows = Math.max(1, ...byCol.map((ns) => ns.length));
      return { pos, nw: W, width: g.cols.length * (W + GX) - GX, height: TOP + rows * (H + GY) - GY, labels: g.cols.map((c, i) => ({ ...c, x: i * (W + GX), y: 0 })) };
    }
    const avail = width - 4 - GUTTER;               // 4: the scroller's padding
    const nw = Math.min(240, Math.max(W, Math.floor((avail - (Math.max(1, ...byCol.map((ns) => ns.length)) - 1) * GX) / Math.max(1, ...byCol.map((ns) => ns.length)))));
    byCol.forEach((ns, i) => ns.forEach((n, j) => pos.set(n.id, { x: GUTTER + j * (nw + GX), y: i * ROW })));
    const cw = Math.max(width - 4, GUTTER + Math.max(1, ...byCol.map((ns) => ns.length)) * (nw + GX) - GX);
    return { pos, nw, width: cw, height: g.cols.length * ROW - 20, labels: g.cols.map((c, i) => ({ ...c, x: 0, y: i * ROW + (H - 16) / 2 })) };
  }, [g, vertical, width]);

  const near = useMemo(() => {
    if (!sel) return null;
    const out = new Set([sel]);                     // the whole chain through the selection: above it and below it
    for (const dir of [0, 1] as const) {
      const queue = [sel];
      while (queue.length) {
        const k = queue.shift()!;
        for (const e of g.edges) if (e[dir] === k && !out.has(e[1 - dir])) { out.add(e[1 - dir]); queue.push(e[1 - dir]); }
      }
    }
    return out;
  }, [sel, g.edges]);

  useEffect(() => {
    if (!sel) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setSel(null);
    addEventListener('keydown', esc);
    return () => removeEventListener('keydown', esc);
  }, [sel]);

  if (g.nodes.length < 2) return null;              // one item: the list below says it all
  const selected = g.nodes.find((n) => n.id === sel);
  const step = REPLAY_MS / g.steps;
  const hopOf = new Map(g.nodes.map((n) => [n.id, n.hop]));
  const NW = layout.nw;
  /** Upper p to lower q, reversed when the walk reached q first, so the replay draws each link from the side it came from. */
  const edgePath = (p: { x: number; y: number }, q: { x: number; y: number }, reverse: boolean) => {
    const [x1, y1, x2, y2] = vertical ? [p.x + NW / 2, p.y + H, q.x + NW / 2, q.y] : [p.x + W, p.y + H / 2, q.x, q.y + H / 2];
    const [c1, c2] = vertical ? [`${x1},${(y1 + y2) / 2}`, `${x2},${(y1 + y2) / 2}`] : [`${(x1 + x2) / 2},${y1}`, `${(x1 + x2) / 2},${y2}`];
    return reverse ? `M${x2},${y2} C${c2} ${c1} ${x1},${y1}` : `M${x1},${y1} C${c1} ${c2} ${x2},${y2}`;
  };

  return (
    <div className="tg" ref={box}>
      {ghost ? <p className="meta">On the graph: struck items drop out of this change, dashed links are cut or lost, and amber tags mark lost traceability and tests that would verify nothing.</p> : <div className="tg-bar">
        <span className="tg-legend" aria-hidden="true">
          <span><i className="lg lg-changed" />changed</span><span><i className="lg lg-path" />path to hazard</span><span><i className="lg lg-gap" />gap</span>
        </span>
        <button type="button" className="btn btn-quiet btn-sm" onClick={() => { setSel(null); setRun(run + 1); }}>
          <Refresh size={14} />Replay walk
        </button>
      </div>}
      {width > 0 && (
        <div className="tg-scroll" role="group" aria-label="Traceability graph, as the walk retrieved it. Select an item to focus its chain.">
          <div key={run} className={`tg-canvas${ghost ? '' : ' tg-play'}${vertical ? ' tg-vertical' : ''}`} style={{ width: layout.width, height: layout.height }}>
            {layout.labels.map((c) => <span key={c.id} className="tg-col" style={{ left: c.x, top: c.y, width: vertical ? undefined : W }}>{c.label}</span>)}
            <svg className="tg-edges" width={layout.width} height={layout.height} aria-hidden="true">
              {g.edges.map(([a, b]) => {
                const p = layout.pos.get(a), q = layout.pos.get(b);
                if (!p || !q) return null;
                const on = !near || (near.has(a) && near.has(b));
                const from = Math.min(hopOf.get(a)!, hopOf.get(b)!);
                return <path key={`${a}>${b}`} d={edgePath(p, q, hopOf.get(b)! < hopOf.get(a)!)} pathLength={ghost ? undefined : 1} style={{ '--d': `${from * step}ms`, '--s': `${step}ms` } as React.CSSProperties}
                  className={`tg-edge${g.up.has(a) && g.up.has(b) ? ' tg-path' : ''}${on ? '' : ' tg-dim'}${ghost && (ghost.edges.has(`${a}>${b}`) || ghost.nodes.has(a) || ghost.nodes.has(b)) ? ' tg-cut' : ''}`} />;
              })}
            </svg>
            {g.nodes.map((n) => {
              const p = layout.pos.get(n.id)!;
              const cls = ['tg-node', n.changed && 'tg-changed', n.gap && 'tg-gap', ghost?.nodes.has(n.id) && 'tg-ghost', ghost?.lost.has(n.id) && 'tg-lost', ghost?.invalid.has(n.id) && 'tg-invalid', near && !near.has(n.id) && 'tg-dim', sel === n.id && 'tg-sel'].filter(Boolean).join(' ');
              return (
                <button key={n.id} type="button" className={cls} style={{ left: p.x, top: p.y, width: NW, height: H, '--d': `${n.hop * step}ms` } as React.CSSProperties}
                  aria-pressed={sel === n.id} title={n.node.summary} onClick={() => setSel(sel === n.id ? null : n.id)}
                  aria-label={`${KIND[n.node.kind] ?? n.node.kind} ${n.id}: ${n.node.summary}${n.node.kind === 'test' ? `. ${RESULT[testState(n.node, r.evidence).state]}` : ''}${n.changed ? '. Linked to the change' : ''}${n.gap ? `. Gap: ${n.gap}` : ''}${ghost?.nodes.has(n.id) ? '. Drops out in the simulation' : ''}${ghost?.lost.has(n.id) ? '. Loses traceability in the simulation' : ''}${ghost?.invalid.has(n.id) ? '. Would verify nothing in the simulation' : ''}`}>
                  <span className="tg-key">{n.id}</span>
                  {ghost?.lost.has(n.id) && <span className="tg-lost-tag">traceability lost</span>}
                  {ghost?.invalid.has(n.id) && <span className="tg-lost-tag">verifies nothing</span>}
                  {n.node.kind === 'goal' && n.node.asil && <span className={`tg-asil asil-${n.node.asil}`}>{n.node.asil}</span>}
                  {n.gap && <Warning size={12} className="tg-gap-icon" />}
                  {n.node.kind === 'test' && <span className="tg-sub">{RESULT[testState(n.node, r.evidence).state]}</span>}
                  {!!n.node.files?.length && <span className="tg-sub">{n.node.files.map((f) => f.split('/').pop()).join(', ')}</span>}
                  {vertical && n.node.kind !== 'test' && !n.node.files?.length && <span className="tg-sub">{n.node.summary}</span>}
                </button>
              );
            })}
          </div>
        </div>
      )}
      <div aria-live="polite">
        {selected && near ? (
          <div className="tg-card">
            <div className="tg-card-head">
              <span className="meta">{KIND[selected.node.kind] ?? selected.node.kind}</span>
              <button type="button" className="icon-btn" aria-label="Clear focus" onClick={() => setSel(null)}><Close size={14} /></button>
            </div>
            <p><code className="tg-card-key">{selected.id}</code> {selected.node.summary}</p>
            {selected.gap && <p className="tg-card-gap"><Warning size={14} />{selected.gap}</p>}
            <p className="meta">
              {selected.changed ? 'Linked to the change. ' : `Reached ${plural(selected.hop, 'hop')} from the change. `}
              {`${plural(g.edges.filter(([a, b]) => a === sel || b === sel).length, 'retrieved link')}, ${plural(near.size - 1, 'item')} in its chain.`}
              {selected.node.files?.length ? ` Code: ${selected.node.files.join(', ')} (from its "Files:" line, file-level).` : ''}
            </p>
            <button type="button" className="btn btn-sm tg-card-open" onClick={() => onOpen(selected.id)}>Open {selected.id}</button>
          </div>
        ) : <p className="meta">Every line is a Jira link the walk retrieved. Select an item to focus its chain; Esc clears.</p>}
      </div>
    </div>
  );
}
