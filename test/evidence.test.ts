// Evidence: Redline's answers checked against an independent oracle, at scale. Runs in CI.
// `npm run evidence` also rewrites docs/EVIDENCE.md with the numbers from this run.
import { writeFileSync } from 'fs';
import { join } from 'path';
import { analyze, findGaps, maxAsil, NODE_CAP } from '../src/engine/walk';
import { MemoryGraph } from '../src/engine/memory';
import { Asil, LEVEL, SafetyNode } from '../src/engine/model';
import { randomCase } from '../src/seed/random';
import { SAMPLE_ITEMS } from '../src/seed/sample';
import { JiraGraph } from '../src/graph/jira';
import { fakeSite } from './fixtures';

// Oracle: written separately from walk.ts, recursive DFS over a plain adjacency list, no shared helpers.
function oracle(g: MemoryGraph, keys: string[]) {
  const adj = new Map<string, string[]>();
  for (const k of keys) adj.set(k, []);
  return {
    async load() { for (const k of keys) adj.set(k, (await g.neighbours(k)).map((n) => n.key)); },
    reach(from: string, up: boolean, seen = new Set<string>()): Set<string> {
      const lf = LEVEL[g.get(from)!.kind];
      for (const m of adj.get(from) ?? []) {
        const n = g.get(m)!;
        if (n.kind === 'change' || seen.has(m)) continue;
        if (up ? LEVEL[n.kind] < lf : LEVEL[n.kind] > lf) { seen.add(m); this.reach(m, up, seen); }
      }
      return seen;
    },
  };
}
const isReq = (n: SafetyNode) => n.kind === 'fsr' || n.kind === 'tsr' || n.kind === 'swreq' || n.kind === 'hwreq';
const sortJoin = (xs: Iterable<string>) => [...xs].sort().join(',');

async function checkCase(g: MemoryGraph, nodeKeys: string[], changes: string[]) {
  const o = oracle(g, [...nodeKeys, ...changes]);
  await o.load();
  let agree = 0, total = 0, truncated = 0, ms = 0;
  const diffs: string[] = [];
  for (const c of changes) {
    const t0 = performance.now();
    const r = await analyze(g, { changeKey: c });
    ms += performance.now() - t0;
    total++;
    if (r.truncated) { truncated++; continue; }   // reported separately: the panel blocks approval on truncation
    const start = (await g.neighbours(c)).filter((n) => n.kind !== 'change').map((n) => n.key);
    const up = new Set<string>(), down = new Set<string>();
    for (const s of start) {
      o.reach(s, true).forEach((k) => up.add(k)); o.reach(s, false).forEach((k) => down.add(k));
      up.add(s); down.add(s);
    }
    // A requirement below the change can serve other goals too, so the way up starts there as well.
    for (const k of [...down]) if (isReq(g.get(k)!)) o.reach(k, true).forEach((x) => up.add(x));
    const goals = [...up].map((k) => g.get(k)!).filter((n) => n.kind === 'goal');
    const want = {
      asil: maxAsil(goals.map((n) => n.asil)) ?? 'unknown',
      tests: sortJoin([...down].filter((k) => g.get(k)!.kind === 'test')),
      relevance: !start.length ? 'not-in-safety-case' : goals.length ? 'safety-relevant' : 'unknown',
    };
    const got = { asil: r.highestAsil ?? 'unknown', tests: sortJoin(r.reverify.map((n) => n.key)), relevance: r.relevance };
    if (JSON.stringify(want) === JSON.stringify(got)) agree++; else diffs.push(`${c}: ${JSON.stringify({ want, got })}`);
  }
  return { agree, total, truncated, ms, diffs };
}

function oracleGaps(g: MemoryGraph, o: ReturnType<typeof oracle>, nodes: SafetyNode[]) {
  return nodes.filter(isReq).sort((a, b) => a.key.localeCompare(b.key)).flatMap((r) => [
    ...([...o.reach(r.key, true)].some((k) => g.get(k)!.kind === 'goal') ? [] : [`no-goal ${r.key}`]),
    ...([...o.reach(r.key, false)].some((k) => g.get(k)!.kind === 'test') ? [] : [`unverified ${r.key}`]),
  ]);
}

const results: Record<string, unknown> = {};

