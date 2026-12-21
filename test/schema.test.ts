// Typed safety-case schema: properties first, label adapter, UNRESOLVED findings, ASIL decomposition, migration,
// and an oracle extension: properties-only and labels-only copies of random safety cases give identical results.
import { readTyped, validPair, propertyFromLabels, SAFETY_PROPERTY } from '../src/engine/schema';
import { toNode, JiraGraph } from '../src/graph/jira';
import { analyze } from '../src/engine/walk';
import { MemoryGraph } from '../src/engine/memory';
import { planMigration } from '../src/admin';
import { gate, PanelData } from '../src/panel/view';
import { randomCase } from '../src/seed/random';
import type { AtlassianClient, RawIssue } from '../src/graph/http';
import type { SafetyNode } from '../src/engine/model';

const P = (x: object) => ({ schema: 'redline-safety/1', ...x });

test('readTyped: labels when no property; property wins; malformed falls back with a finding; disagreements flagged', () => {
  expect(readTyped(undefined, ['safety-goal', 'asil-c'], 'G')).toEqual({ kind: 'goal', asil: 'C', source: 'labels', findings: [] });
  expect(readTyped(P({ kind: 'goal', asil: 'D' }), [], 'G')).toEqual({ kind: 'goal', asil: 'D', source: 'property', findings: [] });
  const bad = readTyped({ kind: 'goal' }, ['safety-goal'], 'G');
  expect(bad).toMatchObject({ kind: 'goal', source: 'labels', findings: [expect.stringContaining("can't read")] });
  const clash = readTyped(P({ kind: 'fsr', asil: 'B' }), ['safety-tsr', 'asil-c'], 'X-1');
  expect(clash.kind).toBe('fsr');
  expect(clash.findings).toEqual([expect.stringContaining('property says fsr, labels say tsr'), expect.stringContaining('ASIL B, label says C')]);
  expect(readTyped(P({ kind: 'goal', asil: 'E' }), [], 'G').findings[0]).toContain('"E" is not');
  expect(readTyped(P({ kind: 'tsr', decomposedFrom: 'C' }), [], 'T').findings[0]).toContain('both decomposedFrom and partner');
});

test('validPair: the decomposition schemes, either order', () => {
  expect(validPair('D', 'A', 'C')).toBe(true);
  expect(validPair('D', 'B', 'B')).toBe(true);
  expect(validPair('C', 'B', 'A')).toBe(true);
  expect(validPair('C', 'A', 'A')).toBe(false);
  expect(validPair('B', 'A', 'QM')).toBe(false);
  expect(validPair('QM', 'QM', 'QM')).toBe(false);
  expect(validPair('D', 'B', 'A')).toBe(false);   // B+A sums below D: not a valid scheme
  expect(validPair('D', 'C', 'QM')).toBe(false);
});

test('toNode: reads the property first, carries findings and decomposition', () => {
  const raw: RawIssue = { key: 'BS-9', fields: { summary: 'x', labels: ['safety-fsr'] }, properties: { [SAFETY_PROPERTY]: P({ kind: 'tsr', asil: 'B', decomposedFrom: 'C', partner: 'BS-30' }) } };
  expect(toNode(raw)).toMatchObject({ kind: 'tsr', asil: 'B', schema: 'property', decomposedFrom: 'C', partner: 'BS-30', findings: [expect.stringContaining('labels say fsr')] });
});

function caseWith(extra: SafetyNode[], links: [string, string][]) {
  return new MemoryGraph([
    { key: 'H-1', kind: 'hazard', summary: 'h' }, { key: 'SG-1', kind: 'goal', summary: 'g', asil: 'C' },
    { key: 'FSR-1', kind: 'fsr', summary: 'f' }, { key: 'T-1', kind: 'test', summary: 't' }, { key: 'CR-1', kind: 'change', summary: 'c' }, ...extra,
  ], [['SG-1', 'H-1'], ['FSR-1', 'SG-1'], ['CR-1', 'FSR-1'], ...links], []);
}
const kinds = (r: Awaited<ReturnType<typeof analyze>>) => r.gaps.filter((g) => g.type === 'unresolved' || g.type === 'structure').map((g) => `${g.type} ${g.key}`);

test('walk: valid decomposition passes; bad pair, one-sided or missing partner are structure gaps', async () => {
  const tsr = (k: string, asil: string, partner: string) => ({ key: k, kind: 'tsr' as const, summary: k, asil: asil as never, decomposedFrom: 'C' as const, partner });
  const ok = await analyze(caseWith([tsr('TSR-1', 'B', 'TSR-2'), tsr('TSR-2', 'A', 'TSR-1')], [['TSR-1', 'FSR-1'], ['TSR-2', 'FSR-1'], ['T-1', 'TSR-1'], ['T-1', 'TSR-2']]), { changeKey: 'CR-1' });
  expect(kinds(ok)).toEqual([]);
  const badPair = await analyze(caseWith([tsr('TSR-1', 'A', 'TSR-2'), tsr('TSR-2', 'A', 'TSR-1')], [['TSR-1', 'FSR-1'], ['TSR-2', 'FSR-1']]), { changeKey: 'CR-1' });
  expect(kinds(badPair)).toEqual(['structure TSR-1', 'structure TSR-2']);
  expect(badPair.gaps.find((g) => g.type === 'structure')!.message).toContain('not a valid decomposition of ASIL C');
  const missing = await analyze(caseWith([tsr('TSR-1', 'B', 'TSR-9')], [['TSR-1', 'FSR-1']]), { changeKey: 'CR-1' });
  expect(missing.gaps.find((g) => g.type === 'structure')!.message).toContain('TSR-9 was not found');
  const oneSided = await analyze(caseWith([tsr('TSR-1', 'B', 'TSR-2'), { key: 'TSR-2', kind: 'tsr', summary: 'p', asil: 'A' }], [['TSR-1', 'FSR-1'], ['TSR-2', 'FSR-1']]), { changeKey: 'CR-1' });
  expect(oneSided.gaps.find((g) => g.type === 'structure')!.message).toContain('is not marked as decomposed');
});

