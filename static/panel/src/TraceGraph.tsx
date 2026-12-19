// Traceability graph: hazard → goal → FSR → TSR → SW/HW (with its code files) → test, drawn from the links
// the engine actually retrieved (result.links). Code files come from each requirement's "Files:" line. Nothing is laid out that the
// engine did not return. Nodes are buttons (keyboard and screen-reader reachable); edges are decoration.
import { useMemo, useState } from 'react';
import type { ImpactResult, SafetyNode } from '../../../src/engine/model';

const COLS = [
  { id: 'hazard', label: 'Hazard' }, { id: 'goal', label: 'Safety goal' }, { id: 'fsr', label: 'FSR' }, { id: 'tsr', label: 'TSR' },
  { id: 'req', label: 'SW / HW · code' }, { id: 'test', label: 'Test' },
] as const;
type Col = (typeof COLS)[number]['id'];
const colOf = (n: SafetyNode): Col => (n.kind === 'swreq' || n.kind === 'hwreq' ? 'req' : n.kind as Col);

interface GNode { id: string; col: Col; label: string; sub: string; node: SafetyNode; changed: boolean; gap?: string }
const W = 104, H = 40, GX = 14, GY = 10, TOP = 26;

export function TraceGraph({ r, onOpen }: { r: ImpactResult; onOpen: (key: string) => void }) {
  const [sel, setSel] = useState<string | null>(null);
  const g = useMemo(() => {
    const start = new Set(r.start.map((n) => n.key));
    const gapOf = new Map(r.gaps.filter((x) => x.key).map((x) => [x.key!, x.message]));
    const items = [...r.hazards, ...r.goals, ...r.affected, ...r.reverify].filter((n, i, a) => a.findIndex((m) => m.key === n.key) === i);
    const nodes: GNode[] = items.map((n) => ({ id: n.key, col: colOf(n), label: n.key, sub: n.summary, node: n, changed: start.has(n.key), gap: gapOf.get(n.key) }));
    const edges = r.links ?? [];
    const pos = new Map<string, { x: number; y: number }>();
    const rows: Record<string, number> = {};
    const cols = COLS.filter((c) => nodes.some((n) => n.col === c.id));   // empty levels are gaps, shown in the list
    for (const c of cols) for (const n of nodes.filter((x) => x.col === c.id).sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }))) {
      const i = cols.findIndex((x) => x.id === c.id), row = rows[c.id] = (rows[c.id] ?? -1) + 1;
      pos.set(n.id, { x: i * (W + GX), y: TOP + row * (H + GY) });
    }
    const height = TOP + Math.max(1, ...Object.values(rows).map((v) => v + 1)) * (H + GY);
    return { nodes, edges, pos, height, cols, width: cols.length * (W + GX) - GX };
  }, [r]);

  const near = useMemo(() => {
    if (!sel) return null;
    // The whole chain through the selection: everything above it and everything below it.
    const out = new Set([sel]);
    for (const dir of [0, 1] as const) {
      const queue = [sel];
      while (queue.length) {
        const k = queue.shift()!;
        for (const e of g.edges) if (e[dir] === k && !out.has(e[1 - dir])) { out.add(e[1 - dir]); queue.push(e[1 - dir]); }
      }
    }
    return out;
  }, [sel, g.edges]);
  const selected = g.nodes.find((n) => n.id === sel);

  if (g.nodes.length < 2) return null;   // one item: the list below says it all
  return (
    <div className="tg">
      <div className="tg-scroll" role="group" aria-label="Traceability graph. Select an item to highlight its links.">
        <div className="tg-canvas" style={{ width: g.width, height: g.height }}>
          {g.cols.map((c, i) => <span key={c.id} className="tg-col" style={{ left: i * (W + GX), width: W }}>{c.label}</span>)}
          <svg className="tg-edges" width={g.width} height={g.height} aria-hidden="true">
            {g.edges.map(([a, b]) => {
              const p = g.pos.get(a), q = g.pos.get(b);
              if (!p || !q) return null;
              const x1 = p.x + W, y1 = p.y + H / 2, x2 = q.x, y2 = q.y + H / 2, mx = (x1 + x2) / 2;
              const on = !near || (near.has(a) && near.has(b));
              return <path key={`${a}>${b}`} d={`M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`}
                className={`tg-edge${on ? '' : ' tg-dim'}`} />;
            })}
          </svg>
          {g.nodes.map((n) => {
            const p = g.pos.get(n.id)!;
            const cls = ['tg-node', n.changed && 'tg-changed', n.gap && 'tg-gap', near && !near.has(n.id) && 'tg-dim', sel === n.id && 'tg-sel'].filter(Boolean).join(' ');
            return (
              <button key={n.id} type="button" className={cls} style={{ left: p.x, top: p.y, width: W, height: H }}
                aria-pressed={sel === n.id} title={n.sub} onClick={() => setSel(sel === n.id ? null : n.id)}>
                <span className="tg-key">{n.label}</span>
                {n.node.kind === 'goal' && n.node.asil && <span className={`tg-asil asil-${n.node.asil}`}>{n.node.asil}</span>}
                {n.node.kind === 'test' && <span className="tg-sub">{n.node.lastResult ?? 'no result'}</span>}
                {!!n.node.files?.length && <span className="tg-sub">{n.node.files.map((f) => f.split('/').pop()).join(', ')}</span>}
              </button>
            );
          })}
        </div>
      </div>
      <div className="tg-detail" aria-live="polite">
        {selected ? (
          <>
            <p><strong>{selected.node.kind.toUpperCase()} {selected.id}</strong> · {selected.sub}</p>
            <p className="meta">
              {selected.changed ? 'Linked to the change. ' : ''}
              {selected.gap ? `${selected.gap} ` : ''}
              {`${g.edges.filter(([a, b]) => a === sel || b === sel).length} retrieved link(s).`}
              {selected.node.files?.length ? ` Code: ${selected.node.files.join(', ')} (from its "Files:" line, file-level).` : ''}
            </p>
            {<button type="button" className="btn btn-link btn-sm" onClick={() => onOpen(selected.id)}>Open {selected.id}</button>}
          </>
        ) : <p className="meta">Every line is a Jira link the walk retrieved. Red fill: linked to the change. Dashed outline: a gap. Select an item to trace its chain.</p>}
      </div>
    </div>
  );
}
