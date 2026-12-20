// The gate meter in the panel draws conditions() segments; the Approve button asks gate(). They must agree:
// every segment met exactly when gate() allows approval (for an unapproved item in the safety case).
import { analyze } from '../src/engine/walk';
import { gate, PanelData, requiredRoles } from '../src/panel/view';
import { mulberry32, randomCase } from '../src/seed/random';
import { conditions } from '../static/panel/src/conditions';

const seen = { open: 0, closed: 0 };
afterAll(() => { expect(seen.open).toBeGreaterThan(0); expect(seen.closed).toBeGreaterThan(0); });

describe.each(Array.from({ length: 30 }, (_, i) => 2000 + i))('seed %i', (seed) => {
  test('meter all-met ⇔ gate allows approval', async () => {
    const { graph, changes } = randomCase(80, seed, { extraEdges: 20 });
    const rnd = mulberry32(seed);
    for (const ck of changes) {
      const r = await analyze(graph, { changeKey: ck });
      if (r.relevance === 'not-in-safety-case') continue;
      if (rnd() < 0.3) for (const t of r.reverify) (r.evidence ??= {})[t.key] = { state: rnd() < 0.2 ? 'FAILED' : 'PASSED', detail: '', source: 's' } as never;
      const base = { issueKey: ck, me: { accountId: 'a', name: 'A' }, onboarding: { show: false, sampleLoaded: true, reviewSent: true }, result: r,
        verdicts: Object.fromEntries(r.decisions.filter(() => rnd() < 0.8).map((x) => [x.id, { verdict: 'no-conflict' as const, by: 'A', at: '' }])),
        source: 'jira' as const, decisionsReadable: rnd() < 0.9, roleMap: rnd() < 0.9 ? { version: 1, by: 'A', at: '' } : null, signatures: [] } as unknown as PanelData;
      const d = { ...base, signatures: requiredRoles(base).filter(() => rnd() < 0.8).map((role) => ({ role, by: 'P', accountId: role, at: '', assessment: 'x' })) } as PanelData;
      const open = gate(d).canApprove; seen[open ? 'open' : 'closed']++;
      expect(conditions(d).every((c) => c.met)).toBe(open);
    }
  });
});
