// Engine invariants under adversarial input: random graphs with cycles, self-links, dangling links, missing
// ASILs, contradictory data, unreadable Confluence and the walk cap. Each property is checked on every case.
// `npm run evidence` writes the counts to docs/EVIDENCE.md (see evidence.test.ts).
import { analyze, NODE_CAP } from '../src/engine/walk';
import { MemoryGraph } from '../src/engine/memory';
import { snapshot } from '../src/engine/assessment';
import { gate, PanelData, requiredRoles } from '../src/panel/view';
import { simulate, Edit } from '../src/engine/simulate';
import { mulberry32, randomCase } from '../src/seed/random';
import { ImpactResult, SafetyNode } from '../src/engine/model';
import { DEFAULT_MATRIX } from '../src/engine/signoffs';

/** A panel where every required person has signed and every decision has a verdict: only the engine can block it. */
function bestCase(r: ImpactResult, over: Partial<PanelData> = {}): PanelData {
  const base = { issueKey: 'X-1', me: { accountId: 'a', name: 'A' }, onboarding: { show: false, sampleLoaded: false, reviewSent: true }, result: r,
    signatures: [], verdicts: Object.fromEntries(r.decisions.map((x) => [x.id, { verdict: 'no-conflict' as const, by: 'A', at: '' }])),
    source: 'jira' as const, decisionsReadable: true, roleMap: { version: 1, by: 'A', at: '' }, ...over } as PanelData;
  return { ...base, signatures: requiredRoles(base).map((role) => ({ role, by: 'P', accountId: `p-${role}`, at: '', assessment: 'x' })) };
}

/** Adversarial variant of a random case: cycles, self-links, links to missing items, goals without ASIL, bad data. */
function adversarial(size: number, seed: number) {
  const c = randomCase(size, seed, { extraEdges: Math.floor(size / 2) });
  const rnd = mulberry32(seed * 7919);
  for (const n of c.nodes) {
    if (rnd() < 0.05) c.graph.link(n.key, n.key);                                // self-link
    if (rnd() < 0.03) c.graph.link(n.key, `GHOST-${seed}`);                       // dangling link (no such item)
    if (n.kind === 'goal' && rnd() < 0.15) n.asil = undefined;                     // unknown ASIL
    if (rnd() < 0.02) n.findings = [`${n.key}: property and labels disagree.`];    // contradictory typed data
  }
  return c;
}

const counts: Record<string, number> = {};
const tally = (k: string) => { counts[k] = (counts[k] ?? 0) + 1; };
afterAll(() => { (globalThis as Record<string, unknown>).__invariantCounts = counts; });

const CASES = Array.from({ length: 40 }, (_, i) => ({ size: [40, 120, 400][i % 3], seed: 1000 + i }));

describe.each(CASES)('adversarial case $size items, seed $seed', ({ size, seed }) => {
  test('termination, gap detection, gate blocking, unknown ASIL, determinism', async () => {
    const { graph, changes } = adversarial(size, seed);
    for (const ck of changes) {
      const r = await analyze(graph, { changeKey: ck });
      // I1 Termination: cycles and self-links end, and never visit more than the cap (+ the change itself).
      expect(r.visitedCount).toBeLessThanOrEqual(NODE_CAP + 1); tally('terminated');
      // I2 Broken traceability is detected: a start item with no goal above it has a no-goal gap.
      for (const s of r.start.filter((n) => n.kind !== 'goal' && n.kind !== 'hazard')) {
        const up = await analyze(graph, { changeKey: s.key });
        if (!up.goals.length && !up.truncated) { expect(r.gaps.some((g) => g.type === 'no-goal' && g.key === s.key)).toBe(true); tally('no-goal detected'); }
      }
      const g = gate(bestCase(r));
      // I3 A missing verification test blocks approval even when everyone has signed.
      if (r.gaps.some((x) => x.type === 'unverified')) { expect(g.canApprove).toBe(false); tally('untested blocked'); }
      // I4 Unknown ASIL needs manual review: every role signs, and approval waits for the data to be fixed.
      if (r.goals.some((x) => !x.asil)) {
        if (r.goals.every((x) => !x.asil)) expect(r.signoffs).toEqual(DEFAULT_MATRIX.unknown);   // no ASIL at all: every role
        expect(r.gaps.some((x) => x.type === 'unresolved')).toBe(true); expect(g.canApprove).toBe(false); tally('unknown ASIL blocked');
      }
      // I5 Contradictory data is never guessed around.
      if ([...r.start, ...r.goals, ...r.affected, ...r.reverify, ...r.hazards].some((n) => n.findings?.length)) { expect(g.canApprove).toBe(false); tally('bad data blocked'); }
      // I6 Unreadable Confluence never approves silently.
      expect(gate(bestCase(r, { decisionsReadable: false })).canApprove).toBe(false); tally('confluence down blocked');
      // I7 Not-in-case never "passes": it can't be approved as a safety change.
      if (r.relevance === 'not-in-safety-case') { expect(g.canApprove).toBe(false); tally('not-in-case blocked'); }
      // I8 Deterministic replay: same graph, same answer, same assessment id.
      const again = await analyze(graph, { changeKey: ck });
      expect(snapshot(again, again.signoffs).id).toBe(snapshot(r, r.signoffs).id); tally('replayed identically');
    }
  });
});

