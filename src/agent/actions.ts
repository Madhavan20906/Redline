// Rovo actions (and, later, MCP tools). Each returns plain text the agent relays.
// The engine decides; these only read it out. None of them signs or approves for anyone.
import { findGaps, RedlineError } from '../engine/walk';
import { buildPanel, sendReview } from '../service';
import type { Deps } from '../service';
import { gate, signoffRows } from '../panel/view';
import { list, plainText } from '../report/text';

const ISSUE = /^[A-Z][A-Z0-9_]+-\d+$/;
const PROJECT = /^[A-Z][A-Z0-9_]+$/;
const PEOPLE_SIGN = 'Each person signs and approves in the Redline panel on the work item. Redline and Rovo can\'t sign or approve for anyone.';

/** Inputs come from an LLM, so they are validated here. Rovo adds context.jira when chatting on a work item. */
export interface ActionPayload {
  issueKey?: unknown;
  projectKey?: unknown;
  context?: { jira?: { issueKey?: unknown; projectKey?: unknown; url?: unknown } };
}

const clean = (v: unknown) => (typeof v === 'string' ? v.trim().toUpperCase() : '');

export function issueKeyOf(p: ActionPayload): string {
  const fromUrl = /\/browse\/([A-Z][A-Z0-9_]+-\d+)/i.exec(String(p.context?.jira?.url ?? ''))?.[1];
  const key = [clean(p.issueKey), clean(p.context?.jira?.issueKey), clean(fromUrl)].find((k) => ISSUE.test(k));
  if (!key) throw new RedlineError('bad-input', 'Which work item? Give its key, like KAN-16.');
  return key;
}

export function projectKeyOf(p: ActionPayload): string {
  const fromIssue = (() => { try { return issueKeyOf(p).split('-')[0]; } catch { return ''; } })();
  const key = [clean(p.projectKey), clean(p.context?.jira?.projectKey), fromIssue].find((k) => PROJECT.test(k));
  if (!key) throw new RedlineError('bad-input', 'Which project? Give its key, like KAN.');
  return key;
}

export async function analyzeImpact(d: Deps, p: ActionPayload): Promise<string> {
  const key = issueKeyOf(p);
  return `Work item ${key}.\n${plainText(await buildPanel(d, key))}`;
}

export async function requiredSignoffs(d: Deps, p: ActionPayload): Promise<string> {
  const key = issueKeyOf(p);
  const panel = await buildPanel(d, key);
  if (panel.result.relevance === 'not-in-safety-case') return `${key} is not in the safety case, so Redline asks for no sign-offs. It can't judge this change.`;
  const rows = signoffRows(panel).map((r) => {
    const who = r.assignee ? `${r.detail}: ${r.assignee}` : r.detail;
    return `- ${r.label} (${who}): ${r.signed ? `signed by ${r.signed.by}` : 'not signed yet'}`;
  });
  const g = gate(panel);
  const status = panel.approval ? `Approved by ${panel.approval.by}.`
    : g.canApprove ? 'Everything is recorded. Ready for someone to approve in the panel.'
      : `Approval is blocked. ${g.reasons.join(' ')}`;
  return [`Sign-offs for ${key}:`, ...rows, status, PEOPLE_SIGN].join('\n');
}

export async function findSafetyGaps(d: Deps, p: ActionPayload): Promise<string> {
  const project = projectKeyOf(p);
  if (!d.graph.projectNodes) throw new RedlineError('bad-input', 'Project-wide gap checks need the Jira source.');
  const nodes = await d.graph.projectNodes(project);
  if (!nodes.length) return `Project ${project} has no safety-case items (work items labelled safety-goal, safety-fsr and so on). Load the sample from the Redline panel, or label your items.`;
  const { gaps, checked, truncated } = await findGaps(d.graph, nodes);
  const noGoal = gaps.filter((g) => g.type === 'no-goal').map((g) => g.key!);
  const noTest = gaps.filter((g) => g.type === 'unverified').map((g) => g.key!);
  const out = [`Checked ${checked} requirements in project ${project}.`];
  if (!gaps.length) out.push('No gaps: every requirement traces to a safety goal and has a test.');
  if (noGoal.length) out.push(`No path to any safety goal (manual review required): ${list(noGoal)}.`);
  if (noTest.length) out.push(`No test beneath (unverified): ${list(noTest)}.`);
  if (truncated) out.push('Note: the check hit the 500-item limit, so results may be incomplete.');
  return out.join('\n');
}

export async function publishImpactReport(d: Deps, p: ActionPayload): Promise<string> {
  const key = issueKeyOf(p);
  const panel = await sendReview(d, key);
  const url = panel.review?.reportUrl;
  return [`Posted the Redline review comment on ${key}${url ? ` and published the impact report: ${url}` : ''}.`, plainText(panel), PEOPLE_SIGN].join('\n');
}
