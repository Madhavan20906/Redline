// Simulation, approval history, project health, firewall log and sealed evidence, end to end on the sample.
jest.mock('@forge/kvs', () => ({ kvs: {} }));
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { MemoryGraph } from '../src/engine/memory';
import * as svc from '../src/service';
import * as ins from '../src/agent/insight';
import * as act from '../src/agent/actions';
import { chain, verifyChain, seal, verifySeal } from '../src/engine/provenance';
import { setup } from './fixtures';
import type { Deps } from '../src/service';

const PEOPLE = { owner: ['acc-arjun', 'Arjun Mehta'], 'safety-engineer': ['acc-lena', 'Lena Fischer'], 'safety-manager': ['acc-sam', 'Sam Okafor'] } as const;
async function approveCR1(d: Deps) {
  for (const [role, [accountId, name]] of Object.entries(PEOPLE)) { d.me = { accountId, name }; await svc.sign(d, 'CR-1', role); }
  d.me = { accountId: 'acc-lena', name: 'Lena Fischer' };
  await svc.verdict(d, 'CR-1', 'D-1', 'conflict');
  await svc.approve(d, 'CR-1');
}

test('hash chain: any edit, deletion or reordering of the trail is detected', () => {
  let t: { hash?: string; prev?: string; n: number }[] = [];
  for (let n = 1; n <= 4; n++) t = [...t, chain(t, { n })];
  expect(verifyChain(t)).toMatchObject({ ok: true, checked: 4 });
  expect(verifyChain([t[0], { ...t[1], n: 99 }, t[2], t[3]]).problems).toEqual(['Entry 2 was altered after it was written.']);
  expect(verifyChain([t[0], t[2], t[3]]).ok).toBe(false);
  expect(verifyChain([t[1], t[0], t[2], t[3]]).ok).toBe(false);
  expect(verifyChain(t.slice(1)).ok).toBe(false);          // cutting the first entry is caught too
  const s = seal({ a: 1, b: [2, { c: 3 }] });
  expect(verifySeal(s).ok).toBe(true);
  const forged = { ...s, a: 2 };
  expect(verifySeal(forged).ok).toBe(false);
});

test('sign-offs, verdicts and approval are written as a chained trail', async () => {
  const { d } = setup();
  await approveCR1(d);
  const trail = await d.store.audit('CR-1');
  expect(trail.map((e) => e.action)).toEqual(['sign', 'sign', 'sign', 'verdict', 'approve']);
  expect(verifyChain(trail)).toMatchObject({ ok: true, checked: 5, unchained: 0 });
});

test('explain_approval: why it was approved, and exactly what changed since', async () => {
  const { d } = setup();
  d.changelog = async (k) => k === 'T-2' ? [{ at: '2999-01-01T00:00:00Z', author: 'Ana', field: 'link', from: 'SW-1', to: undefined }] : [];
  expect(await ins.explainApproval(d, { issueKey: 'CR-1' })).toContain('CR-1 has not been approved in Redline.');
  await approveCR1(d);
  const same = await ins.explainApproval(d, { issueKey: 'CR-1' });
  expect(same).toContain('CR-1 was approved by Lena Fischer');
  expect(same).toContain('Owner signed by Arjun Mehta');
  expect(same).toContain('the approval still counts');
  expect(same).toContain('hash chain intact (5 chained)');
  (d.graph as MemoryGraph).unlink('T-2', 'SW-1');            // someone removes a test link after approval
  const later = await ins.explainApproval(d, { issueKey: 'CR-1' });
  expect(later).toContain('so the approval no longer counts');
  expect(later).toContain('- No longer in tests to re-run: T-2.');
  expect(later).toContain('2999-01-01 T-2 link: SW-1 → ∅ (Ana)');
});

test('metrics are counted from the graph, with the keys behind every number', async () => {
  const { d } = setup();
  const t = await ins.safetyCaseMetrics(d, { projectKey: 'CR' });
  const m = JSON.parse(t.split('\nData: ')[1]);
  const by = Object.fromEntries(m.metrics.map((x: { id: string }) => [x.id, x]));
  expect(by.traced).toMatchObject({ value: 6, total: 7, percent: 85.7 });
  expect(by['no-goal'].keys).toEqual(['SW-3']);
  expect(by.conflicts.keys).toEqual(['CR-1']);
  expect(t).toContain('Requirements with no path to a safety goal: 1 → SW-3');
});

