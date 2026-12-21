// Patch-aware mapping: real sample diffs and trace map from sample-repo/, the fake site, the real engine.
import { readFileSync } from 'fs';
import { join } from 'path';
import { globMatch, mapAge, parseDiff, parseTraceMap, symbolsOf, unstatedValues } from '../src/engine/patch';
import { assessPatch, checkPatch } from '../src/agent/patch';
import { JiraGraph } from '../src/graph/jira';
import { fakeSite, setup } from './fixtures';

const repo = (p: string) => readFileSync(join(__dirname, '../sample-repo', p), 'utf8');
const site = fakeSite();
// The map in the repo names the sample's refs; point it at the fake site's keys, as someone with their own case would.
const REFS = repo('redline.trace.json');
const MAP = REFS.replace(/"SW-(\d)"/g, (_, n) => `"${site.key(`SW-${n}`)}"`);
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

test('the repo map works as shipped: SW-1… are read as the items the loader made here; a real item with that key wins', async () => {
  const d = deps();
  const as = (x: typeof d) => assessPatch(x, { diff: repo('changes/cutoff-raise.diff'), traceMap: REFS }, NOW);
  expect((await as(d)).findings.join(' ')).toMatch(/SW-1/);                       // no sample here: unresolved, never ignored
  await d.store.saveSample({ projectKey: 'BMS', keys: { 'SW-1': site.key('SW-1') }, changeKey: 'x' } as never);
  expect(await as(d)).toMatchObject({ requirements: [site.key('SW-1')], findings: [], asil: 'C' });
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

describe('the diff parser accounts for every line', () => {
  const head = 'diff --git a/a.c b/a.c\n--- a/a.c\n+++ b/a.c\n';
  test('a removed line that looks like a file header stays a removed line', () => {
    const [f] = parseDiff(`${head}@@ -1,2 +1,1 @@\n--- decrement\n keep\n`);
    expect(f.hunks[0].lines).toEqual(['--- decrement', ' keep']);
  });
  test('wrong hunk counts, binary files and headerless hunks are refused, not skipped', () => {
    expect(() => parseDiff(`${head}@@ -1,1 +1,1 @@\n-a\n+b\n+c\n`)).toThrow(/longer than its @@ header/);
    expect(() => parseDiff(`${head}@@ -1,3 +1,3 @@\n-a\n+b\n`)).toThrow(/@@ header/);
    expect(() => parseDiff(`${head}@@ -1,1 +1,2 @@\n-a\n-b\n+c\n+d\n`)).toThrow(/does not match the line counts/);
    expect(() => parseDiff('diff --git a/a.bin b/a.bin\nBinary files a/a.bin and b/a.bin differ\n')).toThrow(/binary file/);
    expect(() => parseDiff('@@ -1 +1 @@\n-a\n+b\n')).toThrow(/no ---\/\+\+\+ file header/);
  });
  test('renames and mode changes without a hunk are kept', () => {
    const [f] = parseDiff('diff --git a/src/charge/cutoff.c b/src/charge/limit.c\nsimilarity index 100%\nrename from src/charge/cutoff.c\nrename to src/charge/limit.c\n');
    expect(f).toMatchObject({ path: 'src/charge/limit.c', oldPath: 'src/charge/cutoff.c', meta: ['rename from src/charge/cutoff.c', 'rename to src/charge/limit.c'] });
  });
});

test('renaming a safety file away still reaches its requirement; a map that leaves one out is corrected and reported', async () => {
  const rename = 'diff --git a/src/charge/cutoff.c b/src/charge/limit.c\nrename from src/charge/cutoff.c\nrename to src/charge/limit.c\n';
  expect((await assessPatch(deps(), { diff: rename }, NOW)).requirements).toEqual([site.key('SW-1')]);
  const empty = { ...JSON.parse(MAP), mappings: [{ requirement: site.key('SW-3'), files: ['src/charge/cutoff.c'] }] };
  const a = await run('cutoff-raise.diff', { traceMap: empty });
  expect(a.requirements).toContain(site.key('SW-1'));
  expect(a.findings.join(' ')).toMatch(/The trace map leaves out/);
});

test('a stated value is only believed when an added line contains it, in any thousandfold unit', () => {
  const files = parseDiff(repo('changes/cutoff-raise.diff'));
  expect(unstatedValues([{ parameter: 'v', value: 4.25, unit: 'V' }], files)).toEqual([]);
  expect(unstatedValues([{ parameter: 'v', value: 4.1, unit: 'V' }], files)).toHaveLength(1);
});

test('tests carry their state; a check outside the case is logged under the project of the trace map', async () => {
  const d = deps();
  const a = await assessPatch(d, { diff: repo('changes/cutoff-raise.diff'), traceMap: MAP }, NOW);
  expect(a.tests.every((t) => t.state && t.detail)).toBe(true);
  await checkPatch(d, { diff: repo('changes/theme-colour.diff'), traceMap: MAP });
  expect(await d.store.firewall('BMS')).toEqual([expect.objectContaining({ decision: 'NOT_JUDGED', verdict: 'NOT_IN_SAFETY_CASE' })]);
});
