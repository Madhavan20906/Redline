// Patch-aware mapping: real sample diffs and trace map from sample-repo/, the fake site, the real engine.
import { readFileSync } from 'fs';
import { join } from 'path';
import { globMatch, mapAge, parseDiff, parseTraceMap, symbolsOf } from '../src/engine/patch';
import { assessPatch, checkPatch } from '../src/agent/patch';
import { JiraGraph } from '../src/graph/jira';
import { fakeSite, setup } from './fixtures';

const repo = (p: string) => readFileSync(join(__dirname, '../sample-repo', p), 'utf8');
const site = fakeSite();
// The sample map names the demo site's keys (SW-1 = BS-11 …); point it at the fake site's keys instead.
const MAP = repo('redline.trace.json').replace(/BS-11/g, site.key('SW-1')).replace(/BS-12/g, site.key('SW-2')).replace(/BS-13/g, site.key('SW-3'));
const NOW = new Date('2026-12-20T00:00:00Z');
function deps() { const { d } = setup(); d.graph = new JiraGraph(site.client); return d; }
const run = (diff: string, extra: Record<string, unknown> = {}) => assessPatch(deps(), { diff: repo(`changes/${diff}`), traceMap: MAP, ...extra }, NOW);

test('diff parser: files, hunks, headers; refuses non-diffs and oversize input', () => {
  const f = parseDiff(repo('changes/cutoff-logging.diff'));
  expect(f).toHaveLength(1);
  expect(f[0]).toMatchObject({ path: 'src/charge/cutoff.c', hunks: [{ oldStart: 15, newStart: 15, newLines: 6, header: 'bool charge_cutoff_required(uint16_t max_cell_mv)' }] });
  expect(() => parseDiff('just text')).toThrow(/No file changes/);
  expect(() => parseDiff('')).toThrow(/unified diff/);
  expect(() => parseDiff('x'.repeat(200_001))).toThrow(/limit/);
});

test('symbols: function definitions in the hunk win over the header; changed macros count, context macros do not', () => {
  const [log] = parseDiff(repo('changes/cutoff-logging.diff'));
  expect(symbolsOf(log.hunks[0])).toEqual(['charge_cutoff_required', 'charge_log_cutoff']);
  const [raise] = parseDiff(repo('changes/cutoff-raise.diff'));
  expect(symbolsOf(raise.hunks[0])).toEqual(['CUTOFF_MV']);
});

test('trace map schema is enforced', () => {
  expect(parseTraceMap(MAP).mappings).toHaveLength(3);
  expect(() => parseTraceMap('{')).toThrow('not valid JSON');
  expect(() => parseTraceMap({ ...JSON.parse(MAP), schema: 'v2' })).toThrow('schema must be');
  expect(() => parseTraceMap({ ...JSON.parse(MAP), mappings: [{ requirement: 'sw1', files: ['a.c'] }] })).toThrow('requirement must be');
  expect(() => parseTraceMap({ ...JSON.parse(MAP), mappings: [{ requirement: 'SW-1', files: ['a.c'], symbols: ['x y'] }] })).toThrow('C identifiers');
  expect(() => parseTraceMap({ ...JSON.parse(MAP), mappings: [{ requirement: 'SW-1', files: ['a.c'], lines: [[9, 3]] }] })).toThrow('[start, end]');
  expect(globMatch('src/soc/*.c', 'src/soc/supervisor.c')).toBe(true);
  expect(globMatch('src/soc/*.c', 'src/soc/x/supervisor.c')).toBe(false);
  expect(globMatch('src/**/*.c', 'src/soc/x/supervisor.c')).toBe(true);
});

test('cutoff.c macro raise: MAPPED at symbol level → ASIL C, T-1/T-2, D-1 HIGH with the stated value, D-0 history', async () => {
  const a = await run('cutoff-raise.diff', { description: 'Raise the cutoff. Changes: charge_cutoff_voltage = 4.25 V' });
  expect(a.verdict).toBe('CHANGE_REQUEST_REQUIRED');
  expect(a.hunks).toEqual([expect.objectContaining({ status: 'MAPPED', precision: 'symbol', symbols: ['CUTOFF_MV'], requirements: [site.key('SW-1')] })]);
  expect(a).toMatchObject({ asil: 'C', goals: [site.key('SG-1')], hazards: [site.key('H-1')], findings: [] });
  expect(a.tests.map((t) => t.key)).toEqual([site.key('T-1'), site.key('T-2')]);
  expect(a.decisions).toEqual([expect.objectContaining({ ref: 'D-1', priority: 'high' })]);
  expect(a.history).toEqual(['D-0']);
  expect(a.signoffs).toEqual(['Owner', 'Safety engineer', 'Safety manager']);
});

