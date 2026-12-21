// What-if simulation: edits on an in-memory overlay of the real graph, compared with the same deterministic walk.
jest.mock('@forge/kvs', () => ({ kvs: {} }));
import { parseEdits, simulate, OverlayGraph } from '../src/engine/simulate';
import { setup } from './fixtures';

test('parseEdits reads the five edit kinds and rejects anything else', () => {
  expect(parseEdits('set charge_cutoff_voltage = 4.25 V\nremove t-2; asil SG-1 D\nunlink FSR-1 TSR-1\nlink SW-3 TSR-1')).toEqual([
    { op: 'set', parameter: 'charge_cutoff_voltage', value: 4.25, unit: 'V' }, { op: 'remove', key: 'T-2' },
    { op: 'asil', key: 'SG-1', asil: 'D' }, { op: 'unlink', a: 'FSR-1', b: 'TSR-1' }, { op: 'link', a: 'SW-3', b: 'TSR-1' }]);
  expect(() => parseEdits('delete everything')).toThrow("Can't read");
  expect(() => parseEdits('asil SG-1 E')).toThrow('ASIL must be');
  expect(() => parseEdits('')).toThrow('at least one edit');
});

test('the overlay never writes to the real graph', async () => {
  const { d } = setup();
  const before = JSON.stringify(await d.graph.neighbours('TSR-1'));
  const o = new OverlayGraph(d.graph, 'CR-1', parseEdits('remove SW-1\nunlink TSR-1 FSR-1\nasil SG-1 D'));
  expect((await o.neighbours('TSR-1')).map((n) => n.key)).not.toContain('SW-1');
  expect((await o.node('SG-1'))?.asil).toBe('D');
  expect(JSON.stringify(await d.graph.neighbours('TSR-1'))).toBe(before);
  expect((await d.graph.node('SG-1'))?.asil).toBe('C');
});

test('raising the ASIL adds sign-offs; a value inside the limit drops the D-1 conflict', async () => {
  const { d } = setup();
  const up = await simulate(d.graph, 'CR-1', parseEdits('asil SG-1 D'));
  expect(up.asil).toEqual({ before: 'C', after: 'D', direction: 'up' });
  expect(up.risk[0]).toBe('Integrity level rises from ASIL C to ASIL D.');
  const ok = await simulate(d.graph, 'CR-1', parseEdits('set charge_cutoff_voltage = 4.20 V'));
  expect(ok.conflicts).toEqual([{ ref: 'D-1', before: 'high', after: expect.not.stringMatching('high') }]);
});

test('removing a test or cutting a trace link shows lost traceability and invalid tests, never "less risk"', async () => {
  const { d } = setup();
  const noTest = await simulate(d.graph, 'CR-1', parseEdits('remove T-2'));
  expect(noTest.tests.removed).toEqual(['T-2']);
  expect(noTest.invalidTests).toEqual(['T-2 is removed.']);
  const cut = await simulate(d.graph, 'CR-1', parseEdits('unlink TSR-1 FSR-1'));
  expect(cut.goals.removed).toEqual(['SG-1']);
  expect(cut.asil.after).toBe('unknown');
  expect(cut.invalidTests).toEqual(expect.arrayContaining([expect.stringContaining('T-1 no longer traces to a safety goal')]));
  expect(cut.lostTraceability.join(' ')).toMatch(/TSR-1|SW-1/);
  expect(cut.risk.join(' ')).toContain('a traceability loss, not a reduction in risk');
  await expect(simulate(d.graph, 'CR-1', parseEdits('remove CR-1'))).rejects.toThrow("can't remove CR-1 itself");
});

test('no-op edits report no difference; unknown keys are named', async () => {
  const { d } = setup();
  const same = await simulate(d.graph, 'CR-1', parseEdits('link TSR-1 FSR-1'));
  expect(same.risk).toEqual(['No difference in goals, hazards, requirements, tests, sign-offs, gaps or decisions.']);
  const ghost = await simulate(d.graph, 'CR-1', parseEdits('remove ZZ-9'));
  expect(ghost.missing).toEqual(['ZZ-9']);
});

test('cutting the change off from the case is a traceability loss, not a lower level', async () => {
  const { d } = setup();
  const s = await simulate(d.graph, 'CR-1', parseEdits('unlink CR-1 TSR-1'));
  expect(s.asil).toMatchObject({ before: 'C', after: 'none', direction: 'up' });
  expect(s.risk.join(' ')).toContain('no longer linked to anything in the safety case');
});
