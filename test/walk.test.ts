import { analyze, findGaps, maxAsil, RedlineError } from '../src/engine/walk';
import { MemoryGraph } from '../src/engine/memory';
import { LEVEL, SafetyNode } from '../src/engine/model';
import { SAMPLE_DECISIONS, SAMPLE_ITEMS } from '../src/seed/sample';
import { sampleDecision } from '../src/seed/content';
import { randomCase } from '../src/seed/random';
import { approvalState, requiredSignoffs } from '../src/engine/signoffs';
import { normalizePath, parseFiles, samePath } from '../src/engine/files';
import { excerptFor, mentionedKeys, storageToText } from '../src/engine/decisions';

function sampleGraph() {
  const nodes: SafetyNode[] = SAMPLE_ITEMS.map((i) => ({
    key: i.ref, kind: i.kind, summary: i.summary, asil: i.asil, files: i.files, owner: 'Priya (sample)',
  }));
  const links = SAMPLE_ITEMS.flatMap((i) => i.links.map((l) => [i.ref, l] as [string, string]));
  const decisions = SAMPLE_DECISIONS.map((d) => sampleDecision(d));
  return new MemoryGraph(nodes, links, decisions);
}
const keys = (ns: { key: string }[]) => ns.map((n) => n.key);

describe('acceptance (brief)', () => {
  test('CR-1 → ASIL C, SG-1, H-1, reverify T-1/T-2, D-1, three sign-offs', async () => {
    const r = await analyze(sampleGraph(), { changeKey: 'CR-1' });
    expect(r.relevance).toBe('safety-relevant');
    expect(r.highestAsil).toBe('C');
    expect(keys(r.goals)).toEqual(['SG-1']);
    expect(keys(r.hazards)).toEqual(['H-1']);
    expect(keys(r.reverify)).toEqual(['T-1', 'T-2']);
    expect(r.decisions.map((d) => d.id)).toEqual(['D-1']);
    expect(r.signoffs).toEqual(['owner', 'safety-engineer', 'safety-manager']);
    expect(r.gaps).toEqual([]);
  });

  test('CR-2 → relevance unknown, SW-3 gap', async () => {
    const r = await analyze(sampleGraph(), { changeKey: 'CR-2' });
    expect(r.relevance).toBe('unknown');
    expect(r.highestAsil).toBeUndefined();
    expect(r.gaps.find((g) => g.type === 'no-goal')?.message)
      .toBe('SW-3 has no path to any safety goal — manual review required.');
    expect(r.gaps.some((g) => g.type === 'unverified' && g.key === 'SW-3')).toBe(true);
    expect(r.signoffs).toEqual(['owner', 'safety-engineer', 'safety-manager']);   // unknown level: everyone
  });

  test('src/ui/theme.c → not in the safety case (never "safe")', async () => {
    const r = await analyze(sampleGraph(), { filePath: 'src/ui/theme.c' });
    expect(r.relevance).toBe('not-in-safety-case');
    expect(r.signoffs).toEqual([]);
    expect(r.gaps[0].message).toContain('not in the safety case');
    expect(JSON.stringify(r).toLowerCase()).not.toMatch(/\bsafe\b/);
  });

  test('file path cutoff.c (any prefix) → SW-1, ASIL C, T-1/T-2', async () => {
    const r = await analyze(sampleGraph(), { filePath: 'sample-repo\\src\\charge\\cutoff.c' });
    expect(keys(r.start)).toEqual(['SW-1']);
    expect(r.highestAsil).toBe('C');
    expect(keys(r.reverify)).toEqual(['T-1', 'T-2']);
    expect(r.owners).toEqual(['Priya (sample)']);
  });
});

describe('judge edits change the result', () => {
  test('relabel SG-1 to ASIL D', async () => {
    const g = sampleGraph(); g.get('SG-1')!.asil = 'D';
    expect((await analyze(g, { changeKey: 'CR-1' })).highestAsil).toBe('D');
  });
  test('remove a test → it leaves reverify; remove both → unverified gap', async () => {
    const g = sampleGraph(); g.remove('T-2');
    expect(keys((await analyze(g, { changeKey: 'CR-1' })).reverify)).toEqual(['T-1']);
    g.remove('T-1');
    const r = await analyze(g, { changeKey: 'CR-1' });
    expect(r.gaps.map((x) => x.key)).toEqual(['TSR-1', 'SW-1']);
  });
  test('link SW-3 to TSR-2 → CR-2 becomes ASIL B', async () => {
    const g = sampleGraph(); g.link('SW-3', 'TSR-2');
    const r = await analyze(g, { changeKey: 'CR-2' });
    expect(r.relevance).toBe('safety-relevant');
    expect(r.highestAsil).toBe('B');
    expect(r.decisions.map((d) => d.id)).toEqual(['D-2']);
  });
  test('non-change issue analysed as its own start item', async () => {
    const r = await analyze(sampleGraph(), { changeKey: 'TSR-2' });
    expect(r.highestAsil).toBe('B');
    expect(keys(r.reverify)).toEqual(['T-3']);
  });
});

