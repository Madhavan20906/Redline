// Dev-only harness: the real engine on the invented sample, no Forge. ?state= picks a scenario, ?theme=dark.
import { analyze } from '../../../../src/engine/walk';
import { parseEdits, simulate } from '../../../../src/engine/simulate';
import { MemoryGraph } from '../../../../src/engine/memory';
import { excerptFor } from '../../../../src/engine/decisions';
import { SAMPLE_DECISIONS, SAMPLE_ITEMS } from '../../../../src/seed/sample';
import { sampleDecision } from '../../../../src/seed/content';
import { parseProposals } from '../../../../src/engine/conflicts';
import type { PanelData } from '../../../../src/panel/view';
import type { Api } from '../api';
import { parseAlm, parseJUnit, resolveEvidence } from '../../../../src/engine/evidence';
import junit from '../../../../sample-repo/evidence/ci/junit.xml?raw';
import alm from '../../../../sample-repo/evidence/alm/export.json?raw';

const OWNERS: Record<string, string> = { 'TSR-1': 'Arjun Mehta', 'TSR-2': 'Priya Nair', 'SW-3': 'Sam Okafor' };

function graph() {
  return new MemoryGraph(
    SAMPLE_ITEMS.map((i) => ({
      key: i.ref, kind: i.kind, summary: i.summary, asil: i.asil, files: i.files, owner: OWNERS[i.ref], proposals: i.kind === 'change' ? parseProposals(i.details) : undefined,
      lastResult: i.details?.startsWith('Last result') ? 'Passed 2 Dec' : undefined, url: `#${i.ref}`,
    })),
    SAMPLE_ITEMS.flatMap((i) => i.links.map((l) => [i.ref, l] as [string, string])),
    SAMPLE_DECISIONS.map((d) => ({ ...sampleDecision(d), url: '#', excerpt: excerptFor(`Decision: ${d.decision}`) })),
  );
}

const delay = <T>(v: T, ms = 350) => new Promise<T>((r) => setTimeout(() => r(v), ms));

