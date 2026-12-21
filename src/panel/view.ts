// The panel's data contract: built by the resolver, rendered by static/panel. Pure, no Forge imports.
import { ImpactResult, LEVEL, Role, SafetyNode } from '../engine/model';
import { ROLE_LABEL, Signature } from '../engine/signoffs';
import { testState, unproven } from '../engine/evidence';

import type { Snapshot } from '../engine/assessment';

export interface Person { accountId: string; name: string }
export type Verdict = 'conflict' | 'no-conflict';

export interface PanelData {
  issueKey: string;
  me: Person;
  onboarding: { show: boolean; sampleLoaded: boolean; sampleChangeKey?: string; reviewSent: boolean };
  result: ImpactResult;
  signatures: Signature[];
  verdicts: Record<string, { verdict: Verdict; by: string; at: string }>;
  accepted?: Record<string, { by: string; at: string }>;   // tests whose missing or stale result someone accepted, to be re-run before release
  warning?: string;                 // the action worked, but something after it did not
  source: 'teamwork-graph' | 'jira';
  sourceNote?: string;              // e.g. why the Teamwork Graph was not used
  decisionsReadable: boolean;       // false: Confluence could not be read → approval blocked
  statelessSignoffs?: true;         // caller can't read stored sign-offs (Redline Reviewer): state needs, not status
  review?: { at: string; reportUrl?: string };
  approval?: { by: string; at: string; patch?: string };
  proposal?: { hash: string; files: string[]; changed: string[]; by: string; at: string };   // the exact diff people sign
  assessment?: Snapshot;            // what this result decided, with a stable id signatures are tied to
  policy?: { id: string; version: number; name: string; separateRoles: boolean; independent?: Role[] };
  roleMap?: { version: number; by: string; at: string; note?: string } | null;   // null: nobody is mapped, so nobody can sign
  invalidated?: { signatures: number; approval: boolean; changes: string[]; voided?: Signature[] };   // evidence changed since people signed; voided: who, for which role
  firewall?: { at: string; tool: string; decision: 'ALLOW' | 'BLOCK' | 'REQUIRE_HUMAN_REVIEW' | 'NOT_JUDGED'; verdict: string; by: string; via?: 'runner' }[];   // firewall answers for this change's diff, oldest first
  graphEvidence?: import('../connector/readback').GraphEvidenceResult;          // evidence read back from the Teamwork Graph
}

export interface SignoffRow { role: Role; label: string; detail: string; assignee?: string; signed?: Signature }

export function signoffRows(d: PanelData): SignoffRow[] {
  const startKeys = d.result.start.map((n) => n.key).join(', ');
  return requiredRoles(d).map((role) => ({
    role,
    label: ROLE_LABEL[role],
    assignee: role === 'owner' && d.result.owners.length ? d.result.owners.join(', ') : undefined,
    detail: role === 'owner'
      ? `Owner of ${startKeys}`
      : role === 'safety-manager' && d.result.truncated && !d.result.signoffs.includes(role)
        ? 'Required: the walk hit the 500-item limit'
        : `Any ${ROLE_LABEL[role].toLowerCase()}`,
    signed: d.signatures.find((s) => s.role === role),
  }));
}

/** Truncated results always need a safety manager, whatever the ASIL. */
export function requiredRoles(d: PanelData): Role[] {
  const roles = [...d.result.signoffs];
  if (d.result.truncated && !roles.includes('safety-manager')) roles.push('safety-manager');
  return roles;
}

/** Tests whose result is missing or out of date and that nobody has accepted yet. */
export const openTests = (d: PanelData): SafetyNode[] => unproven(d.result.reverify, d.result.evidence).filter((t) => !d.accepted?.[t.key]);

export interface Gate { canApprove: boolean; missingRoles: Role[]; reasons: string[] }

/** The approval gate. People approve; nothing here signs or approves on anyone's behalf. */
export function gate(d: PanelData): Gate {
  const signed = new Set(d.signatures.map((s) => s.role));
  const missingRoles = requiredRoles(d).filter((r) => !signed.has(r));
  const reasons: string[] = [];
  if (d.result.relevance === 'not-in-safety-case') reasons.push('This work item is not in the safety case.');
  const names = missingRoles.map((r) => ROLE_LABEL[r].toLowerCase());
  if (names.length) reasons.push(`Waiting for ${names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0]} sign-off.`);
  if (d.roleMap === null) reasons.push('No sign-off roles are mapped to Jira groups for this project. A Jira admin sets them in Apps → Redline settings.');
  if (!d.decisionsReadable) reasons.push('Past decisions could not be checked.');
  const unreviewed = d.result.decisions.filter((x) => !d.verdicts[x.id]);
  if (unreviewed.length) reasons.push(`Mark ${unreviewed.map((x) => x.title.split(' ')[0]).join(', ')} as a conflict or not.`);
  const inState = (s: string) => d.result.reverify.filter((t) => testState(t, d.result.evidence).state === s).map((t) => t.key);
  const failed = inState('FAILED'), unavailable = inState('UNAVAILABLE'), open = openTests(d).map((t) => t.key);
  if (failed.length) reasons.push(`Latest ${d.result.evidence ? 'external ' : ''}result failed for ${failed.join(', ')}.`);
  if (unavailable.length) reasons.push(`Test evidence for ${unavailable.join(', ')} could not be read, so Redline can't rule out a failure.`);
  if (open.length) reasons.push(`${open.join(', ')} ${open.length === 1 ? 'has' : 'have'} no passing result that counts. Re-run, or accept that ${open.length === 1 ? 'it is' : 'they are'} re-run before release.`);
  const untested = [...new Set(d.result.gaps.filter((g) => g.type === 'unverified').map((g) => g.key))];
  if (untested.length) reasons.push(`No test verifies ${untested.join(', ')}. Link a test (or add one) before approving.`);
  const bad = d.result.gaps.filter((g) => g.type === 'unresolved' || g.type === 'structure');
  if (bad.length) reasons.push(`Fix the safety-case data first: ${[...new Set(bad.map((g) => g.key))].join(', ')} ${bad.length === 1 ? 'has a problem' : 'have problems'} Redline won't guess around.`);
  if (d.approval) reasons.push('Already approved.');
  return { canApprove: reasons.length === 0, missingRoles, reasons };
}

export interface TreeRow { node: SafetyNode; depth: number; changed: boolean }

/** Hazard → goal → FSR → TSR → SW/HW, ordered by level then key; tests are listed separately. */
export function impactTree(r: ImpactResult): TreeRow[] {
  const startKeys = new Set(r.start.map((n) => n.key));
  const nodes = [...r.hazards, ...r.goals, ...r.affected]
    .filter((n, i, a) => a.findIndex((m) => m.key === n.key) === i);
  nodes.sort((a, b) => LEVEL[a.kind] - LEVEL[b.kind] || a.key.localeCompare(b.key, 'en', { numeric: true }));
  return nodes.map((node) => ({ node, depth: LEVEL[node.kind], changed: startKeys.has(node.key) }));
}