describe('errors and limits', () => {
  test('unknown key → not-found', async () => {
    await expect(analyze(sampleGraph(), { changeKey: 'NOPE-1' })).rejects.toBeInstanceOf(RedlineError);
  });
  test('no input → bad-input', async () => {
    await expect(analyze(sampleGraph(), {})).rejects.toThrow('Give a change issue key');
  });
  test('cap hit → truncated, no crash', async () => {
    const g = new MemoryGraph([{ key: 'C', kind: 'change', summary: '' }, { key: 'TSR', kind: 'tsr', summary: '' }], [['C', 'TSR']]);
    for (let i = 0; i < 700; i++) { g.add({ key: `S${i}`, kind: 'swreq', summary: '' }); g.link('TSR', `S${i}`); }
    const r = await analyze(g, { changeKey: 'C' });
    expect(r.truncated).toBe(true);
    expect(r.visitedCount).toBeLessThanOrEqual(703);
  });
  test('cycle between same-level items terminates', async () => {
    const g = sampleGraph(); g.link('SW-1', 'SW-2'); g.link('T-1', 'T-3'); g.link('SG-1', 'SG-2');
    const r = await analyze(g, { changeKey: 'CR-1' });
    expect(r.highestAsil).toBe('C');
  });
  test('custom matrix', async () => {
    const r = await analyze(sampleGraph(), { changeKey: 'CR-1' }, {
      matrix: { QM: [], A: [], B: [], C: ['safety-manager'], D: [], unknown: [] }, now: () => new Date(0),
    });
    expect(r.signoffs).toEqual(['safety-manager']);
    expect(r.computedAt).toBe('1970-01-01T00:00:00.000Z');
  });
});

describe('invariants on random safety cases', () => {
  // Independent oracle: strict-level reachability.
  async function reach(g: MemoryGraph, from: SafetyNode, dir: 'up' | 'down') {
    const seen = new Set<string>(); const q = [from];
    while (q.length) {
      const n = q.pop()!;
      for (const m of await g.neighbours(n.key)) {
        if (m.kind === 'change') continue;
        const ok = dir === 'up' ? LEVEL[m.kind] < LEVEL[n.kind] : LEVEL[m.kind] > LEVEL[n.kind];
        if (ok && !seen.has(m.key)) { seen.add(m.key); q.push(m); }
      }
    }
    return seen;
  }

  for (const seed of [1, 2, 3, 42, 2026]) {
    test(`seed ${seed}: 60-item case`, async () => {
      const { graph, changes } = randomCase(60, seed);
      for (const c of changes) {
        const r = await analyze(graph, { changeKey: c });
        const below = new Set<string>();
        const above = new Set<string>();
        for (const s of r.start) {
          (await reach(graph, s, 'down')).forEach((k) => below.add(k));
          (await reach(graph, s, 'up')).forEach((k) => above.add(k));
          if (s.kind === 'test') below.add(s.key);
          if (s.kind === 'goal') above.add(s.key);
        }
        // A requirement below the change can serve other goals too.
        for (const k of [...below]) if (['fsr', 'tsr', 'swreq', 'hwreq'].includes(graph.get(k)!.kind)) (await reach(graph, graph.get(k)!, 'up')).forEach((x) => above.add(x));
        for (const t of r.reverify) expect(below.has(t.key)).toBe(true);
        const expectedTests = [...below].filter((k) => graph.get(k)!.kind === 'test').sort();
        expect(keys(r.reverify).sort()).toEqual(expectedTests);
        const reachedGoals = [...above].map((k) => graph.get(k)!).filter((n) => n.kind === 'goal');
        expect(r.highestAsil).toBe(maxAsil(reachedGoals.map((g) => g.asil)));
        expect(r.relevance).toBe(r.start.length === 0 ? 'not-in-safety-case' : reachedGoals.length ? 'safety-relevant' : 'unknown');
        expect(r.truncated).toBe(false);
      }
    });
  }
});

