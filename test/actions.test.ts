jest.mock('@forge/kvs', () => ({ kvs: {} }));
import * as act from '../src/agent/actions';
import { MemoryGraph } from '../src/engine/memory';
import * as svc from '../src/service';
import { setup } from './fixtures';

test('analyze-impact reads the engine out, in section order, never "safe"', async () => {
  const { d } = setup();
  const t = await act.analyzeImpact(d, { issueKey: ' cr-1 ' });
  expect(t).toMatch(/^Work item CR-1\.\nASIL C\. Impact review: approval blocked until 3 sign-offs\./);
  expect(t.indexOf('Affected:')).toBeLessThan(t.indexOf('Decisions:'));
  expect(t).toContain('Re-run T-1 and T-2.');
  expect(t).not.toMatch(/\bsafe\b/i);
});

test('issue key comes from input, then Rovo context, then the page URL; junk is refused', async () => {
  expect(act.issueKeyOf({ context: { jira: { issueKey: 'KAN-16' } } })).toBe('KAN-16');
  expect(act.issueKeyOf({ context: { jira: { issueKey: 1, url: 'https://x.atlassian.net/browse/KAN-7' } } })).toBe('KAN-7');
  expect(() => act.issueKeyOf({ issueKey: 'KAN-1" OR 1=1' })).toThrow('Which work item?');
  expect(act.projectKeyOf({ issueKey: 'KAN-16' })).toBe('KAN');
  expect(() => act.projectKeyOf({ projectKey: 'kan) OR (x' })).toThrow('Which project?');
});

test('required-signoffs lists who is missing and never signs', async () => {
  const { d, db } = setup();
  await svc.sign(d, 'CR-1', 'safety-engineer');
  const before = JSON.stringify([...db]);
  const t = await act.requiredSignoffs(d, { issueKey: 'CR-1' });
  expect(t).toContain('- Owner (Owner of TSR-1: Arjun Mehta): not signed yet');
  expect(t).toContain('- Safety engineer (Any safety engineer): signed by Lena Fischer');
  expect(t).toMatch(/Approval is blocked\. Waiting for owner and safety manager sign-off\./);
  expect(t).toContain("can't sign or approve for anyone");
  expect(JSON.stringify([...db])).toBe(before);
});

test('find-safety-gaps finds the deliberate SW-3 gap in the sample', async () => {
  const { d } = setup();
  const t = await act.findSafetyGaps(d, { projectKey: 'KAN' });
  expect(t).toBe([
    'Checked 7 requirements in project KAN.',
    'No path to any safety goal (manual review required): SW-3.',
    'No test beneath (unverified): SW-3.',
  ].join('\n'));
});

test('publish-impact-report posts the review once and reports the link', async () => {
  const { d, calls } = setup();
  const t = await act.publishImpactReport(d, { issueKey: 'CR-1' });
  expect(t).toMatch(/^Posted the Redline review comment on CR-1 and published the impact report: https:\/\/acme\.atlassian\.net\/wiki\/spaces\/REDLINE\/pages\/\d+\./);
  expect(calls.filter((c) => c.startsWith('comment CR-1'))).toHaveLength(1);
  expect(calls).toContain('label CR-1 impact-review');
  expect(calls.some((c) => c.startsWith('sign') || c.includes('approve'))).toBe(false);
});

describe('MCP tools', () => {
  test('get_safety_context: a safety file shows its ASIL; an unknown file is "not in the safety case"', async () => {
    const { d } = setup();
    const t = await act.getSafetyContext(d, { filePath: './src\\charge\\cutoff.c' });
    expect(t).toMatch(/^File src\/charge\/cutoff\.c\.\nASIL C\./);
    expect(t).toContain('Re-run T-1 and T-2.');
    const none = await act.getSafetyContext(d, { filePath: 'docs/readme.md' });
    expect(none).toContain('docs/readme.md is not in the safety case');
    expect(none).not.toMatch(/\bsafe\b/i);
    expect(() => act.filePathOf({ filePath: 'a\u0000b' })).toThrow('Which file?');
  });

  test('check_change tells the agent not to edit safety code, and to open a change request', async () => {
    const { d } = setup();
    const t = await act.checkChange(d, { filePath: 'src/charge/cutoff.c', description: 'Raise cutoff to 4.25 V' });
    expect(t).toContain('Proposed change: Raise cutoff to 4.25 V');
    expect(t).toContain('May conflict with D-1');
    expect(t).toMatch(/Do not edit src\/charge\/cutoff\.c yet: it implements ASIL C requirements\. Call open_change_request .* owner, safety engineer and safety manager\.$/);
    expect(await act.checkChange(d, { filePath: 'docs/readme.md' })).toMatch(/Redline can't judge docs\/readme\.md/);
  });

  test('open_change_request creates a linked change, reviews it, and never for files outside the case', async () => {
    const { d, calls } = setup();
    const g = d.graph as MemoryGraph;
    d.writer = { ...d.writer,
      createIssue: async (f) => { calls.push(`create ${f.summary}`); g.add({ key: 'SW-90', kind: 'change', summary: String(f.summary) }); return 'SW-90'; },
      link: async (a, b) => { calls.push(`link ${a} ${b}`); g.link(a, b); } };
    expect(await act.openChangeRequest(d, { filePath: 'docs/readme.md', description: 'Fix a typo' })).toMatch(/^No change request opened\./);
    await expect(act.openChangeRequest(d, { filePath: 'src/charge/cutoff.c', description: '' })).rejects.toThrow('Describe the change');
    expect(calls).toEqual([]);
    const t = await act.openChangeRequest(d, { filePath: 'src/charge/cutoff.c', description: 'Raise cutoff to 4.25 V' });
    expect(calls.slice(0, 2)).toEqual(['create Raise cutoff to 4.25 V (src/charge/cutoff.c)', 'link SW-90 SW-1']);
    expect(calls).toContain('label SW-90 impact-review');
    expect(t).toMatch(/^Opened change request SW-90, linked to SW-1, and posted the Redline review/);
    expect(t).toContain('Wait until SW-90 is approved before editing src/charge/cutoff.c.');
  });
});

test('change request titles stay short: first sentence, word boundary', () => {
  expect(act.shortTitle('Raise cutoff to 4.25 V')).toBe('Raise cutoff to 4.25 V');
  expect(act.shortTitle('Raise CUTOFF_MV from 4200 mV (4.20 V) to 4250 mV (4.25 V). Gains capacity.')).toBe('Raise CUTOFF_MV from 4200 mV (4.20 V) to 4250 mV (4.25 V)');
  const long = act.shortTitle('word '.repeat(40));
  expect(long.length).toBeLessThanOrEqual(101);
  expect(long.endsWith('word…')).toBe(true);
});
