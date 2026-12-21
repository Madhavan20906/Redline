// The Confluence impact report: a printable audit record in storage format (XHTML).
import { Asil } from '../engine/model';
import { ROLE_LABEL } from '../engine/signoffs';
import { testState } from '../engine/evidence';
import { gate, impactTree, PanelData, signoffRows } from '../panel/view';
import { asilLabel, caveats, decisionRef } from './text';

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const COLOUR: Record<Asil | 'unknown', string> = { QM: 'Grey', A: 'Blue', B: 'Yellow', C: 'Red', D: 'Red', unknown: 'Yellow' };
const status = (title: string, colour: string) =>
  `<ac:structured-macro ac:name="status"><ac:parameter ac:name="colour">${colour}</ac:parameter><ac:parameter ac:name="title">${esc(title)}</ac:parameter></ac:structured-macro>`;
const fmt = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }) + ' UTC';
const row = (...cells: string[]) => `<tr>${cells.map((c) => `<td>${c}</td>`).join('')}</tr>`;
const head = (...cells: string[]) => `<tr>${cells.map((c) => `<th>${esc(c)}</th>`).join('')}</tr>`;
const table = (h: string, rows: string[]) => `<table><tbody>${h}${rows.join('')}</tbody></table>`;

export interface ReportInput {
  data: PanelData;
  changeSummary: string;
  issueUrl?: (key: string) => string;
  version: number;
  generatedAt: string;
  sampleData?: boolean;
}

export function reportTitle(key: string, summary: string) {
  return `Impact report — ${key}: ${summary}`;
}

export function reportBody({ data: d, changeSummary, issueUrl, version, generatedAt, sampleData }: ReportInput): string {
  const r = d.result;
  const g = gate(d);
  const key = (k: string) => issueUrl ? `<a href="${esc(issueUrl(k))}">${esc(k)}</a>` : esc(k);
  const state = d.approval ? status('Approved', 'Green') : g.canApprove ? status('Ready to approve', 'Green') : status('Blocked', 'Red');
  const out: string[] = [];

  const intro = r.relevance === 'not-in-safety-case'
    ? `${esc(d.issueKey)} is not in the safety case. Redline found no path from it to a safety requirement.`
    : r.goals.length
      ? `This change reaches safety goal${r.goals.length > 1 ? 's' : ''} ${r.goals.map((x) => esc(`${x.key} (${asilLabel(x.asil)})`)).join(', ')}.`
      : 'This change has no path to any safety goal. Its safety relevance is unknown and needs manual review.';
  out.push(`<p>${intro}${d.approval ? ` Approved by ${esc(d.approval.by)} on ${esc(fmt(d.approval.at))}.` : ''}</p>`);

  out.push(table('', [
    `<tr><th>Change</th><td>${key(d.issueKey)} · ${esc(changeSummary)}</td></tr>`,
    `<tr><th>Highest ASIL</th><td>${status(asilLabel(r.highestAsil), COLOUR[r.highestAsil ?? 'unknown'])}</td></tr>`,
    `<tr><th>Status</th><td>${state}${!d.approval && !g.canApprove ? ` ${esc(g.reasons.join(' '))}` : ''}</td></tr>`,
    `<tr><th>Analysed</th><td>${esc(fmt(r.computedAt))} · deterministic graph walk · ${r.visitedCount} items visited · source: ${d.source === 'teamwork-graph' ? 'Teamwork Graph' : 'Jira links and Confluence search'}</td></tr>`,
    ...(sampleData ? ['<tr><th>Data</th><td>Invented sample data for the Redline demo</td></tr>'] : []),
  ]));
  for (const c of caveats(d)) out.push(`<p><strong>Note.</strong> ${esc(c)}</p>`);

  out.push('<h2>Affected</h2>');
  const tree = impactTree(r);
  out.push(tree.length ? table(head('Item', 'Summary', 'Level'), tree.map((t) => row(
    key(t.node.key),
    `${t.changed ? '<strong>' : ''}${esc(t.node.summary)}${t.changed ? '</strong> (changed)' : ''}${t.node.files?.length ? `<br/><code>${t.node.files.map(esc).join('</code>, <code>')}</code>` : ''}`,
    t.node.kind === 'goal' ? status(asilLabel(t.node.asil), COLOUR[t.node.asil ?? 'unknown']) : esc(KIND_LABEL[t.node.kind]),
  ))) : '<p>Nothing above or below the changed items.</p>');

  out.push('<h2>Decisions</h2>');
  out.push(!d.decisionsReadable ? '<p>Could not be checked: Redline cannot read the decision pages. Approval stays blocked.</p>'
    : r.decisions.length ? table(head('Page', 'Priority', 'Decision', 'Outcome'), r.decisions.map((x) => {
      const v = d.verdicts[x.id];
      return row(x.url ? `<a href="${esc(x.url)}">${esc(decisionRef(x.title))}</a>` : esc(decisionRef(x.title)),
        esc(x.priority ? `${x.priority[0].toUpperCase()}${x.priority.slice(1)}${x.reason ? `: ${x.reason}` : ''}` : 'Not classified'),
        x.excerpt ? `“${esc(x.excerpt)}”` : esc(x.title),
        v ? esc(`${v.verdict === 'conflict' ? 'Conflict confirmed' : 'Not a conflict'} by ${v.by}, ${fmt(v.at)}`) : 'May conflict (suggestion, not yet reviewed)');
    })) : '<p>No decision page is linked to the affected items.</p>');
  if (r.history?.length) out.push(`<p>History (superseded, not conflicts): ${r.history.map((x) => x.url ? `<a href="${esc(x.url)}">${esc(decisionRef(x.title))}</a>` : esc(decisionRef(x.title))).join(', ')}.</p>`);

  out.push('<h2>Tests</h2>');
  out.push(r.reverify.length ? table(head('Test', 'Name', 'Last result'), r.reverify.map((t) => row(key(t.key), esc(t.summary), esc(`${testState(t, r.evidence).state}: ${testState(t, r.evidence).detail}${d.accepted?.[t.key] ? ` ${d.accepted[t.key].by} accepted on ${fmt(d.accepted[t.key].at)} that it is re-run before release.` : ''}`))))
    : '<p>No test sits below the changed items.</p>');

  out.push('<h2>Sign-offs</h2>');
  out.push(r.relevance === 'not-in-safety-case' ? '<p>None: not in the safety case.</p>'
    : table(head('Role', 'Requirement', 'Signed'), signoffRows(d).map((s) => row(
      esc(ROLE_LABEL[s.role]), esc(s.detail), s.signed ? esc(`${s.signed.by}, ${fmt(s.signed.at)}`) : status('Waiting', 'Yellow')))));

  out.push('<h2>Gaps</h2>');
  out.push(r.gaps.length ? `<ul>${r.gaps.map((x) => `<li>${esc(x.message)}</li>`).join('')}</ul>` : '<p>None. Every affected item traces to a safety goal and has a test.</p>');

  out.push(`<hr/><p><em>Generated by Redline from the linked work items and pages. The graph walk decides what is affected; "may conflict" labels are suggestions confirmed by people. No agent or app can sign off. Report v${version} · ${esc(fmt(generatedAt))}.</em></p>`);
  return out.join('\n');
}

const KIND_LABEL = { hazard: 'Hazard', goal: 'Safety goal', fsr: 'Functional safety req.', tsr: 'Technical safety req.', swreq: 'Software req.', hwreq: 'Hardware req.', test: 'Test', change: 'Change' } as const;
