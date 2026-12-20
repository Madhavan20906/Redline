// Approval bound to the exact patch: the agent is blocked, people sign the attached diff, the agent applies
// only that diff. A different value, an extra file or a stale approval is refused.
jest.mock('@forge/kvs', () => ({ kvs: {} }));
import { MemoryGraph } from '../src/engine/memory';
import { parseDiff } from '../src/engine/patch';
import { fingerprint, mismatch } from '../src/engine/binding';
import * as svc from '../src/service';
import * as act from '../src/agent/actions';
import { checkPatch, assessPatch } from '../src/agent/patch';
import { setup } from './fixtures';
import type { Deps } from '../src/service';

const diff = (mv: string, at = 5) => `diff --git a/src/charge/cutoff.c b/src/charge/cutoff.c
--- a/src/charge/cutoff.c
+++ b/src/charge/cutoff.c
@@ -${at},2 +${at},2 @@
-#define CUTOFF_MV        4200u  /* TSR-1: 4.20 V ±10 mV. See decision D-1 before changing. */
+#define CUTOFF_MV        ${mv}u  /* TSR-1: 4.20 V ±10 mV. See decision D-1 before changing. */
 #define CUTOFF_DEADLINE  100u   /* ms */
`;
const PEOPLE = { owner: ['acc-arjun', 'Arjun Mehta'], 'safety-engineer': ['acc-lena', 'Lena Fischer'], 'safety-manager': ['acc-sam', 'Sam Okafor'] } as const;
async function signAll(d: Deps, key: string) {
  for (const [role, [accountId, name]] of Object.entries(PEOPLE)) { d.me = { accountId, name }; await svc.sign(d, key, role); }
  d.me = { accountId: 'acc-lena', name: 'Lena Fischer' };
}

test('fingerprint covers removed lines: deleting a different line is a different patch', () => {
  const removes = (line: string) => fingerprint(parseDiff(`diff --git a/src/charge/cutoff.c b/src/charge/cutoff.c
--- a/src/charge/cutoff.c
+++ b/src/charge/cutoff.c
@@ -5,2 +5,1 @@
-${line}
 #define CUTOFF_DEADLINE  100u   /* ms */
`));
  expect(removes('#define CUTOFF_MV 4200u').hash).not.toBe(removes('#define CUTOFF_GUARD 1u').hash);
});

test('fingerprint ignores hunk positions and context, not changed lines', () => {
  const a = fingerprint(parseDiff(diff('4250'))), moved = fingerprint(parseDiff(diff('4250', 40))), other = fingerprint(parseDiff(diff('4300')));
  expect(moved.hash).toBe(a.hash);
  expect(other.hash).not.toBe(a.hash);
  expect(mismatch(a, other)).toEqual([
    'Not approved: + #define CUTOFF_MV        4300u  /* TSR-1: 4.20 V ±10 mV. See decision D-1 before changing. */',
    'Approved but missing: + #define CUTOFF_MV        4250u  /* TSR-1: 4.20 V ±10 mV. See decision D-1 before changing. */']);
});

test('end to end: blocked, people sign the attached patch, only that exact diff is accepted', async () => {
  const { d } = setup();
  const g = d.graph as MemoryGraph;
  const descriptions: unknown[] = [];
  d.writer = { ...d.writer,
    createIssue: async (f) => { descriptions.push(f.description); g.add({ key: 'CR-90', kind: 'change', summary: String(f.summary) }); return 'CR-90'; },
    link: async (a, b) => { g.link(a, b); } };
  // 1. Without a change request the agent is told to open one.
  expect((await assessPatch(d, { diff: diff('4250') })).verdict).toBe('REQUIRES_REVIEW');
  await expect(act.openChangeRequest(d, { filePath: 'src/charge/cutoff.c', description: 'Raise cutoff to 4.25 V', diff: diff('4250').replace('cutoff.c', 'other.c').replace(/cutoff\.c/g, 'other.c') }))
    .rejects.toThrow('The diff does not change src/charge/cutoff.c');
  const opened = await act.openChangeRequest(d, { filePath: 'src/charge/cutoff.c', description: 'Raise cutoff to 4.25 V', diff: diff('4250') });
  expect(opened).toContain('call check_patch with changeKey CR-90 and the same diff');
  expect(JSON.stringify(descriptions[0])).toContain('"type":"codeBlock"');
  // 2. Not approved yet: still blocked.
  const early = await assessPatch(d, { diff: diff('4250'), changeKey: 'CR-90' });
  expect(early.approval).toMatchObject({ status: 'NOT_APPROVED', why: ['CR-90 is not approved yet.'] });
  expect(early.verdict).not.toBe('APPROVED_PATCH');
  // 3. People sign and approve the change request that carries the patch.
  await signAll(d, 'CR-90');
  await svc.verdict(d, 'CR-90', 'D-1', 'no-conflict');
  const approved = await svc.approve(d, 'CR-90');
  expect(approved.proposal?.files).toEqual(['src/charge/cutoff.c']);
  // 4. The exact diff (even at shifted lines) passes; 4.30 V does not.
  const ok = await checkPatch(d, { diff: diff('4250', 12), changeKey: 'CR-90' });
  expect(ok).toMatch(/^Firewall: ALLOW\. Verdict: APPROVED_PATCH\./);
  expect(ok).toContain('Matches the patch Lena Fischer approved under CR-90');
  const bad = await checkPatch(d, { diff: diff('4300'), changeKey: 'cr-90' });
  expect(bad).toMatch(/^Firewall: BLOCK\. Verdict: PATCH_MISMATCH\./);
  expect(bad).toContain('Not approved: + #define CUTOFF_MV        4300u');
  expect(bad).toContain('Do not apply this diff.');
});

test('a change request approved without an attached patch never authorises a diff', async () => {
  const { d } = setup();
  await signAll(d, 'CR-1');
  await svc.verdict(d, 'CR-1', 'D-1', 'conflict');
  await svc.approve(d, 'CR-1');
  const a = await assessPatch(d, { diff: diff('4250'), changeKey: 'CR-1' });
  expect(a.approval?.status).toBe('NO_PATCH_BOUND');
  expect(a.verdict).not.toBe('APPROVED_PATCH');
});
