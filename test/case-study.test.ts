// docs/CASE_STUDY_23V040.md: an ILLUSTRATIVE safety graph built around a real NHTSA recall (23V040, BMS software).
// The graph, requirements, ASILs and file are invented for illustration; only the recall facts in the doc are real.
import { analyze } from '../src/engine/walk';
import { MemoryGraph } from '../src/engine/memory';
import { simulate } from '../src/engine/simulate';
import { gate, PanelData, requiredRoles } from '../src/panel/view';
import { Asil, ImpactResult, SafetyNode } from '../src/engine/model';
import { DEFAULT_MATRIX } from '../src/engine/signoffs';

function caseGraph(asil: Asil | undefined) {
  const n = (key: string, kind: SafetyNode['kind'], summary: string, extra: Partial<SafetyNode> = {}): SafetyNode => ({ key, kind, summary, ...extra });
  return new MemoryGraph([
    n('H-A', 'hazard', 'Unintended loss of drive power while driving'),
    n('SG-A', 'goal', 'Avoid unintended loss of propulsion', { asil }),
    n('FSR-A', 'fsr', 'BMS shall not open the HV contactors without a confirmed fault'),
    n('TSR-A', 'tsr', 'A BMS controller restart shall restore the HV path within N ms'),
    n('SW-A', 'swreq', 'BMS restart handling', { files: ['src/bms/restart.c'] }),
    n('T-A1', 'test', 'HIL: forced BMS reset while driving keeps propulsion', { lastResult: 'passed' }),
    n('T-A2', 'test', 'SIL: restart under diagnostic-request load', { lastResult: 'passed' }),
    n('CR-R', 'change', 'Remedy: update BMS restart handling'),
  ], [['SG-A', 'H-A'], ['FSR-A', 'SG-A'], ['TSR-A', 'FSR-A'], ['SW-A', 'TSR-A'], ['T-A1', 'SW-A'], ['T-A2', 'SW-A'], ['CR-R', 'SW-A']]);
}
const keys = (xs: { key: string }[]) => xs.map((x) => x.key).sort();
const signedPanel = (r: ImpactResult): PanelData => {
  const base = { issueKey: 'CR-R', me: { accountId: 'a', name: 'A' }, onboarding: { show: false, sampleLoaded: false, reviewSent: true }, result: r, signatures: [], verdicts: {},
    source: 'jira', decisionsReadable: true, roleMap: { version: 1, by: 'A', at: '' } } as unknown as PanelData;
  return { ...base, signatures: requiredRoles(base).map((role) => ({ role, by: 'P', accountId: `p-${role}`, at: '', assessment: 'x' })) };
};

describe('case study 23V040 (illustrative graph)', () => {
  test.each(['B', 'C'] as Asil[])('the remedy walks to the hazard, lists both tests, and needs the sign-offs for assumed ASIL %s', async (asil) => {
    const r = await analyze(caseGraph(asil), { changeKey: 'CR-R' });
    expect(r.relevance).toBe('safety-relevant');
    expect(keys(r.hazards)).toEqual(['H-A']);
    expect(keys(r.goals)).toEqual(['SG-A']);
    expect(keys(r.reverify)).toEqual(['T-A1', 'T-A2']);
    expect(r.signoffs).toEqual(DEFAULT_MATRIX[asil]);
    expect(gate(signedPanel(r)).canApprove).toBe(true);
  });

  test('an unrated safety goal is not guessed: unresolved gap, approval blocked', async () => {
    const r = await analyze(caseGraph(undefined), { changeKey: 'CR-R' });
    expect(r.gaps.some((g) => g.type === 'unresolved' && g.key === 'SG-A')).toBe(true);
    expect(gate(signedPanel(r)).canApprove).toBe(false);
  });

  test('what-if: cutting the remedy from its requirement is reported as lost traceability, not lower risk', async () => {
    const s = await simulate(caseGraph('C'), 'CR-R', [{ op: 'unlink', a: 'SW-A', b: 'TSR-A' }]);
    expect(s.goals.removed).toEqual(['SG-A']);
    expect(s.lostTraceability.join(' ')).toContain('SW-A');
    expect(s.risk.join(' ')).toMatch(/traceability loss, not a reduction in risk/);
  });

  test('what-if: removing the restart-under-load test drops it from re-verification; no test at all blocks approval', async () => {
    const s = await simulate(caseGraph('C'), 'CR-R', [{ op: 'remove', key: 'T-A2' }]);
    expect(s.tests.removed).toEqual(['T-A2']);
    expect(s.invalidTests).toContain('T-A2 is removed.');
    const g = caseGraph('C'); g.remove('T-A1'); g.remove('T-A2');
    const r = await analyze(g, { changeKey: 'CR-R' });
    expect(gate(signedPanel(r)).canApprove).toBe(false);
  });
});
