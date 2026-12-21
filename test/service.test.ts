jest.mock('@forge/kvs', () => ({ kvs: {} }));   // store.ts imports it; tests use the in-memory store below
import { MemoryGraph } from '../src/engine/memory';
import { SAMPLE_DECISIONS, SAMPLE_ITEMS } from '../src/seed/sample';
import * as svc from '../src/service';
import { gate } from '../src/panel/view';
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
  await expect(svc.sign(d, 'TSR-2', 'safety-manager')).rejects.toThrow('not required');
  d.me = { accountId: 'acc-arjun', name: 'Arjun Mehta' };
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

test('loader creates 16 items, every link, every labelled decision page, once', async () => {
  const { d, calls } = setup();
  const p = await svc.loadSample(d, 'CR-1', 'BMS');
  expect(calls.filter((c) => c.startsWith('create '))).toHaveLength(SAMPLE_ITEMS.length);
  expect(calls.filter((c) => c.startsWith('link '))).toHaveLength(SAMPLE_ITEMS.reduce((n, i) => n + i.links.length, 0));
  expect(calls.filter((c) => c.endsWith('safety-decision'))).toHaveLength(SAMPLE_DECISIONS.length);
  expect(calls.filter((c) => c.startsWith('remote '))).toHaveLength(SAMPLE_DECISIONS.reduce((n, d) => n + d.links.length, 0));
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
  test('dual role: the default policy refuses a second role from one person, even when they are mapped to both', async () => {
    const { d, db } = setup();
    const map = db.get('roles:CR') as { roles: Record<string, { groups: string[] }> };
    map.roles.owner.groups.push('fusa-engineers');
    d.me = { accountId: 'acc-lena', name: 'Lena Fischer' };
    await svc.sign(d, 'CR-1', 'owner');
    await expect(svc.sign(d, 'CR-1', 'safety-engineer')).rejects.toThrow(/needs a different person for each role/);
  });

  test('group membership is checked on the server for every sign-off', async () => {
    const { d } = setup();
    d.me = { accountId: 'acc-lena', name: 'Lena Fischer' };          // fusa-engineers only
    await expect(svc.sign(d, 'CR-1', 'safety-manager')).rejects.toThrow('not in a Jira group mapped to safety manager');
    d.me = { accountId: 'acc-mallory', name: 'Mallory' };             // in no mapped group
    await expect(svc.sign(d, 'CR-1', 'owner')).rejects.toThrow('not in a Jira group mapped to owner');
  });

  test('self-approval: the change reporter or assignee cannot sign an independent role', async () => {
    const { d, people } = setup();
    people['CR-1'] = { reporter: 'acc-lena', assignee: 'acc-sam' };
    d.me = { accountId: 'acc-lena', name: 'Lena Fischer' };
    await expect(svc.sign(d, 'CR-1', 'safety-engineer')).rejects.toThrow(/must be independent of the change/);
    d.me = { accountId: 'acc-sam', name: 'Sam Okafor' };
    await expect(svc.sign(d, 'CR-1', 'safety-manager')).rejects.toThrow(/must be independent of the change/);
    people['CR-1'] = { reporter: 'acc-arjun' };                      // owner is not an independent role
    d.me = { accountId: 'acc-arjun', name: 'Arjun Mehta' };
    expect((await svc.sign(d, 'CR-1', 'owner')).signatures).toHaveLength(1);
  });

  test('missing role configuration blocks signing and approval; never "anyone can sign"', async () => {
    const { d } = setup({ noRoles: true });
    const p = await svc.buildPanel(d, 'CR-1');
    expect(p.roleMap).toBeNull();
    expect(gate(p).reasons.join(' ')).toMatch(/No sign-off roles are mapped/);
    await expect(svc.sign(d, 'CR-1', 'owner')).rejects.toThrow(/nobody can sign yet/);
    await expect(svc.approve(d, 'CR-1')).rejects.toThrow(/No sign-off roles are mapped/);
  });

  test('sample project: every role maps to the loader only, one person may hold several roles, and it says so', async () => {
    const { d, db } = setup({ noRoles: true });
    db.set('sample', { loadedBy: 'acc-lena', projectKey: 'CR', changeKey: 'CR-1', keys: {}, at: '2026-12-01' });
    await svc.sign(d, 'CR-1', 'owner');
    const p = await svc.sign(d, 'CR-1', 'safety-engineer');
    expect(p.policy).toMatchObject({ id: 'redline-sample', separateRoles: false });
    expect(p.roleMap?.note).toMatch(/person who loaded the sample/);
    d.me = { accountId: 'acc-sam', name: 'Sam Okafor' };
    await expect(svc.sign(d, 'CR-1', 'safety-manager')).rejects.toThrow('not in a Jira group mapped');
  });

  test('replayed and stale submissions: a retry is applied once, an old assessment is refused', async () => {
    const { d, db } = setup();
    d.me = { accountId: 'acc-arjun', name: 'Arjun Mehta' };
    const p0 = await svc.buildPanel(d, 'CR-1');
    const sub = { assessment: p0.assessment!.id, requestId: 'req-00000001' };
    await svc.sign(d, 'CR-1', 'owner', sub);
    const again = await svc.sign(d, 'CR-1', 'owner', sub);             // network retry: no error, no duplicate
    expect(again.signatures).toHaveLength(1);
    expect((db.get('audit:CR-1') as unknown[])).toHaveLength(1);
    d.me = { accountId: 'acc-lena', name: 'Lena Fischer' };
    await expect(svc.sign(d, 'CR-1', 'safety-engineer', { assessment: 'deadbeefdeadbeef', requestId: 'req-00000002' }))
      .rejects.toThrow(/safety case changed since you opened the panel/);
  });

  test('audit log is append-only and records actor, role, decision and assessment', async () => {
    const { d, db } = setup();
    await signAll(d, 'CR-1');
    await svc.verdict(d, 'CR-1', 'D-1', 'conflict');
    const p = await svc.approve(d, 'CR-1');
    const log = db.get('audit:CR-1') as { action: string; actor: string; role?: string; detail?: string; assessment: string }[];
    expect(log.map((e) => [e.action, e.actor, e.role ?? e.detail ?? ''])).toEqual([
      ['sign', 'acc-arjun', 'owner'], ['sign', 'acc-lena', 'safety-engineer'], ['sign', 'acc-sam', 'safety-manager'],
      ['verdict', 'acc-lena', 'D-1: conflict'], ['approve', 'acc-lena', ''],
    ]);
    expect(log.every((e) => e.assessment === p.assessment!.id)).toBe(true);
  });

  test('approver must hold a required role', async () => {
    const { d } = setup();
    await signAll(d, 'CR-1');
    await svc.verdict(d, 'CR-1', 'D-1', 'no-conflict');
    d.me = { accountId: 'acc-mallory', name: 'Mallory' };
    await expect(svc.approve(d, 'CR-1')).rejects.toThrow('Only someone mapped to one of the required sign-off roles');
  });

  test('a new role mapping version invalidates sign-offs and says why', async () => {
    const { d, db } = setup();
    d.me = { accountId: 'acc-arjun', name: 'Arjun Mehta' };
    await svc.sign(d, 'CR-1', 'owner');
    (db.get('roles:CR') as { version: number }).version = 2;
    const p = await svc.buildPanel(d, 'CR-1');
    expect(p.signatures).toEqual([]);
    expect(p.invalidated).toEqual({ signatures: 1, approval: false, changes: ['Changed roles v1 → v2.'],
      voided: [expect.objectContaining({ role: 'owner', by: 'Arjun Mehta' })] });
  });

  test('panel lists only firewall answers about this change: its approval check or its exact proposed diff', async () => {
    const { d } = setup();
    const s = await d.store.review('CR-1');
    await d.store.saveReview('CR-1', { ...s, proposal: { hash: 'h-ok', files: [], changed: [], by: 'Agent', at: '2026-12-19T09:00:00Z' } });
    const e = { at: '2026-12-19T09:01:00Z', tool: 'check_patch', verdict: 'CHANGE_REQUEST_REQUIRED', files: [], requirements: [], by: 'Agent', reasons: ['secret detail'] };
    await d.store.appendFirewall('CR', { ...e, decision: 'BLOCK', patch: 'h-ok' });
    await d.store.appendFirewall('CR', { ...e, decision: 'ALLOW', verdict: 'APPROVED_PATCH', changeKey: 'CR-1', patch: 'h-ok', via: 'runner' });
    await d.store.appendFirewall('CR', { ...e, decision: 'BLOCK', patch: 'h-other' });              // another diff
    await d.store.appendFirewall('CR', { ...e, decision: 'ALLOW', changeKey: 'CR-2', patch: 'h-x' }); // another change
    const p = await svc.buildPanel(d, 'CR-1');
    expect(p.firewall).toEqual([
      { at: e.at, tool: 'check_patch', decision: 'BLOCK', verdict: 'CHANGE_REQUEST_REQUIRED', by: 'Agent' },
      { at: e.at, tool: 'check_patch', decision: 'ALLOW', verdict: 'APPROVED_PATCH', by: 'Agent', via: 'runner' },
    ]);
    expect((await svc.buildPanel(d, 'CR-2')).firewall).toHaveLength(1);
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
    expect(after.invalidated).toMatchObject({ signatures: 3, approval: true, changes: expect.arrayContaining(['New tests to re-run: T-9.']) });
    expect(after.invalidated!.voided!.map((v) => v.role).sort()).toEqual(['owner', 'safety-engineer', 'safety-manager']);
    await expect(svc.approve(d, 'CR-1')).rejects.toThrow(/Waiting for owner, safety engineer and safety manager/);
    await signAll(d, 'CR-1');                                            // re-signing against the new assessment works
    await expect(svc.approve(d, 'CR-1')).rejects.toThrow(/T-9 has no passing result that counts/);
    await svc.acceptRerun(d, 'CR-1', 'T-9');
    expect((await svc.approve(d, 'CR-1')).approval?.by).toBe('Lena Fischer');
  });

  test('the same safety case always gives the same assessment id', async () => {
    const a = await svc.buildPanel(setup().d, 'CR-1');
    const b = await svc.buildPanel(setup().d, 'CR-1');
    expect(a.assessment!.id).toBe(b.assessment!.id);
    expect(a.assessment).toMatchObject({ asil: 'C', tests: ['T-1', 'T-2'], decisions: ['D-1'], roles: ['owner', 'safety-engineer', 'safety-manager'] });
  });
});

