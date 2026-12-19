jest.mock('@forge/kvs', () => ({ kvs: {} }));   // store.ts imports it; tests use the in-memory store below
import { MemoryGraph } from '../src/engine/memory';
import { SAMPLE_DECISIONS, SAMPLE_ITEMS } from '../src/seed/sample';
import * as svc from '../src/service';
import { setup } from './fixtures';

test('gate is enforced on the server: approve refused until signed and decision reviewed', async () => {
  const { d } = setup();
  await expect(svc.approve(d, 'CR-1')).rejects.toThrow(/Approval is blocked\. Waiting for owner, safety engineer and safety manager sign-off/);
  for (const r of ['owner', 'safety-engineer', 'safety-manager']) await svc.sign(d, 'CR-1', r);
  await expect(svc.approve(d, 'CR-1')).rejects.toThrow('Mark D-1 as a conflict or not.');
  await svc.verdict(d, 'CR-1', 'D-1', 'conflict');
  const p = await svc.approve(d, 'CR-1');
  expect(p.approval?.by).toBe('Lena Fischer');
  await expect(svc.sign(d, 'CR-1', 'owner')).rejects.toThrow('already approved');
});

test('sign and verdict reject bad input', async () => {
  const { d } = setup();
  await expect(svc.sign(d, 'CR-1', 'admin')).rejects.toThrow('Unknown sign-off role');
  await expect(svc.sign(d, 'CR-2', 'safety-manager')).rejects.toThrow('not required');
  await svc.sign(d, 'CR-1', 'owner');
  await expect(svc.sign(d, 'CR-1', 'owner')).rejects.toThrow('already signed');
  await expect(svc.verdict(d, 'CR-1', 'D-2', 'conflict')).rejects.toThrow('not linked');
  await expect(svc.verdict(d, 'CR-1', 'D-1', 'maybe')).rejects.toThrow('conflict or not');
});

test('unreadable decisions block approval even when everyone signed', async () => {
  const { d } = setup({ decisionsFail: true });
  for (const r of ['owner', 'safety-engineer', 'safety-manager']) await svc.sign(d, 'CR-1', r);
  const p = await svc.buildPanel(d, 'CR-1');
  expect(p.decisionsReadable).toBe(false);
  await expect(svc.approve(d, 'CR-1')).rejects.toThrow('Past decisions could not be checked');
});

test('review flow: report page, comment with owner mention, impact-review label; approval updates the report', async () => {
  const { d, calls } = setup();
  const p = await svc.sendReview(d, 'CR-1');
  expect(calls).toEqual([
    'page Impact report — CR-1: Raise charge cutoff to 4.25 V',
    'pagelabel P1 redline-impact-report',
    'comment CR-1 with-mention',
    'label CR-1 impact-review',
  ]);
  expect(p.review?.reportUrl).toBe('https://acme.atlassian.net/wiki/spaces/REDLINE/pages/1');
  expect(p.onboarding.reviewSent).toBe(true);
  for (const r of ['owner', 'safety-engineer', 'safety-manager']) await svc.sign(d, 'CR-1', r);
  await svc.verdict(d, 'CR-1', 'D-1', 'no-conflict');
  await svc.approve(d, 'CR-1');
  expect(calls.slice(-2)).toEqual(['update P1 v2', 'comment CR-1']);
});

test('review refused outside the safety case', async () => {
  const { d } = setup();
  (d.graph as MemoryGraph).add({ key: 'UI-1', kind: 'change', summary: 'Theme' });
  await expect(svc.sendReview(d, 'UI-1')).rejects.toThrow('not in the safety case');
});

test('loader creates 16 items, every link, 3 labelled decision pages, once', async () => {
  const { d, calls } = setup();
  const p = await svc.loadSample(d, 'CR-1', 'BMS');
  expect(calls.filter((c) => c.startsWith('create '))).toHaveLength(SAMPLE_ITEMS.length);
  expect(calls.filter((c) => c.startsWith('link '))).toHaveLength(SAMPLE_ITEMS.reduce((n, i) => n + i.links.length, 0));
  expect(calls.filter((c) => c.endsWith('safety-decision'))).toHaveLength(3);
  expect(calls.filter((c) => c.startsWith('remote '))).toHaveLength(2);
  expect(p.onboarding.sampleLoaded).toBe(true);
  const before = calls.length;
  await svc.loadSample(d, 'CR-1', 'BMS');
  expect(calls.length).toBe(before);
});

test('dismissing onboarding is per person', async () => {
  const { d } = setup();
  expect((await svc.buildPanel(d, 'CR-1')).onboarding.show).toBe(true);
  expect((await svc.dismissOnboarding(d, 'CR-1')).onboarding.show).toBe(false);
});
