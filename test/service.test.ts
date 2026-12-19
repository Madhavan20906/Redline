jest.mock('@forge/kvs', () => ({ kvs: {} }));   // store.ts imports it; tests use the in-memory store below
import { MemoryGraph } from '../src/engine/memory';
import { SAMPLE_DECISIONS, SAMPLE_ITEMS } from '../src/seed/sample';
import * as svc from '../src/service';
import { setup } from './fixtures';
import type { Deps } from '../src/service';

const PEOPLE = { owner: ['acc-arjun', 'Arjun Mehta'], 'safety-engineer': ['acc-lena', 'Lena Fischer'], 'safety-manager': ['acc-sam', 'Sam Okafor'] } as const;
/** Each role signed by a different person, as the default policy requires; ends as Lena. */
async function signAll(d: Deps, key: string) {
  for (const [role, [accountId, name]] of Object.entries(PEOPLE)) { d.me = { accountId, name }; await svc.sign(d, key, role); }
  d.me = { accountId: 'acc-lena', name: 'Lena Fischer' };
}

test('gate is enforced on the server: approve refused until signed and decision reviewed', async () => {
  const { d } = setup();
  await expect(svc.approve(d, 'CR-1')).rejects.toThrow(/Approval is blocked\. Waiting for owner, safety engineer and safety manager sign-off/);
  await signAll(d, 'CR-1');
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
  await signAll(d, 'CR-1');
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
  await signAll(d, 'CR-1');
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

describe('assessments, invalidation and role separation', () => {
  test('default policy: one person cannot hold two roles; the sample project allows it and says so', async () => {
    const { d, db } = setup();
    await svc.sign(d, 'CR-1', 'owner');
    await expect(svc.sign(d, 'CR-1', 'safety-engineer')).rejects.toThrow(/needs a different person for each role/);
    db.set('sample', { projectKey: 'CR', changeKey: 'CR-1', keys: {}, at: '' });
    const p = await svc.sign(d, 'CR-1', 'safety-engineer');
    expect(p.policy).toMatchObject({ id: 'redline-sample', separateRoles: false });
    expect(p.signatures.map((x) => x.role)).toEqual(['owner', 'safety-engineer']);
  });

  test('signatures record who and which assessment; a changed safety case voids them and the approval', async () => {
    const { d } = setup();
    await signAll(d, 'CR-1');
    await svc.verdict(d, 'CR-1', 'D-1', 'no-conflict');
    const approved = await svc.approve(d, 'CR-1');
    const id = approved.assessment!.id;
    expect(approved.signatures.every((x) => x.assessment === id && x.accountId)).toBe(true);
    expect(approved.invalidated).toBeUndefined();
    (d.graph as MemoryGraph).add({ key: 'T-9', kind: 'test', summary: 'new HIL test' });
    (d.graph as MemoryGraph).link('T-9', 'SW-1');                       // the safety case changed after approval
    const after = await svc.buildPanel(d, 'CR-1');
    expect(after.assessment!.id).not.toBe(id);
    expect(after.approval).toBeUndefined();
    expect(after.signatures).toEqual([]);
    expect(after.invalidated).toEqual({ signatures: 3, approval: true, changes: ['New tests to re-run: T-9.'] });
    await expect(svc.approve(d, 'CR-1')).rejects.toThrow(/Waiting for owner, safety engineer and safety manager/);
    await signAll(d, 'CR-1');                                            // re-signing against the new assessment works
    expect((await svc.approve(d, 'CR-1')).approval?.by).toBe('Lena Fischer');
  });

  test('the same safety case always gives the same assessment id', async () => {
    const a = await svc.buildPanel(setup().d, 'CR-1');
    const b = await svc.buildPanel(setup().d, 'CR-1');
    expect(a.assessment!.id).toBe(b.assessment!.id);
    expect(a.assessment).toMatchObject({ asil: 'C', tests: ['T-1', 'T-2'], decisions: ['D-1'], roles: ['owner', 'safety-engineer', 'safety-manager'] });
  });
});