test('a requirement below the change that also serves a higher goal raises the ASIL', async () => {
  const g = sampleGraph();
  g.add({ key: 'SG-9', kind: 'goal', summary: 'other goal', asil: 'D' }); g.add({ key: 'TSR-9', kind: 'tsr', summary: 'other' });
  g.link('TSR-9', 'SG-9'); g.link('SW-1', 'TSR-9');
  const r = await analyze(g, { changeKey: 'CR-1' });
  expect(r.highestAsil).toBe('D');
  expect(keys(r.goals)).toContain('SG-9');
});

test('an item the person cannot read is a gap, and one unlinked start item keeps the sign-offs of an unknown level', async () => {
  const g = Object.assign(sampleGraph(), { unreadable: new Set(['SG-X']) });
  const r = await analyze(g, { changeKey: 'CR-1' });
  expect(r.gaps).toEqual([expect.objectContaining({ type: 'unresolved', key: 'SG-X' })]);
  const mixed = sampleGraph(); mixed.unlink('CR-1', 'TSR-1'); mixed.link('CR-1', 'TSR-2'); mixed.link('CR-1', 'SW-3');
  expect((await analyze(mixed, { changeKey: 'CR-1' })).signoffs).toContain('safety-manager');   // B alone would need two
});

describe('project-wide gaps', () => {
  test('sample: only SW-3, both ways; linking it up and adding a test clears it', async () => {
    const g = sampleGraph();
    const nodes = SAMPLE_ITEMS.map((i) => g.get(i.ref)!);
    const r = await findGaps(g, nodes);
    expect(r.checked).toBe(7);
    expect(r.gaps.map((x) => `${x.type} ${x.key}`)).toEqual(['no-goal SW-3', 'unverified SW-3']);
    g.link('SW-3', 'TSR-2');
    g.add({ key: 'T-9', kind: 'test', summary: 'balancing test' });
    g.link('T-9', 'SW-3');
    expect((await findGaps(g, nodes)).gaps).toEqual([]);
  });
});

describe('helpers', () => {
  test('parseFiles: inline and bullets', () => {
    expect(parseFiles('Cutoff logic.\nFiles: src/a.c, ./src/b.c\n')).toEqual(['src/a.c', 'src/b.c']);
    expect(parseFiles('Files:\n- `src\\c.c`\n* src/d.c\nOther text')).toEqual(['src/c.c', 'src/d.c']);
    expect(parseFiles(undefined)).toEqual([]);
  });
  test('samePath', () => {
    expect(samePath('/repo/src/a.c', 'src/a.c')).toBe(true);
    expect(samePath('src/ab.c', 'b.c')).toBe(false);
    expect(samePath('', 'a')).toBe(false);
    expect(normalizePath('.//x//y')).toBe('x/y');
  });
  test('signoffs and approval gate', () => {
    expect(requiredSignoffs('QM')).toEqual(['owner']);
    expect(requiredSignoffs(undefined)).toEqual(['owner', 'safety-engineer', 'safety-manager']);
    const req = requiredSignoffs('D');
    expect(approvalState(req, [{ role: 'owner', by: 'a', at: '' }])).toEqual({ canApprove: false, missing: ['safety-engineer', 'safety-manager'] });
    expect(approvalState(req, req.map((role) => ({ role, by: 'x', at: '' }))).canApprove).toBe(true);
  });
  test('decision text helpers', () => {
    const text = storageToText('<h1>D-1</h1><p>Decision: Cutoff stays at 4.20 V &amp; margin.</p><p>See BMS-12 and BMS-12.</p>');
    expect(excerptFor(text)).toBe('Cutoff stays at 4.20 V & margin.');
    expect(mentionedKeys(text)).toEqual(['BMS-12']);
    expect(excerptFor('x'.repeat(300)).length).toBe(200);
    expect(excerptFor('')).toBe('');
  });
});

test('links: the result carries every retrieved link between its items, upper first, and nothing invented', async () => {
  const r = await analyze(sampleGraph(), { changeKey: 'CR-1' });
  expect(r.links).toEqual([['FSR-1', 'TSR-1'], ['H-1', 'SG-1'], ['SG-1', 'FSR-1'], ['SW-1', 'T-1'], ['SW-1', 'T-2'], ['TSR-1', 'SW-1']]);
});