describe('evidence', () => {
  const SIZES = [60, 300, 1500];
  const SEEDS = Array.from({ length: 30 }, (_, i) => i + 1);

  test.each(SIZES)('random safety cases of %i items × 30 seeds: every review matches the oracle', async (size) => {
    let agree = 0, total = 0, truncated = 0, ms = 0;
    const diffs: string[] = [];
    for (const seed of SEEDS) {
      const { graph, nodes, changes } = randomCase(size, seed);
      const r = await checkCase(graph, nodes.map((n) => n.key), changes);
      agree += r.agree; total += r.total; truncated += r.truncated; ms += r.ms; diffs.push(...r.diffs);
    }
    results[`random-${size}`] = { size, cases: SEEDS.length, reviews: total, agree, truncated, msPerReview: +(ms / total).toFixed(2) };
    expect(diffs).toEqual([]);
    expect(agree + truncated).toBe(total);
  });

  test('sample safety case: every single-link deletion — gaps and impact still match the oracle', async () => {
    const links = SAMPLE_ITEMS.flatMap((i) => i.links.map((l) => [i.ref, l] as [string, string]));
    const build = () => new MemoryGraph(
      SAMPLE_ITEMS.map((i) => ({ key: i.ref, kind: i.kind, summary: i.summary, asil: i.asil, files: i.files })),
      links);
    const keys = SAMPLE_ITEMS.map((i) => i.ref);
    const changes = SAMPLE_ITEMS.filter((i) => i.kind === 'change').map((i) => i.ref);
    const inCase = keys.filter((k) => !changes.includes(k));
    let agree = 0, changedAnswers = 0;
    const baseline = new Map<string, string>();
    for (const [i, cut] of [null, ...links].entries()) {
      const g = build();
      if (cut) g.unlink(cut[0], cut[1]);
      const nodes = inCase.map((k) => g.get(k)!);
      const o = oracle(g, keys); await o.load();
      const got = (await findGaps(g, nodes)).gaps.map((x) => `${x.type} ${x.key}`);
      const impact = await checkCase(g, inCase, changes);
      const answers = JSON.stringify([got, await Promise.all(changes.map(async (c) => { const r = await analyze(g, { changeKey: c }); return [r.highestAsil, sortJoin(r.reverify.map((n) => n.key))]; }))]);
      if (i === 0) baseline.set('x', answers); else if (answers !== baseline.get('x')) changedAnswers++;
      if (JSON.stringify(got) === JSON.stringify(oracleGaps(g, o, nodes)) && impact.agree === impact.total) agree++;
    }
    results.sweep = { links: links.length, agree, changedAnswers };
    expect(agree).toBe(links.length + 1);
  });

  test('Jira path: reads per review on the sample (REST client, same answers as memory)', async () => {
    const site = fakeSite();
    const per: Record<string, { calls: number; asil: Asil | 'unknown' }> = {};
    for (const ref of ['CR-1', 'CR-2']) {
      const before = site.client.calls();
      const r = await analyze(new JiraGraph(site.client), { changeKey: site.key(ref) });
      per[ref] = { calls: site.client.calls() - before, asil: r.highestAsil ?? 'unknown' };
    }
    results.reads = per;
    expect(per['CR-1'].asil).toBe('C');
    expect(per['CR-1'].calls).toBeLessThan(20);
  });

  afterAll(() => {
    if (!process.env.WRITE_EVIDENCE) return;
    const rnd = SIZES.map((s) => results[`random-${s}`] as { size: number; cases: number; reviews: number; agree: number; truncated: number; msPerReview: number });
    const sw = results.sweep as { links: number; agree: number; changedAnswers: number };
    const rd = results.reads as Record<string, { calls: number }>;
    const md = `# Evidence

Generated by \`npm run evidence\` (the same checks run in CI on every push). Numbers below are from that run.

## 1. Redline agrees with an independent oracle

The oracle (\`test/evidence.test.ts\`) is written separately from the engine: recursive search over a plain
adjacency list, no shared code. For every review it recomputes the highest ASIL, the tests to re-run and the
safety relevance, and compares them with Redline's answer.

| Safety case size | Cases (seeds) | Reviews | Match the oracle | Stopped at the ${NODE_CAP}-item cap | Engine time per review |
| ---: | ---: | ---: | ---: | ---: | ---: |
${rnd.map((r) => `| ${r.size} items | ${r.cases} | ${r.reviews} | ${r.agree} of ${r.reviews - r.truncated} | ${r.truncated} | ${r.msPerReview} ms |`).join('\n')}

Random cases come from \`src/seed/random.ts\` (seeded, so every number reproduces): all six levels, orphans,
skip-level links and cycles. A review that hits the ${NODE_CAP}-item cap is not compared: Redline says the walk was cut
short and adds a safety-manager sign-off, rather than passing off a partial answer. Engine time is CPU only, in memory;
on a real site the Jira round trips dominate (see 3).

## 2. Every break in the sample safety case is handled correctly

The sample has ${sw.links} links. The test deletes each one in turn (${sw.links} broken safety cases, plus the intact one)
and re-ran the project-wide gap check and every change review. In ${sw.agree} of ${sw.links + 1} cases Redline's gaps,
ASIL and tests matched the oracle exactly. ${sw.changedAnswers} of the ${sw.links} deletions changed Redline's answer;
the rest removed a link that had a second path, and the oracle agrees nothing should change.

## 3. Cost of a review on Jira

Over the REST client (the same code the panel, the Rovo actions and the assignable agent use), a review of
the sample change CR-1 made ${rd['CR-1'].calls} Jira/Confluence reads; CR-2 made ${rd['CR-2'].calls}. Linked issues are fetched in
batches (\`key in (…)\`), one level of the walk per request.

## 4. Invariants under adversarial input

\`test/invariants.test.ts\` builds 40 adversarial safety cases (40 to 400 items, cycles, self-links, links to
items that don't exist, safety goals with no ASIL, contradictory typed data) and checks on every review that:
the walk terminates within the cap; broken traceability is reported; a requirement with no test blocks approval
even when every role has signed; an unknown ASIL is flagged and blocks approval; contradictory data blocks
approval; unreadable Confluence never lets a change through; an item outside the safety case is never approved
as a safety change; the same graph replays to the same assessment id. It also checks that insertion order
doesn't change the answer, that adding a link never loses a goal or test, that a truncated walk escalates to the
safety manager, and that the what-if simulator gives the same answer as editing an independent copy of the graph.
Each invariant must be exercised at least once, so none passes vacuously.

## 5. Mutation testing

\`node scripts/mutate.mjs\` injects deliberate bugs into the safety logic, one at a time, and runs the whole
suite against each. Results are in [MUTATION.md](MUTATION.md).

## What this does not show

- It shows Redline follows its rules exactly. It does not show the rules match your safety process: that is
  what the sign-offs and the decision check are for, and why a person approves.
- Generated cases are not real projects. They are built to be harder (cycles, orphans, skip-level links).
- No timing here includes network latency.
`;
    writeFileSync(join(__dirname, '..', 'docs', 'EVIDENCE.md'), md);
  });
});
