import { analyze } from '../src/engine/walk';
import { MemoryGraph } from '../src/engine/memory';
import { SAMPLE_DECISIONS, SAMPLE_ITEMS } from '../src/seed/sample';
import { sampleDecision } from '../src/seed/content';
import { gate, impactTree, openTests, PanelData, signoffRows } from '../src/panel/view';

const graph = () => new MemoryGraph(
  SAMPLE_ITEMS.map((i) => ({ key: i.ref, kind: i.kind, summary: i.summary, asil: i.asil, files: i.files, lastResult: /^Last result: (.*)$/m.exec(i.details ?? '')?.[1] })),
  SAMPLE_ITEMS.flatMap((i) => i.links.map((l) => [i.ref, l] as [string, string])),
  SAMPLE_DECISIONS.map((d) => sampleDecision(d)),
);

async function panel(key: string, extra: Partial<PanelData> = {}): Promise<PanelData> {
  return {
    issueKey: key, me: { accountId: 'u1', name: 'Me' },
    onboarding: { show: false, sampleLoaded: true, reviewSent: false },
    result: await analyze(graph(), { changeKey: key }),
    signatures: [], verdicts: {}, source: 'jira', decisionsReadable: true, ...extra,
  };
}
const sig = (role: any) => ({ role, by: 'Me', at: '2026-12-18T10:00:00Z' });

test('CR-1 gate: blocked until three sign-offs and a verdict on D-1', async () => {
  let d = await panel('CR-1');
  expect(gate(d).missingRoles).toEqual(['owner', 'safety-engineer', 'safety-manager']);
  d = await panel('CR-1', { signatures: [sig('owner'), sig('safety-engineer'), sig('safety-manager')] });
  expect(gate(d)).toMatchObject({ canApprove: false, reasons: ['Mark D-1 as a conflict or not.'] });
  d.verdicts['D-1'] = { verdict: 'conflict', by: 'Me', at: '' };
  expect(gate(d).canApprove).toBe(true);
  d.decisionsReadable = false;
  expect(gate(d).reasons).toEqual(['Past decisions could not be checked.']);
});

test('a test with no result that counts blocks approval until someone accepts that it is re-run; a failed one cannot be accepted', async () => {
  const signed = { signatures: [sig('owner'), sig('safety-engineer'), sig('safety-manager')], verdicts: { 'D-1': { verdict: 'conflict' as const, by: 'Me', at: '' } } };
  const d = await panel('CR-1', signed);
  d.result.reverify = d.result.reverify.map((t) => (t.key === 'T-2' ? { ...t, lastResult: undefined } : t));
  expect(openTests(d).map((t) => t.key)).toEqual(['T-2']);
  expect(gate(d).reasons.join(' ')).toMatch(/T-2 has no passing result that counts/);
  d.accepted = { 'T-2': { by: 'Me', at: '' } };
  expect(gate(d).canApprove).toBe(true);
  d.result.reverify = d.result.reverify.map((t) => (t.key === 'T-2' ? { ...t, lastResult: 'failed' } : t));
  expect(gate(d).reasons.join(' ')).toMatch(/failed for T-2/);
});

test('truncated result requires a safety manager even at ASIL B', async () => {
  const d = await panel('TSR-2');
  d.result.truncated = true;
  expect(signoffRows(d).map((r) => r.role)).toEqual(['owner', 'safety-engineer', 'safety-manager']);
  expect(signoffRows(d)[2].detail).toContain('500-item limit');
});

test('not in safety case can never be approved', async () => {
  const d = await panel('CR-1');
  d.result = await analyze(graph(), { filePath: 'src/ui/theme.c' });
  expect(gate(d).canApprove).toBe(false);
});

test('impact tree runs hazard → code and marks the changed item', async () => {
  const rows = impactTree((await panel('CR-1')).result);
  expect(rows.map((r) => r.node.key)).toEqual(['H-1', 'SG-1', 'FSR-1', 'TSR-1', 'SW-1']);
  expect(rows.filter((r) => r.changed).map((r) => r.node.key)).toEqual(['TSR-1']);
});
