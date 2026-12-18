jest.mock('@forge/kvs', () => ({ kvs: {} }));   // store.ts imports it; tests use the in-memory store below
import { MemoryGraph } from '../src/engine/memory';
import { SAMPLE_DECISIONS, SAMPLE_ITEMS } from '../src/seed/sample';
import * as svc from '../src/service';
import type { Deps } from '../src/service';
import type { ReviewState, SampleState } from '../src/store';

function setup(opts: { decisionsFail?: boolean } = {}) {
  const graph = Object.assign(new MemoryGraph(
    SAMPLE_ITEMS.map((i) => ({ key: i.ref, kind: i.kind, summary: i.summary, asil: i.asil, files: i.files,
      owner: i.ref === 'TSR-1' ? 'Arjun Mehta' : undefined, ownerId: i.ref === 'TSR-1' ? 'acc-arjun' : undefined })),
    SAMPLE_ITEMS.flatMap((i) => i.links.map((l) => [i.ref, l] as [string, string])),
    SAMPLE_DECISIONS.map((d) => ({ id: d.ref, title: d.title, excerpt: d.decision, linkedKeys: d.links })),
  ), { decisionsFailed: opts.decisionsFail ? 'Confluence search failed (403)' : undefined });
  const db = new Map<string, unknown>();
  const store = {
    review: async (k: string) => structuredClone((db.get(`review:${k}`) as ReviewState) ?? { signatures: [], verdicts: {} }),
    saveReview: async (k: string, s: ReviewState) => { db.set(`review:${k}`, structuredClone(s)); },
    onboarding: async (a: string) => (db.get(`ob:${a}`) as object) ?? {},
    saveOnboarding: async (a: string, v: object) => { db.set(`ob:${a}`, v); },
    sample: async () => db.get('sample') as SampleState | undefined,
    saveSample: async (s: SampleState) => { db.set('sample', s); },
  };
  const calls: string[] = [];
  let n = 0;
  const writer: Deps['writer'] = {
    comment: async (k, adf) => { calls.push(`comment ${k} ${JSON.stringify(adf).includes('mention') ? 'with-mention' : ''}`.trim()); },
    addLabel: async (k, l) => { calls.push(`label ${k} ${l}`); },
    createIssue: async (f) => { calls.push(`create ${f.summary}`); return `BMS-${++n}`; },
    issueType: async () => ({ id: '10001' }),
    issueTypeId: async () => '10002',
    link: async (a, b) => { calls.push(`link ${a} ${b}`); },
    remoteLink: async (k) => { calls.push(`remote ${k}`); },
    space: async () => ({ id: 'S1', key: 'REDLINE' }),
    createPage: async (_s, title) => { calls.push(`page ${title}`); return { id: `P${++n}`, webui: `/spaces/REDLINE/pages/${n}` }; },
    updatePage: async (id, _t, _b, v) => { calls.push(`update ${id} v${v}`); },
    labelPage: async (id, l) => { calls.push(`pagelabel ${id} ${l}`); },
  };
  const d: Deps = { graph, store: store as never, writer, me: { accountId: 'acc-lena', name: 'Lena Fischer' }, site: 'https://acme.atlassian.net' };
  return { d, calls, db };
}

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
