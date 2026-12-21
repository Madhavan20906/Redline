// One vocabulary for every surface: comment, Confluence report, Rovo answers, MCP output.
// Section order everywhere: Affected → Decisions → Tests → Sign-offs → Gaps. Never says "safe".
import { Asil, ImpactResult, LEVEL, SafetyNode } from '../engine/model';
import { ROLE_LABEL } from '../engine/signoffs';
import { gate, PanelData, requiredRoles } from '../panel/view';

export const SECTION_ORDER = ['Affected', 'Decisions', 'Tests', 'Sign-offs', 'Gaps'] as const;

export const asilLabel = (a?: Asil) => (a ? (a === 'QM' ? 'QM' : `ASIL ${a}`) : 'ASIL unknown');

const monthYear = (iso?: string) => iso ? new Date(iso).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }) : '';
export const decisionRef = (title: string) => title.split(' ')[0];
export function list(xs: string[]) {
  return xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
}

/** Start items first, then upward by level: "TSR-1 → FSR-1 → safety goal SG-1 (ASIL C) → hazard H-1". */
export function affectedChain(r: ImpactResult): string {
  const start = new Set(r.start.map((n) => n.key));
  const above = [...r.affected.filter((n) => !start.has(n.key)), ...r.goals, ...r.hazards]
    .filter((n) => LEVEL[n.kind] < Math.max(...r.start.map((s) => LEVEL[s.kind]), 0))
    .sort((a, b) => LEVEL[b.kind] - LEVEL[a.kind] || a.key.localeCompare(b.key, 'en', { numeric: true }));
  const label = (n: SafetyNode) => n.kind === 'goal' ? `safety goal ${n.key} (${asilLabel(n.asil)})` : n.kind === 'hazard' ? `hazard ${n.key}` : n.key;
  return [r.start.map((n) => n.key).join(' + '), ...above.map(label)].filter(Boolean).join(' → ');
}

export function codeFiles(r: ImpactResult): string[] {
  return [...new Set([...r.start, ...r.affected].flatMap((n) => n.files ?? []))];
}

export interface Line { title: (typeof SECTION_ORDER)[number]; text: string }

/** The five sections as plain sentences. Rovo, MCP and the comment all read from here. */
export function sections(d: PanelData): Line[] {
  const r = d.result;
  if (r.relevance === 'not-in-safety-case') {
    const what = r.input.filePath ?? d.issueKey;
    return [{ title: 'Affected', text: `${what} is not in the safety case: no safety requirement lists or links it. Redline can't judge this change.` }];
  }
  const files = codeFiles(r);
  const g = gate(d);
  const out: Line[] = [];
  out.push({ title: 'Affected', text: r.goals.length
    ? `${affectedChain(r)}.${files.length ? ` Code: ${files.join(', ')}.` : ''}`
    : `${list(r.start.map((n) => n.key))} ${r.start.length === 1 ? 'has' : 'have'} no path to any safety goal, so safety relevance is unknown. Manual review required.${files.length ? ` Code: ${files.join(', ')}.` : ''}` });
  out.push({ title: 'Decisions', text: !d.decisionsReadable
    ? 'Could not be checked: Redline cannot read the decision pages. Approval stays blocked.'
    : r.decisions.length
      ? r.decisions.map((x) => {
        const v = d.verdicts[x.id];
        const status = v ? (v.verdict === 'conflict' ? `conflict confirmed by ${v.by}` : `marked not a conflict by ${v.by}`) : 'suggestion, please confirm';
        const lead = x.priority === 'high' ? 'Conflicts with' : 'May conflict with';
        return `${lead} ${decisionRef(x.title)}${x.date ? ` (${monthYear(x.date)})` : ''}${x.priority ? `, ${x.priority} priority` : ''}${x.excerpt ? `: "${x.excerpt}"` : ''}${x.reason ? ` ${x.reason}` : ''} (${status}).`;
      }).join(' ') + (r.history?.length ? ` History, not conflicts: ${r.history.map((x) => `${decisionRef(x.title)} (superseded)`).join(', ')}.` : '')
      : 'No decision page is linked to the affected items.' });
  out.push({ title: 'Tests', text: r.reverify.length ? `Re-run ${list(r.reverify.map((t) => t.key))}.` : 'No test sits below the changed items.' });
  const roles = requiredRoles(d);
  const signed = d.signatures.map((s) => `${ROLE_LABEL[s.role].toLowerCase()} (${s.by})`);
  out.push({ title: 'Sign-offs', text: d.statelessSignoffs
    ? `Needed from ${list(roles.map((x) => ROLE_LABEL[x].toLowerCase()))}. The Redline panel shows who has signed and whether it is approved.`
    : d.approval
    ? `All ${roles.length} signed. Approved by ${d.approval.by}.`
    : `Needed from ${list(roles.map((x) => ROLE_LABEL[x].toLowerCase()))}.${signed.length ? ` Signed so far: ${list(signed)}.` : ''}${g.missingRoles.length ? '' : ' All signed.'}` });
  out.push({ title: 'Gaps', text: r.gaps.length ? r.gaps.map((x) => x.message).join(' ') : 'None. Every affected item traces to a safety goal and has a test.' });
  return out;
}

/** One-line verdict used as the comment title and the agents' first sentence. */
export function headline(d: PanelData): string {
  const r = d.result;
  if (r.relevance === 'not-in-safety-case') return 'Not in the safety case';
  if (d.approval) return `Impact review: approved by ${d.approval.by}`;
  const g = gate(d);
  if (g.canApprove) return 'Impact review: ready to approve, all sign-offs recorded';
  if (r.relevance === 'unknown') return 'Impact review: safety relevance unknown, manual review required';
  if (d.statelessSignoffs) return `Impact review: approval needs ${requiredRoles(d).length} sign-offs in the Redline panel`;
  const left = g.missingRoles.length, all = requiredRoles(d).length;
  if (!left) return `Impact review: approval blocked. ${g.reasons.join(' ').replace(/\.$/, '')}`;
  return `Impact review: approval blocked until ${left}${left < all ? ' more' : ''} sign-off${left === 1 ? '' : 's'}`;
}

/** Notes that must travel with the result wherever it is shown. */
export function caveats(d: PanelData): string[] {
  const out: string[] = [];
  if (d.result.truncated) out.push('The walk hit the 500-item limit, so results may be incomplete. A safety manager must sign off.');
  if (d.sourceNote) out.push(d.sourceNote);
  return out;
}

/** Plain text for Rovo actions and MCP tools. */
export function plainText(d: PanelData): string {
  const r = d.result;
  const head = r.relevance === 'not-in-safety-case' ? headline(d) : `${asilLabel(r.highestAsil)}. ${headline(d)}.`;
  return [head, ...sections(d).map((s) => `${s.title}: ${s.text}`), ...caveats(d).map((c) => `Note: ${c}`)].join('\n');
}
