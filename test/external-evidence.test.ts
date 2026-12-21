// External test evidence: JUnit + ALM parsing, state resolution, and the gate failing closed.
import { readFileSync } from 'fs';
import { parseAlm, parseJUnit, resolveEvidence, checkEvidenceUrl, LoadedSource, testState } from '../src/engine/evidence';
import { DEFAULT_POLICY, SAMPLE_POLICY } from '../src/engine/policy';
import type { SafetyNode } from '../src/engine/model';
import { gate } from '../src/panel/view';
import * as svc from '../src/service';
import { setup } from './fixtures';

const junit = readFileSync('sample-repo/evidence/ci/junit.xml', 'utf8');
const alm = readFileSync('sample-repo/evidence/alm/export.json', 'utf8');
const t = (key: string, summary: string): SafetyNode => ({ key, kind: 'test', summary });
const NOW = new Date('2026-12-19T00:00:00Z');

test('parseJUnit: one record per testcase, suite timestamp, failure/error/skipped, and rejects non-JUnit', () => {
  expect(parseJUnit(junit, 'CI')).toEqual([
    { test: 'HIL: cutoff triggers at 4.20 V ±10 mV', result: 'passed', at: '2026-12-17T09:12:00.000Z', source: 'CI' },
    { test: 'SIL: SOC falls back to Kalman on NN fault', result: 'passed', at: '2026-06-02T14:30:00.000Z', source: 'CI' },
  ]);
  const xml = '<testsuite timestamp="2026-12-01T00:00:00Z"><testcase name="a"><failure/></testcase><testcase name="b"><error/></testcase><testcase name="c"><skipped/></testcase><testcase name="d &amp; e"/></testsuite>';
  expect(parseJUnit(xml, 'X').map((r) => [r.test, r.result])).toEqual([['a', 'failed'], ['b', 'failed'], ['c', 'skipped'], ['d & e', 'passed']]);
  expect(() => parseJUnit('<html></html>', 'X')).toThrow('not a JUnit');
});

test('parseAlm: strict schema and records', () => {
  expect(parseAlm(JSON.parse(alm), 'ALM')).toHaveLength(2);
  expect(() => parseAlm({ schema: 'other', records: [] }, 'ALM')).toThrow('redline-alm/1');
  expect(() => parseAlm({ schema: 'redline-alm/1', records: [{ test: 'x', result: 'green' }] }, 'ALM')).toThrow('record 1');
});

test('checkEvidenceUrl: public raw GitHub xml/json only', () => {
  expect(checkEvidenceUrl('https://raw.githubusercontent.com/o/r/main/ci/junit.xml')).toBe(true);
  expect(checkEvidenceUrl('https://example.com/junit.xml')).toBe(false);
  expect(checkEvidenceUrl('http://raw.githubusercontent.com/o/r/main/a.json')).toBe(false);
});

test('resolveEvidence: PASSED, STALE, FAILED (latest wins), MISSING, skipped, undated, UNAVAILABLE, none configured', () => {
  const src: LoadedSource[] = [{ name: 'CI', kind: 'junit', records: [
    { test: 'Fresh pass', result: 'passed', at: '2026-12-10T00:00:00Z', source: 'CI' },
    { test: 'Old pass', result: 'passed', at: '2025-01-01T00:00:00Z', source: 'CI' },
    { test: 'T-9 flaky', result: 'passed', at: '2026-12-01T00:00:00Z', source: 'CI' },
    { test: 'T-9', result: 'failed', at: '2026-12-15T00:00:00Z', source: 'CI' },
    { test: 'Skipped one', result: 'skipped', at: '2026-12-15T00:00:00Z', source: 'CI' },
    { test: 'Undated', result: 'passed', source: 'CI' },
  ] }];
  const tests = [t('T-1', 'Fresh pass'), t('T-2', 'old  PASS'), t('T-9', 'Flaky'), t('T-4', 'Nowhere'), t('T-5', 'Skipped one'), t('T-6', 'Undated')];
  const e = resolveEvidence(tests, src, NOW, 90)!;
  expect(Object.fromEntries(Object.entries(e).map(([k, v]) => [k, v.state]))).toEqual({ 'T-1': 'PASSED', 'T-2': 'STALE', 'T-9': 'FAILED', 'T-4': 'MISSING', 'T-5': 'MISSING', 'T-6': 'STALE' });
  const down = resolveEvidence(tests, [...src, { name: 'ALM', kind: 'alm', error: 'ALM: HTTP 404' }], NOW, 90)!;
  expect(down['T-4']).toMatchObject({ state: 'UNAVAILABLE', detail: expect.stringContaining('HTTP 404') });
  expect(down['T-1'].state).toBe('PASSED');                       // found elsewhere: the outage doesn't hide it
  expect(resolveEvidence(tests, [], NOW, 90)).toBeUndefined();
});

