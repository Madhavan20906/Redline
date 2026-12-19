jest.mock('@forge/kvs', () => ({ kvs: {} }));
import * as act from '../src/agent/actions';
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