test('walk + gate: a goal without ASIL and a schema finding are UNRESOLVED and block approval', async () => {
  const g = new MemoryGraph([
    { key: 'SG-1', kind: 'goal', summary: 'g' }, { key: 'FSR-1', kind: 'fsr', summary: 'f', findings: ['FSR-1: property says fsr, labels say tsr.'] },
    { key: 'CR-1', kind: 'change', summary: 'c' },
  ], [['FSR-1', 'SG-1'], ['CR-1', 'FSR-1']], []);
  const r = await analyze(g, { changeKey: 'CR-1' });
  expect(kinds(r)).toEqual(['unresolved FSR-1', 'unresolved SG-1']);
  const d = { result: r, signatures: [], verdicts: {}, decisionsReadable: true, roleMap: { version: 1 } } as unknown as PanelData;
  expect(gate(d).reasons.join(' ')).toContain("Fix the safety-case data first: FSR-1, SG-1");
});

test('planMigration: writes only missing properties, never overwrites, reports disagreements', () => {
  const plan = planMigration([
    { key: 'A-1', labels: ['safety-goal', 'asil-d'] },
    { key: 'A-2', labels: ['safety-tsr'], property: P({ kind: 'tsr' }) },
    { key: 'A-3', labels: ['safety-tsr'], property: P({ kind: 'fsr' }) },
    { key: 'A-4', labels: ['unrelated'] },
  ]);
  expect(plan.write).toEqual([{ key: 'A-1', property: { schema: 'redline-safety/1', kind: 'goal', asil: 'D' } }]);
  expect(plan.already).toEqual(['A-2']);
  expect(plan.conflicts).toEqual([expect.stringContaining('A-3: property says fsr')]);
  expect(propertyFromLabels(['x'])).toBeUndefined();
});

/** Two copies of a random case as Jira data: one with labels only, one with typed properties only. */
function site(nodes: SafetyNode[], changes: string[], g: MemoryGraph, mode: 'labels' | 'properties'): AtlassianClient {
  const issues = new Map<string, RawIssue>();
  const all: SafetyNode[] = [...nodes, ...changes.map((k): SafetyNode => ({ key: k, kind: 'change', summary: k }))];
  for (const n of all) {
    const labels = [`safety-${n.kind}`, ...(n.asil ? [`asil-${n.asil.toLowerCase()}`] : [])];
    issues.set(n.key, { key: n.key, fields: { summary: n.summary, labels: mode === 'labels' || n.kind === 'change' ? labels : [], issuelinks: [] },
      ...(mode === 'properties' && n.kind !== 'change' ? { properties: { [SAFETY_PROPERTY]: P({ kind: n.kind, ...(n.asil ? { asil: n.asil } : {}) }) } } : {}) });
  }
  return {
    async getIssue(key) {
      const r = issues.get(key);
      if (!r) return null;
      const ns = await g.neighbours(key);
      return { ...r, fields: { ...r.fields, issuelinks: ns.map((m) => ({ outwardIssue: { key: m.key } })) } };
    },
    async searchIssues(jql) {
      const keys = /key in \((.*)\)/.exec(jql)?.[1].split(',').map((k) => k.replace(/"/g, '')) ?? [];
      return Promise.all(keys.map((k) => this.getIssue(k, []))).then((x) => x.filter((r): r is RawIssue => !!r));
    },
    async decisionPages() { return []; },
  };
}

test('oracle extension: properties-only and labels-only Jira data give identical results on 30 random cases', async () => {
  const pick = (r: Awaited<ReturnType<typeof analyze>>) => JSON.stringify([r.relevance, r.highestAsil, r.goals.map((n) => n.key), r.hazards.map((n) => n.key),
    r.affected.map((n) => n.key), r.reverify.map((n) => n.key), r.signoffs, r.gaps.map((x) => `${x.type} ${x.key}`), r.links]);
  let compared = 0, withGoals = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const c = randomCase(60, seed);
    for (const change of c.changes) {
      const [a, b] = await Promise.all((['labels', 'properties'] as const).map((m) => analyze(new JiraGraph(site(c.nodes, c.changes, c.graph, m)), { changeKey: change }, { now: () => new Date(0) })));
      expect(pick(b)).toBe(pick(a));
      compared++;
      if (a.goals.length) withGoals++;
    }
  }
  expect(compared).toBe(150);
  expect(withGoals).toBeGreaterThan(75);   // not vacuous: most cases reach a goal
});

test('two ASIL or kind labels: the highest is used, approval is blocked, and migration copies neither', () => {
  const r = readTyped(undefined, ['safety-goal', 'asil-a', 'asil-d'], 'G-1');
  expect(r).toMatchObject({ asil: 'D', findings: [expect.stringContaining('more than one ASIL label')] });
  expect(readTyped(undefined, ['safety-goal', 'safety-tsr'], 'G-1').findings[0]).toContain('more than one kind');
  const plan = planMigration([{ key: 'G-1', labels: ['safety-goal', 'asil-a', 'asil-d'] }]);
  expect(plan.write).toEqual([]);
  expect(plan.conflicts.join(' ')).toContain('G-1');
});
