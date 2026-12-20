// What the gate meter draws: one segment per condition gate() checks, read from the same fields.
// Display only. The Approve button still asks gate() itself; test/panel-conditions.test.ts keeps the two in step.
import type { PanelData } from '../../../src/panel/view';
import { requiredRoles } from '../../../src/panel/view';

export interface Condition { id: 'signoffs' | 'decisions' | 'evidence' | 'trace'; label: string; value: string; met: boolean; target: string }

export function conditions(d: PanelData): Condition[] {
  const r = d.result;
  const roles = requiredRoles(d);
  const signed = roles.filter((role) => d.signatures.some((s) => s.role === role)).length;
  const reviewed = r.decisions.filter((x) => d.verdicts[x.id]).length;
  const ev = r.evidence ?? {};
  const failed = r.reverify.filter((t) => ev[t.key]?.state === 'FAILED').length;
  const unread = r.reverify.filter((t) => ev[t.key]?.state === 'UNAVAILABLE').length;
  const badEv = failed + unread;
  const badTrace = new Set(r.gaps.filter((g) => g.type === 'unverified' || g.type === 'unresolved' || g.type === 'structure').map((g) => g.key)).size;
  return [
    { id: 'signoffs', label: 'Sign-offs', target: 'sec-signoffs',
      value: d.roleMap === null ? 'no roles mapped' : `${signed} of ${roles.length}`, met: d.roleMap !== null && signed === roles.length },
    { id: 'decisions', label: 'Decisions', target: 'sec-decisions',
      value: !d.decisionsReadable ? 'unreadable' : r.decisions.length ? `${reviewed} of ${r.decisions.length} marked` : 'none linked',
      met: d.decisionsReadable && reviewed === r.decisions.length },
    { id: 'evidence', label: 'Test evidence', target: 'sec-tests',
      value: badEv ? [failed && `${failed} failed`, unread && `${unread} unreadable`].filter(Boolean).join(', ') : r.reverify.length ? 'no failures' : 'no tests below', met: badEv === 0 },
    { id: 'trace', label: 'Traceability', target: 'sec-gaps',
      value: badTrace ? `${badTrace} item${badTrace === 1 ? '' : 's'} to fix` : 'complete', met: badTrace === 0 },
  ];
}