test('upgradeSample: updates an older sample in place once, creates the missing D-0, leaves other data alone', async () => {
  const { d, db, calls } = setup();
  expect((await svc.upgradeSample(d)).upgraded).toBe(false);                    // nothing loaded
  db.set('sample', { projectKey: 'BS', changeKey: 'BS-17', keys: Object.fromEntries(SAMPLE_ITEMS.map((i, n) => [i.ref, `BS-${n + 1}`])), spaceId: 'S1', at: '2026-12-19' });
  const r = await svc.upgradeSample(d);
  expect(r.upgraded).toBe(true);
  expect(calls.filter((c) => c.startsWith('describe '))).toEqual(['CR-1', 'CR-2'].map((r) => `describe BS-${SAMPLE_ITEMS.findIndex((i) => i.ref === r) + 1}`));
  expect(calls).toContain('update P-D-1 v2');
  expect(calls.filter((c) => c.startsWith('page '))).toEqual(['page D-0 Initial charge cutoff (sample)']);
  expect(db.get('sample')).toMatchObject({ version: svc.SAMPLE_VERSION, loadedBy: 'acc-lena' });
  calls.length = 0;
  expect((await svc.upgradeSample(d)).upgraded).toBe(false);                    // idempotent
  expect(calls).toEqual([]);
});

