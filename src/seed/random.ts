import { ASIL_ORDER, Kind, SafetyNode } from '../engine/model';
import { MemoryGraph } from '../engine/memory';

// Random safety case generator: proves the engine is not keyed to the sample.
// Seeded PRNG so failures reproduce.
export function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const KINDS: Kind[] = ['hazard', 'goal', 'fsr', 'tsr', 'swreq', 'test'];

export function randomCase(size: number, seed: number, opts: { extraEdges?: number; cycles?: boolean } = {}) {
  const rnd = mulberry32(seed);
  const pick = <T>(a: T[]) => a[Math.floor(rnd() * a.length)];
  const g = new MemoryGraph();
  const byKind = new Map<Kind, SafetyNode[]>(KINDS.map((k) => [k, []]));
  for (let i = 0; i < size; i++) {
    const kind = i < KINDS.length ? KINDS[i] : pick(KINDS);
    const n: SafetyNode = {
      key: `R-${i + 1}`, kind, summary: `random ${kind} ${i + 1}`,
      asil: kind === 'goal' ? pick(ASIL_ORDER) : undefined,
      files: kind === 'swreq' ? [`src/gen/f${i + 1}.c`] : undefined,
      owner: `user${(i % 5) + 1}`,
    };
    g.add(n);
    byKind.get(kind)!.push(n);
    // Usually link to something one level up; sometimes leave orphaned (gaps).
    const idx = KINDS.indexOf(kind);
    if (idx > 0 && rnd() < 0.85) {
      const parents = byKind.get(KINDS[idx - 1])!;
      if (parents.length) g.link(n.key, pick(parents).key);
    }
  }
  const all = [...byKind.values()].flat();
  // Extra edges, including same-level and skip-level links, which create cycles in the undirected graph.
  for (let e = 0; e < (opts.extraEdges ?? Math.floor(size / 4)); e++) g.link(pick(all).key, pick(all).key);
  // A few change requests pointing at random items.
  const changes: string[] = [];
  for (let c = 0; c < 5; c++) {
    const key = `RC-${c + 1}`;
    g.add({ key, kind: 'change', summary: `random change ${c + 1}` });
    const targets = 1 + Math.floor(rnd() * 3);
    for (let t = 0; t < targets; t++) g.link(key, pick(all.filter((n) => n.kind !== 'hazard')).key);
    changes.push(key);
  }
  return { graph: g, nodes: all, changes };
}