export function mockApi(): Api {
  const q = new URLSearchParams(location.search);
  const state = q.get('state') ?? 'impact';
  const now = '2026-12-18T09:02:00Z';
  let data: PanelData;

  async function build(): Promise<PanelData> {
    if (state === 'error') throw new Error('Jira returned 403 for /rest/api/3/issue/CR-1: Redline needs the read:jira-work permission.');
    if (state === 'loading') return new Promise(() => {});
    const key = state === 'gap' ? 'CR-2' : 'CR-1';
    const input = state === 'not-in-case' ? { filePath: 'src/ui/theme.c' } : { changeKey: key };
    const result = await analyze(graph(), input, { now: () => new Date(now) });
    if (state === 'limit') result.truncated = true;
    if (state === 'schema') result.gaps.push(
      { type: 'unresolved', key: 'TSR-1', message: 'TSR-1: property says tsr, labels say fsr. Fix one; the property was used.' },
      { type: 'structure', key: 'SW-1', message: 'SW-1 (A) + SW-4 (A) is not a valid decomposition of ASIL C.' });
    if (state !== 'no-evidence') result.evidence = resolveEvidence(result.reverify, state === 'evidence-down'
      ? [{ name: 'CI (JUnit)', kind: 'junit', error: 'CI (JUnit): HTTP 404' }]
      : [{ name: 'CI (JUnit)', kind: 'junit', records: parseJUnit(junit, 'CI (JUnit)') }, { name: 'ALM export', kind: 'alm', records: parseAlm(JSON.parse(alm), 'ALM export') }],
      new Date(now), 365);
    const d: PanelData = {
      issueKey: state === 'not-in-case' ? 'BMS-41' : key,
      me: { accountId: 'me', name: 'Lena Fischer' },
      onboarding: { show: state === 'first-run', sampleLoaded: state !== 'first-run-empty', sampleChangeKey: 'CR-1', reviewSent: false },
      result,
      signatures: state === 'impact' ? [{ role: 'owner', by: 'Arjun Mehta', at: '2026-12-18T09:10:00Z' }] : [],
      verdicts: {},
      source: state === 'limit' ? 'jira' : 'teamwork-graph',
      sourceNote: state === 'limit' ? 'The Teamwork Graph didn\'t answer, so Redline read Jira links and searched Confluence instead. Same rules, same result.' : undefined,
      decisionsReadable: state !== 'partial',
      ...(state === 'ready' || state === 'approved' || state === 'patch-approved' ? { accepted: { 'T-2': { by: 'Lena Fischer', at: '2026-12-18T09:40:00Z' } } } : {}),
      ...(state === 'patch' || state === 'patch-approved' ? { proposal: { hash: '3f9a1c0be27d5e4f8a1b2c3d4e5f60718293a4b5c6d7e8f90123456789abcdef', files: ['src/charge/cutoff.c'], by: 'Redline (coding agent)', at: '2026-12-19T09:12:00Z',
        changed: ['file src/charge/cutoff.c', '@@', '  #include "cutoff.h"', '  ', '- #define CUTOFF_MV        4200u  /* TSR-1: 4.20 V ±10 mV. See decision D-1 before changing. */', '+ #define CUTOFF_MV        4250u  /* TSR-1: 4.20 V ±10 mV. See decision D-1 before changing. */', '  #define CUTOFF_DEADLINE  100u   /* ms */', 'created docs/cutoff-note.md', 'new file mode 100644', '@@ -0 +1 @@', '+ Cutoff raised, see CR-1.'] } } : {}),
      graphEvidence: state === 'no-evidence' ? undefined : { connections: 1, checked: 4, records: [
        { id: 'EV-HIL-0412', title: 'HIL run 0412: charge cutoff at 4.20 V, 200 cycles', covers: ['SW-1', 'T-1'], labels: ['verification-record', 'passed'], connectionId: 'c1', url: '#' },
        { id: 'EV-DS-CELL-07', title: 'Cell datasheet extract: maximum charge voltage 4.25 V', covers: ['SW-1'], labels: ['supplier-evidence', 'reference'], connectionId: 'c1', url: '#' },
      ] },
      review: state === 'impact' || state === 'ready' || state === 'approved' ? { at: now, reportUrl: '#report' } : undefined,
    };
    if (state === 'ready' || state === 'approved' || state === 'patch-approved') {
      d.signatures = [
        { role: 'owner', by: 'Arjun Mehta', at: '2026-12-18T09:10:00Z' },
        { role: 'safety-engineer', by: 'Lena Fischer', at: '2026-12-18T09:36:00Z' },
        { role: 'safety-manager', by: 'Tomás Ruiz', at: '2026-12-18T09:51:00Z' },
      ];
      d.verdicts = { 'D-1': { verdict: 'conflict', by: 'Lena Fischer', at: '2026-12-18T09:35:00Z' } };
    }
    if (state === 'approved') d.approval = { by: 'Tomás Ruiz', at: '2026-12-18T09:54:00Z' };
    if (state === 'patch-approved') d.approval = { by: 'Tomás Ruiz', at: '2026-12-18T09:54:00Z', patch: '3f9a1c0be27d5e4f8a1b2c3d4e5f60718293a4b5c6d7e8f90123456789abcdef' };
    d.policy = { id: 'redline-default', version: 3, name: 'Redline default (example)', separateRoles: true, independent: ['safety-engineer', 'safety-manager'] };
    d.roleMap = state === 'no-roles' ? null : { version: 3, by: 'Ada Admin', at: now };
    d.assessment = { id: '9f2c41d07ab3e815' } as PanelData['assessment'];
    if (state === 'invalidated') d.invalidated = { signatures: 1, approval: false, changes: ['New tests to re-run: T-9.'], voided: [{ role: 'safety-engineer', by: 'Priya Nair', at: '2026-12-17T16:20:00Z' }] };
    if (state === 'approved') d.warning = 'The approval is recorded, but the comment was not posted.';
    if (state === 'patch' || state === 'patch-approved') d.firewall = [
      { at: '2026-12-19T09:11:00Z', tool: 'check_patch', decision: 'BLOCK', verdict: 'CHANGE_REQUEST_REQUIRED', by: 'Redline (coding agent)' },
      ...(state === 'patch-approved' ? [{ at: '2026-12-19T10:02:00Z', tool: 'check_patch', decision: 'ALLOW' as const, verdict: 'APPROVED_PATCH', by: 'Redline (coding agent)' }] : []) ];
    return d;
  }

  const stamp = () => new Date().toISOString();
  return {
    load: async () => (data = await delay(await build(), 600)),
    sign: async (role) => delay((data = { ...data, signatures: [...data.signatures, { role, by: data.me.name, at: stamp() }] })),
    verdict: async (id, verdict) => delay((data = { ...data, verdicts: { ...data.verdicts, [id]: { verdict, by: data.me.name, at: stamp() } } })),
    acceptTest: async (k) => delay((data = { ...data, accepted: { ...data.accepted, [k]: { by: data.me.name, at: stamp() } } })),
    approve: async () => delay((data = { ...data, approval: { by: data.me.name, at: stamp() } })),
    sendReview: async () => delay((data = { ...data, review: { at: stamp(), reportUrl: '#report' }, onboarding: { ...data.onboarding, reviewSent: true } }), 900),
    loadSample: async () => delay((data = { ...data, onboarding: { ...data.onboarding, sampleLoaded: true } }), 1200),
    dismissOnboarding: async () => delay((data = { ...data, onboarding: { ...data.onboarding, show: false } }), 50),
    simulate: async (edits) => { const { before: _b, after, ...rest } = await simulate(graph(), data.issueKey, parseEdits(edits)); return { ...rest, afterRelevance: after.relevance }; },
    openIssue: (key) => console.info('[dev] open issue', key),
    openUrl: (url) => console.info('[dev] open url', url),
  };
}