test('sample policy files: T-1 passed (CI), T-2 stale (ALM 2025), T-3 passed (ALM newer than CI)', () => {
  const sources: LoadedSource[] = [{ name: 'CI', kind: 'junit', records: parseJUnit(junit, 'CI') }, { name: 'ALM', kind: 'alm', records: parseAlm(JSON.parse(alm), 'ALM') }];
  const e = resolveEvidence([t('T-1', 'HIL: cutoff triggers at 4.20 V ±10 mV'), t('T-2', 'HIL: cutoff completes within 100 ms'), t('T-3', 'SIL: SOC falls back to Kalman on NN fault')],
    sources, NOW, SAMPLE_POLICY.evidence!.maxAgeDays)!;
  expect([e['T-1'].state, e['T-2'].state, e['T-3'].state, e['T-3'].source]).toEqual(['PASSED', 'STALE', 'PASSED', 'ALM']);
});

describe('panel with evidence sources', () => {
  const policy = (url = 'https://raw.githubusercontent.com/o/r/main/ci/junit.xml') => ({ ...DEFAULT_POLICY, evidence: { maxAgeDays: 3650, sources: [{ name: 'CI', kind: 'junit' as const, url }] } });

  test('a failing external result blocks approval, and a new result changes the assessment', async () => {
    const { d, db } = setup();
    db.set('policy:CR', policy());
    let xml = '<testsuite timestamp="2026-12-01T00:00:00Z"><testcase name="T-1"><failure/></testcase><testcase name="T-2"/></testsuite>';
    d.fetchText = async () => xml;
    const p = await svc.buildPanel(d, 'CR-1');
    expect(p.result.evidence?.['T-1'].state).toBe('FAILED');
    expect(gate(p).reasons).toContain('Latest external result failed for T-1.');
    xml = xml.replace('<failure/>', '');
    const q = await svc.buildPanel(d, 'CR-1');
    expect(gate(q).reasons.join(' ')).not.toContain('failed for');
    expect(q.assessment!.id).not.toBe(p.assessment!.id);
  });

  test('fails closed: unreadable source or a non-allowed URL → UNAVAILABLE and approval blocked', async () => {
    const { d, db } = setup();
    db.set('policy:CR', policy());
    d.fetchText = async () => { throw new Error('HTTP 500'); };
    const p = await svc.buildPanel(d, 'CR-1');
    expect(p.result.evidence?.['T-1']).toMatchObject({ state: 'UNAVAILABLE', detail: expect.stringContaining('HTTP 500') });
    expect(gate(p).reasons.join(' ')).toContain("could not be read");
    db.set('policy:CR', policy('https://evil.example.com/junit.xml'));
    let fetched = false;
    d.fetchText = async () => { fetched = true; return ''; };
    expect((await svc.buildPanel(d, 'CR-1')).result.evidence?.['T-1'].state).toBe('UNAVAILABLE');
    expect(fetched).toBe(false);
  });

  test('no sources configured: no evidence, gate unchanged', async () => {
    const { d } = setup();
    expect((await svc.buildPanel(d, 'CR-1')).result.evidence).toBeUndefined();
  });
});

test('JUnit: nested suites inherit the nearest timestamp, single quotes work, a cut-off file is refused', () => {
  const xml = `<testsuites timestamp="2026-01-01T00:00:00Z"><testsuite timestamp='2026-12-01T00:00:00Z'><testsuite><testcase name='inner'><failure>x</failure></testcase></testsuite></testsuite><testsuite><testcase name="outer"/></testsuite></testsuites>`;
  expect(parseJUnit(xml, 'X').map((r) => [r.test, r.result, r.at?.slice(0, 10)])).toEqual([['inner', 'failed', '2026-12-01'], ['outer', 'passed', '2026-01-01']]);
  expect(() => parseJUnit(xml.slice(0, 200), 'X')).toThrow(/ends inside|not well formed/);
  expect(parseJUnit('<testsuite><testcase name="a"><system-out><![CDATA[<failure/>]]></system-out></testcase></testsuite>', 'X')[0].result).toBe('passed');
});

test('at the same time the worst result wins, and an undated failure always counts', () => {
  const at = '2026-12-10T00:00:00Z';
  const state = (records: LoadedSource['records']) => resolveEvidence([t('T-1', 'x')], [{ name: 'CI', kind: 'junit', records }], NOW, 90)!['T-1'].state;
  expect(state([{ test: 'T-1', result: 'passed', at, source: 'CI' }, { test: 'T-1', result: 'failed', at, source: 'CI' }])).toBe('FAILED');
  expect(state([{ test: 'T-1', result: 'passed', at, source: 'CI' }, { test: 'T-1', result: 'failed', source: 'CI' }])).toBe('FAILED');
});

test('the "Last result:" line: only a plain pass passes; "not passed" and "failed" fail; nothing is missing', () => {
  const s = (lastResult?: string) => testState({ ...t('T-1', 'x'), lastResult }).state;
  expect([s('passed 2026-12-01'), s('not passed'), s('failed'), s('bypassed'), s(undefined)]).toEqual(['PASSED', 'FAILED', 'FAILED', 'MISSING', 'MISSING']);
});