test('an unmapped hunk in a mapped safety file → REQUIRES_REVIEW, never cleared by the filename', async () => {
  const a = await run('cutoff-logging.diff');
  // The header names charge_cutoff_required (mapped), so this hunk maps; strip the header to see the rule.
  expect(a.hunks[0].status).toBe('MAPPED');
  const noHeader = repo('changes/cutoff-logging.diff').replace(/ @@ bool .*$/m, ' @@');
  const b = await assessPatch(deps(), { diff: noHeader, traceMap: MAP }, NOW);
  expect(b.verdict).toBe('REQUIRES_REVIEW');
  expect(b.hunks[0]).toMatchObject({ status: 'UNMAPPED', symbols: ['charge_log_cutoff'], requirements: [site.key('SW-1')] });
  expect(b.findings[0]).toMatch(/mapped safety file, but this hunk touches charge_log_cutoff/);
});

test('threshold.c: file-level map entry; SW-3 has no safety goal → REQUIRES_REVIEW with the reason', async () => {
  const a = await run('threshold-lower.diff');
  expect(a.hunks[0]).toMatchObject({ status: 'MAPPED', precision: 'file' });
  expect(a.verdict).toBe('REQUIRES_REVIEW');
  expect(a.findings.join(' ')).toMatch(/no path to a safety goal/);
});

test('supervisor.c via a glob entry → ASIL B, T-3', async () => {
  const a = await run('supervisor-fallback.diff');
  expect(a).toMatchObject({ verdict: 'CHANGE_REQUEST_REQUIRED', asil: 'B' });
  expect(a.tests.map((t) => t.key)).toEqual([site.key('T-3')]);
});

test('theme.c → NOT_IN_SAFETY_CASE, with no claim that it is harmless', async () => {
  const a = await run('theme-colour.diff');
  expect(a).toMatchObject({ verdict: 'NOT_IN_SAFETY_CASE', requirements: [], signoffs: [] });
  const text = await checkPatch(deps(), { diff: repo('changes/theme-colour.diff'), traceMap: MAP });
  expect(text).toMatch(/can't judge this change.*not a statement that the change is harmless/s);
});

test('no trace map: falls back to "Files:" lines at file level and says so', async () => {
  const a = await assessPatch(deps(), { diff: repo('changes/cutoff-raise.diff') }, NOW);
  expect(a.hunks[0]).toMatchObject({ status: 'MAPPED', precision: 'fallback', requirements: [site.key('SW-1')] });
  expect(a.verdict).toBe('REQUIRES_REVIEW');
  expect(a.findings).toContain('No trace map was sent, so files were matched through "Files:" lines only (file-level, lower precision).');
});

test('stale map (by age or by commits behind) and unresolved map entries are findings', async () => {
  expect(mapAge(parseTraceMap(MAP), new Date('2027-12-01'), 180).stale).toBe(true);
  const behind = await run('supervisor-fallback.diff', { commitsBehind: 500 });
  expect(behind.verdict).toBe('REQUIRES_REVIEW');
  expect(behind.findings.join(' ')).toMatch(/500 commits behind/);
  const wrong = MAP.replace(`"requirement": "${site.key('SW-2')}"`, `"requirement": "${site.key('T-3')}"`);
  const u = await assessPatch(deps(), { diff: repo('changes/supervisor-fallback.diff'), traceMap: wrong }, NOW);
  expect(u.verdict).toBe('REQUIRES_REVIEW');
  expect(u.findings[0]).toMatch(/a test, not a requirement \(unresolved mapping\)/);
});

test('bad input is refused with an actionable message; output carries structured data', async () => {
  await expect(assessPatch(deps(), { diff: 'nope' })).rejects.toThrow(/No file changes/);
  await expect(assessPatch(deps(), { diff: repo('changes/theme-colour.diff'), traceMap: '{"schema":1}' })).rejects.toThrow(/schema must be/);
  const text = await checkPatch(deps(), { diff: repo('changes/supervisor-fallback.diff'), traceMap: MAP });
  const data = JSON.parse(text.split('\nData: ')[1]);
  expect(data).toMatchObject({ schema: 'redline-check-patch/1', verdict: 'CHANGE_REQUEST_REQUIRED' });
});