test('upgradeSample: adopts a sample an earlier install left behind, only on an exact match', async () => {
  const { d, db, labelled, calls } = setup();
  labelled.push(...SAMPLE_ITEMS.map((it, i) => ({ key: `BS-${i + 3}`, summary: it.summary, project: 'BS' })));
  labelled.push({ key: 'BS-99', summary: SAMPLE_ITEMS[0].summary, project: 'BS' });          // a copy: ambiguous
  const refused = await svc.upgradeSample(d);
  expect(refused).toEqual({ upgraded: false, message: expect.stringContaining('ambiguous') });
  expect(db.get('sample')).toBeUndefined();
  expect(calls).toEqual([]);                                                                // nothing written
  labelled.pop();
  const r = await svc.upgradeSample(d);
  expect(r.upgraded).toBe(true);
  expect(db.get('sample')).toMatchObject({ projectKey: 'BS', changeKey: 'BS-17', loadedBy: 'acc-lena', version: 2, keys: { 'SW-1': 'BS-11', 'TSR-1': 'BS-9' } });
  expect(calls).toContain('describe BS-17');
});

describe('approval fails closed on what people did not see or could not have judged', () => {
  const ready = async (d: Deps) => { await signAll(d, 'CR-1'); await svc.verdict(d, 'CR-1', 'D-1', 'conflict'); };

  test('a stale or missing test needs a named person in a required role to accept the re-run; the acceptance is for that result only', async () => {
    const { d } = setup();
    const t2 = (await d.graph.node('T-2'))!;
    t2.lastResult = undefined;
    await ready(d);
    await expect(svc.approve(d, 'CR-1')).rejects.toThrow(/T-2 has no passing result that counts/);
    await expect(svc.acceptRerun(d, 'CR-1', 'T-1')).rejects.toThrow('no missing or out-of-date result');
    d.me = { accountId: 'acc-guest', name: 'Guest' };
    await expect(svc.acceptRerun(d, 'CR-1', 'T-2')).rejects.toThrow('Only someone mapped to one of the required sign-off roles');
    d.me = { accountId: 'acc-lena', name: 'Lena Fischer' };
    expect((await svc.acceptRerun(d, 'CR-1', 'T-2')).accepted).toMatchObject({ 'T-2': { by: 'Lena Fischer' } });
    expect((await d.store.audit('CR-1')).at(-1)).toMatchObject({ action: 'accept-rerun', detail: 'T-2: MISSING' });
    expect((await svc.approve(d, 'CR-1')).approval?.by).toBe('Lena Fischer');
    t2.lastResult = 'failed';                                         // the accepted "missing" does not cover a failure
    const now = await svc.buildPanel(d, 'CR-1');
    expect(now.approval).toBeUndefined();
    expect(now.accepted ?? {}).toEqual({});
    await expect(svc.acceptRerun(d, 'CR-1', 'T-2')).rejects.toThrow('no missing or out-of-date result');
  });

  test('editing the text of a requirement voids the signatures; editing a decision voids its verdict', async () => {
    const { d } = setup();
    await ready(d);
    const d1 = (await d.graph.decisionsFor(['TSR-1'])).find((x) => x.id === 'D-1')!;
    d1.rev = 'edited';
    expect((await svc.buildPanel(d, 'CR-1')).verdicts).toEqual({});
    d1.rev = undefined;
    await svc.approve(d, 'CR-1');
    (await d.graph.node('SW-1'))!.summary = 'Cutoff at 4.30 V';
    const after = await svc.buildPanel(d, 'CR-1');
    expect(after.approval).toBeUndefined();
    expect(after.invalidated?.changes.join(' ')).toContain('Edited: SW-1');
  });

  test('someone who cannot see the whole safety case can neither sign nor approve it', async () => {
    const { d } = setup();
    const { d: app } = setup();
    d.appGraph = () => app.graph;
    await ready(d);
    (d.graph as MemoryGraph).remove('T-2');                           // hidden from this person
    d.me = { accountId: 'acc-arjun', name: 'Arjun Mehta' };
    await expect(svc.sign(d, 'CR-1', 'owner')).rejects.toThrow(/1 safety item you don't have permission to see|1 safety item/);
  });

  test('approval survives a failed comment or report and says so', async () => {
    const { d } = setup();
    await ready(d);
    d.writer = { ...d.writer, comment: async () => { throw new Error('403'); } };
    const p = await svc.approve(d, 'CR-1');
    expect(p.approval?.by).toBe('Lena Fischer');
    expect(p.warning).toContain('the comment was not posted');
  });
});

test('the report continues from the page Confluence has now, and starts a new one when it was deleted', async () => {
  const { d, calls, pages } = setup();
  const first = (await svc.sendReview(d, 'CR-1')).review!;
  const [title, page] = [...pages].find(([t]) => t.includes('CR-1'))!;
  page.version = 7;                                                   // someone edited it by hand
  await svc.sendReview(d, 'CR-1');
  expect(calls).toContain(`update ${page.id} v8`);
  pages.delete(title);
  const again = (await svc.sendReview(d, 'CR-1')).review!;
  expect(again.reportUrl).toBeTruthy();
  expect(again.reportUrl).not.toBe(first.reportUrl);
});

test('a sample load that failed half-way carries on without duplicates', async () => {
  const { d, calls } = setup();
  let left = 5;
  const create = d.writer.createIssue;
  d.writer = { ...d.writer, createIssue: async (f) => { if (!left--) throw new Error('Jira is down'); return create(f); } };
  await expect(svc.loadSample(d, 'CR-1', 'BMS')).rejects.toThrow('Jira is down');
  expect(await d.store.sample()).toBeUndefined();
  left = -1;
  await svc.loadSample(d, 'CR-1', 'BMS');
  const made = calls.filter((c) => c.startsWith('create '));
  expect(made).toHaveLength(SAMPLE_ITEMS.length);
  expect(new Set(made).size).toBe(made.length);
  d.exists = async () => false;                                       // someone deleted the sample: it can be loaded again
  d.writer.issueType = async () => ({ id: 'sub', subtask: true });      // opened from a sub-task: the items still get a normal type
  d.writer.issueTypeId = async () => 'task';
  const types = new Set<unknown>(), createAny = d.writer.createIssue;
  d.writer.createIssue = async (f) => { types.add(f.issuetype); return createAny(f); };
  await svc.loadSample(d, 'CR-1', 'BMS');
  expect([...types]).toEqual([{ id: 'task' }]);
  expect(calls.filter((c) => c.startsWith('create '))).toHaveLength(SAMPLE_ITEMS.length * 2);
});
