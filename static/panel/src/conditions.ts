// What the gate meter draws: one segment per condition gate() checks, read from the same fields.
// Display only. The Approve button still asks gate() itself; test/panel-conditions.test.ts keeps the two in step.
import type { PanelData } from '../../../src/panel/view';
import { openTests, requiredRoles } from '../../../src/panel/view';
import { testState, unproven } from '../../../src/engine/evidence';

/** pending: waiting on people. bad: the evidence or the data is broken. warn: met, but with something a reader must notice. */
export type SegState = 'met' | 'warn' | 'pending' | 'bad';
export interface Condition {
  id: 'signoffs' | 'decisions' | 'evidence' | 'trace'; label: string; value: string; met: boolean; state: SegState; target: string;
  ticks?: { done: number; total: number };   // people-paced conditions fill one tick per signature or verdict
}

export function conditions(d: PanelData): Condition[] {
  const r = d.result;
  const roles = requiredRoles(d);
  const signed = roles.filter((role) => d.signatures.some((s) => s.role === role)).length;
  const reviewed = r.decisions.filter((x) => d.verdicts[x.id]).length;
  const failed = r.reverify.filter((t) => testState(t, r.evidence).state === 'FAILED').length;
  const unread = r.reverify.filter((t) => testState(t, r.evidence).state === 'UNAVAILABLE').length;
  const badEv = failed + unread;
  const weak = unproven(r.reverify, r.evidence).length, open = openTests(d).length;
  const noGoal = r.gaps.some((g) => g.type === 'no-goal');
  const conflicts = r.decisions.filter((x) => d.verdicts[x.id]?.verdict === 'conflict').length;
  const badTrace = new Set(r.gaps.filter((g) => g.type === 'unverified' || g.type === 'unresolved' || g.type === 'structure').map((g) => g.key)).size;
  const signMet = d.roleMap !== null && signed === roles.length;
  const decMet = d.decisionsReadable && reviewed === r.decisions.length;
  return [
    { id: 'signoffs', label: 'Sign-offs', target: 'sec-signoffs', met: signMet,
      state: signMet ? 'met' : d.roleMap === null ? 'bad' : 'pending', ticks: d.roleMap === null ? undefined : { done: signed, total: roles.length },
      value: d.roleMap === null ? 'no roles mapped' : `${signed} of ${roles.length}` },
    { id: 'decisions', label: 'Decisions', target: 'sec-decisions', met: decMet,
      state: !d.decisionsReadable ? 'bad' : !decMet ? 'pending' : conflicts ? 'warn' : 'met',
      ticks: d.decisionsReadable && r.decisions.length ? { done: reviewed, total: r.decisions.length } : undefined,
      value: !d.decisionsReadable ? 'unreadable' : !r.decisions.length ? 'none linked' : !decMet ? `${reviewed} of ${r.decisions.length} marked`
        : conflicts ? `${conflicts} conflict${conflicts === 1 ? '' : 's'} confirmed` : 'no conflicts' },
    { id: 'evidence', label: 'Test evidence', target: 'sec-tests', met: !badEv && !open, state: badEv ? 'bad' : open ? 'pending' : weak ? 'warn' : 'met',
      value: badEv ? [failed && `${failed} failed`, unread && `${unread} unreadable`].filter(Boolean).join(', ') : open ? `${open} not current` : weak ? `${weak} to re-run` : r.reverify.length ? 'all passed' : 'no tests below' },
    { id: 'trace', label: 'Traceability', target: 'sec-gaps', met: badTrace === 0, state: badTrace ? 'bad' : noGoal ? 'warn' : 'met',
      value: badTrace ? `${badTrace} item${badTrace === 1 ? '' : 's'} to fix` : noGoal ? 'no safety goal' : 'complete' },
  ];
}