test('firewall log records every agent request with its decision', async () => {
  const { d } = setup();
  await act.checkChange(d, { filePath: 'src/charge/cutoff.c', description: 'Raise cutoff' });
  await act.checkChange(d, { filePath: 'docs/readme.md' });       // not in the case: nothing to scope it to
  const log = await ins.firewallLog(d, { projectKey: 'SW' });
  expect(log).toMatch(/BLOCK \(safety-relevant\) check_change on src\/charge\/cutoff\.c, ASIL C/);
  // An admin trying the tool from Redline settings is labelled, and never counts as a connected agent.
  await act.checkChange({ ...d, via: 'runner' }, { filePath: 'src/charge/cutoff.c' });
  expect(await ins.firewallLog(d, { projectKey: 'SW' })).toMatch(/\[run from Redline settings\]/);
  expect((await d.store.firewall('SW')).filter((e) => !e.via)).toHaveLength(1);
});

test('evidence export is sealed, verifiable offline by an independent script, and tampering is caught', async () => {
  const { d } = setup();
  await approveCR1(d);
  const out = await ins.exportEvidence(d, { issueKey: 'CR-1' });
  const json = out.split('\n').slice(2).join('\n');
  const pkg = JSON.parse(json);
  expect(pkg.approval.by).toBe('Lena Fischer');
  expect(await ins.verifyEvidence(d, { evidence: json })).toContain('Verdict: VERIFIED.');
  const dir = mkdtempSync(join(tmpdir(), 'rl-'));
  writeFileSync(join(dir, 'ok.json'), json);
  expect(execFileSync(process.execPath, ['scripts/verify-evidence.mjs', join(dir, 'ok.json')]).toString()).toMatch(/^INTACT {2}CR-1/);
  const forged = { ...pkg, approval: { ...pkg.approval, by: 'Mallory' } };
  writeFileSync(join(dir, 'bad.json'), JSON.stringify(forged));
  let msg = '';
  try { execFileSync(process.execPath, ['scripts/verify-evidence.mjs', join(dir, 'bad.json')]); } catch (e) { msg = String((e as { stdout: Buffer }).stdout); }
  expect(msg).toContain('Digest mismatch');
  expect(await ins.verifyEvidence(d, { evidence: JSON.stringify(forged) })).toContain('Integrity: ALTERED');
  // Re-sealed by a forger: the digest is consistent, but Redline never issued it and the assessment id no longer matches if it was edited.
  const { digest: _drop, ...body } = { ...pkg, assessment: { ...pkg.assessment, asil: 'QM' } };
  const resealed = seal(body);
  expect(await ins.verifyEvidence(d, { evidence: JSON.stringify(resealed) })).toContain('Origin: Redline has no record of issuing this digest');
  writeFileSync(join(dir, 'reseal.json'), JSON.stringify(resealed));
  try { execFileSync(process.execPath, ['scripts/verify-evidence.mjs', join(dir, 'reseal.json')]); msg = ''; } catch (e) { msg = String((e as { stdout: Buffer }).stdout); }
  expect(msg).toContain('does not match its content');
});

test('simulate_change answers in words and data, without touching Jira', async () => {
  const { d, calls } = setup();
  const t = await ins.simulateChange(d, { issueKey: 'CR-1', edits: 'asil SG-1 D' });
  expect(t).toMatch(/^Simulation for CR-1 \(nothing was changed in Jira\)/);
  expect(t).toContain('ASIL: C → D.');
  expect(JSON.parse(t.split('\nData: ')[1]).asil).toEqual({ before: 'C', after: 'D', direction: 'up' });
  expect(calls).toEqual([]);
});

test('explain_approval names decisions by ref and says when a history could not be read', async () => {
  const { d } = setup();
  await approveCR1(d);
  d.changelog = async (k) => { if (k === 'SW-1') throw new Error('403'); return []; };
  const t = await ins.explainApproval(d, { issueKey: 'CR-1' });
  expect(t).toContain('D-1: conflict by Lena Fischer');
  expect(t).toContain('Jira history could not be read for SW-1');
  expect(t).not.toContain('no edits to the approved items');
});