test('I9 incomplete traversal is bounded, reported, and escalated to the safety manager', async () => {
  const { graph, changes } = randomCase(400, 77);
  let seen = 0;
  for (const cap of [3, 5, 20]) for (const ck of changes) {
    let reads = 0, fan = 0;
    const counting = { node: (k: string) => graph.node(k), requirementsForFile: (p: string) => graph.requirementsForFile(p), decisionsFor: (k: string[]) => graph.decisionsFor(k),
      neighbours: async (k: string) => { reads++; const ns = await graph.neighbours(k); fan = Math.max(fan, ns.length); return ns; } };
    const r = await analyze(counting, { changeKey: ck }, { cap });
    expect(reads).toBeLessThanOrEqual(cap + 1);                 // expansion stops at the cap (+1: the change itself)
    expect(r.visitedCount).toBeLessThanOrEqual(cap + fan + 1);   // seen may hold the last expansion's neighbours
    if (r.truncated) { seen++; expect(requiredRoles(bestCase(r))).toContain('safety-manager'); }   // incomplete → the safety manager must sign too
  }
  expect(seen).toBeGreaterThan(0); counts['truncation reported'] = seen;
});

test('I10 insertion order does not matter: a shuffled copy of the graph gives the same assessment ids', async () => {
  for (const seed of [3, 4, 5, 6, 7]) {
    const { graph, nodes, changes } = randomCase(200, seed);
    const rnd = mulberry32(seed);
    const all: SafetyNode[] = [...nodes, ...changes.map((k) => graph.get(k)!)];
    const shuffled = [...all].sort(() => rnd() - 0.5);
    const links: [string, string][] = [];
    for (const n of all) for (const m of await graph.neighbours(n.key)) if (n.key < m.key) links.push([n.key, m.key]);
    const copy = new MemoryGraph(shuffled.map((n) => ({ ...n })), links.sort(() => rnd() - 0.5));
    for (const ck of changes) {
      const a = await analyze(graph, { changeKey: ck }), b = await analyze(copy, { changeKey: ck });
      expect(snapshot(b, b.signoffs).id).toBe(snapshot(a, a.signoffs).id);
      counts['order independent'] = (counts['order independent'] ?? 0) + 1;
    }
  }
});

test('I11 monotonicity: adding a link never loses a goal or a test; removing an item never adds one', async () => {
  for (const seed of [11, 12, 13, 14, 15, 16]) {
    const { graph, nodes, changes } = randomCase(150, seed);
    const rnd = mulberry32(seed);
    for (const ck of changes) {
      const before = await analyze(graph, { changeKey: ck });
      if (before.truncated) continue;
      const [a, b] = [nodes[Math.floor(rnd() * nodes.length)], nodes[Math.floor(rnd() * nodes.length)]];
      const more = await simulate(graph, ck, [{ op: 'link', a: a.key, b: b.key }]);
      if (!more.after.truncated) { expect(more.goals.removed).toEqual([]); expect(more.tests.removed).toEqual([]); }
      const victim = nodes[Math.floor(rnd() * nodes.length)];
      if (before.start.every((s) => s.key !== victim.key)) {
        const less = await simulate(graph, ck, [{ op: 'remove', key: victim.key }]);
        expect(less.goals.added).toEqual([]); expect(less.tests.added).toEqual([]);
      }
      counts['monotone'] = (counts['monotone'] ?? 0) + 1;
    }
  }
});

test('I12 differential: the overlay simulator equals analysing an independently edited copy of the graph', async () => {
  for (const seed of [21, 22, 23, 24, 25, 26, 27, 28]) {
    const { graph, nodes, changes } = randomCase(120, seed);
    const rnd = mulberry32(seed);
    const pick = () => nodes[Math.floor(rnd() * nodes.length)].key;
    for (const ck of changes) {
      const edits: Edit[] = [{ op: 'remove', key: pick() }, { op: 'unlink', a: pick(), b: pick() }, { op: 'link', a: pick(), b: pick() },
        { op: 'asil', key: nodes.find((n) => n.kind === 'goal')!.key, asil: 'D' }];
      if (edits.some((e) => e.op === 'remove' && e.key === ck)) continue;
      // Independent edit: rebuild a MemoryGraph and mutate it directly.
      const links: [string, string][] = [];
      const all = [...nodes, ...changes.map((k) => graph.get(k)!)];
      for (const n of all) for (const m of await graph.neighbours(n.key)) if (n.key < m.key) links.push([n.key, m.key]);
      const copy = new MemoryGraph(all.map((n) => ({ ...n })), links);
      for (const e of edits) {
        if (e.op === 'remove') copy.remove(e.key);
        else if (e.op === 'unlink') copy.unlink(e.a, e.b);
        else if (e.op === 'link') copy.link(e.a, e.b);
        else if (e.op === 'asil') copy.get(e.key)!.asil = e.asil ?? undefined;
      }
      const sim = await simulate(graph, ck, edits);
      const ref = await analyze(copy, { changeKey: ck });
      const keys = (xs: { key: string }[]) => xs.map((n) => n.key).sort().join(',');
      expect({ asil: sim.after.highestAsil, goals: keys(sim.after.goals), tests: keys(sim.after.reverify), req: keys(sim.after.affected), gaps: sim.after.gaps.length })
        .toEqual({ asil: ref.highestAsil, goals: keys(ref.goals), tests: keys(ref.reverify), req: keys(ref.affected), gaps: ref.gaps.length });
      counts['simulator = edited copy'] = (counts['simulator = edited copy'] ?? 0) + 1;
    }
  }
});

test('invariant counts', () => {
  // Every invariant must actually have been exercised, not vacuously true.
  for (const k of ['terminated', 'no-goal detected', 'untested blocked', 'unknown ASIL blocked', 'bad data blocked', 'confluence down blocked', 'replayed identically'])
    expect(counts[k] ?? 0).toBeGreaterThan(0);
});
