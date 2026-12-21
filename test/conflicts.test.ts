// Structured decisions and layered conflict detection: HIGH (limit exceeded) > MEDIUM (scope) > LOW (mention).
import { classify, parseLimit, parseProposals, parseRecord, triage } from '../src/engine/conflicts';
import { analyze } from '../src/engine/walk';
import { JiraGraph } from '../src/graph/jira';
import { decisionStorage, sampleDecision } from '../src/seed/content';
import { SAMPLE_DECISIONS } from '../src/seed/sample';
import type { Decision } from '../src/engine/model';
import { fakeSite } from './fixtures';

const table = (rows: Record<string, string>) => `<table><tbody>${Object.entries(rows).map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join('')}</tbody></table>`;
const dec = (record?: Record<string, string>, extra: Partial<Decision> = {}): Decision => {
  const r = record ? parseRecord(table(record)) : undefined;
  return { id: 'p1', title: 'D-9 Test', linkedKeys: ['TSR-1'], ...(r && 'error' in r ? { recordError: r.error } : r ? { record: r } : {}), ...extra };
};
const CUTOFF = { 'Decision id': 'D-9', Scope: 'TSR-1', Parameter: 'charge_cutoff_voltage', Limit: '&le; 4.20 V', Status: 'accepted' };

test('limits: max, min, range, units; nonsense is refused', () => {
  expect(parseLimit('≤ 4.20 V')).toEqual({ max: 4.2, unit: 'V' });
  expect(parseLimit('>= 10', 'mV')).toEqual({ min: 10, unit: 'mV' });
  expect(parseLimit('4.10 – 4.20 V')).toEqual({ min: 4.1, max: 4.2, unit: 'V' });
  expect(parseLimit('about 4 V')).toBeUndefined();
  expect(parseLimit('≤ 4.2 furlongs')).toBeUndefined();
  expect(parseLimit('4.3 – 4.2 V')).toBeUndefined();
});

test('change proposals are read from "Changes:" lines', () => {
  expect(parseProposals('Why\nChanges: charge_cutoff_voltage = 4.25 V; balancing_start_threshold -> 15 mV\nChanges: bad line'))
    .toEqual([{ parameter: 'charge_cutoff_voltage', value: 4.25, unit: 'V' }, { parameter: 'balancing_start_threshold', value: 15, unit: 'mV' }]);
  expect(parseProposals('Raise it. Changes: charge_cutoff_voltage = 4.25 V')).toHaveLength(1);
  expect(parseProposals('No changes: here')).toEqual([]);
});

test('HIGH: the proposed value is outside an accepted limit, with both references in the reason', () => {
  const c = classify(dec(CUTOFF), [{ parameter: 'charge_cutoff_voltage', value: 4.25, unit: 'V' }]);
  expect(c).toEqual({ priority: 'high', reason: 'The change sets charge_cutoff_voltage to 4.25 V, outside the accepted limit ≤ 4.2 V.' });
  expect(classify(dec(CUTOFF), [{ parameter: 'charge_cutoff_voltage', value: 4250, unit: 'mV' }]).priority).toBe('high');   // unit conversion
});

test('within the limit is LOW; no value or no parameter is MEDIUM; unit mismatch is MEDIUM, never silently compared', () => {
  expect(classify(dec(CUTOFF), [{ parameter: 'charge_cutoff_voltage', value: 4180, unit: 'mV' }]).priority).toBe('low');
  expect(classify(dec(CUTOFF), []).priority).toBe('medium');
  expect(classify(dec({ Scope: 'TSR-2', Status: 'accepted' }), []).priority).toBe('medium');
  expect(classify(dec(CUTOFF), [{ parameter: 'charge_cutoff_voltage', value: 4.25, unit: 'A' }]))
    .toMatchObject({ priority: 'medium', reason: expect.stringMatching(/can't be compared/) });
});

test('LOW: plain-text pages and proposed decisions; malformed records are MEDIUM with the reason', () => {
  expect(classify(dec(), []).priority).toBe('low');
  expect(classify(dec({ ...CUTOFF, Status: 'proposed' }), [{ parameter: 'charge_cutoff_voltage', value: 9, unit: 'V' }]).priority).toBe('low');
  const bad = dec({ ...CUTOFF, Status: 'maybe' });
  expect(classify(bad, []).reason).toMatch(/can't be read \(status "maybe"/);
  expect(dec({ ...CUTOFF, Limit: 'roughly 4 V' }).recordError).toMatch(/limit "roughly 4 V"/);
});

test('superseded decisions go to history, explicitly or because another decision supersedes them', () => {
  const old = dec({ 'Decision id': 'D-8', Status: 'accepted', Scope: 'TSR-1' }, { title: 'D-8 Old' });
  const explicit = dec({ 'Decision id': 'D-7', Status: 'superseded', Scope: 'TSR-1' }, { title: 'D-7 Older' });
  const now = dec({ ...CUTOFF, Supersedes: 'D-8' });
  const t = triage([old, explicit, now, dec(undefined, { title: 'A plain page' })], [{ parameter: 'charge_cutoff_voltage', value: 4.25, unit: 'V' }]);
  expect(t.history.map((d) => d.title)).toEqual(['D-7 Older', 'D-8 Old']);
  expect(t.decisions.map((d) => [d.title, d.priority])).toEqual([['D-9 Test', 'high'], ['A plain page', 'low']]);
});

test('sample: CR-1 raises the cutoff to 4.25 V against D-1 (≤ 4.20 V) → HIGH; D-0 is history', () => {
  const s = fakeSite();
  return analyze(new JiraGraph(s.client), { changeKey: s.key('CR-1') }).then((r) => {
    expect(r.decisions.map((d) => [d.title, d.priority])).toEqual([['D-1 Charge cutoff voltage', 'high']]);
    expect(r.decisions[0].reason).toMatch(/4\.25 V, outside the accepted limit ≤ 4\.2 V/);
    expect(r.history?.map((d) => d.title)).toEqual(['D-0 Initial charge cutoff']);
  });
});

test('the sample record tables parse with the production parser', () => {
  for (const d of SAMPLE_DECISIONS.filter((x) => x.record)) {
    const r = parseRecord(decisionStorage(d, (k) => k));
    expect(r && !('error' in r) && r.status).toBe(d.record!.status);
  }
  expect(sampleDecision(SAMPLE_DECISIONS.find((d) => d.ref === 'D-1')!).record?.constraint).toEqual({ parameter: 'charge_cutoff_voltage', max: 4.2, unit: 'V' });
});

test('a draft replaces nothing, and two decisions that claim to replace each other both stay in view', () => {
  const old = dec({ 'Decision id': 'D-8', Status: 'accepted', Scope: 'TSR-1' }, { title: 'D-8 Old' });
  const draft = dec({ ...CUTOFF, Status: 'proposed', Supersedes: 'D-8' });
  expect(triage([old, draft], []).decisions.map((d) => d.title)).toContain('D-8 Old');
  const a = dec({ ...CUTOFF, Supersedes: 'D-8' }), b = dec({ 'Decision id': 'D-8', Status: 'accepted', Scope: 'TSR-1', Supersedes: 'D-9' }, { title: 'D-8 Old' });
  expect(triage([a, b], [])).toMatchObject({ history: [], decisions: [expect.anything(), expect.anything()] });
});
