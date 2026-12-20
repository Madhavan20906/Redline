// What the "Redline Reviewer" agent does for one invocation: run the same engine as the panel, post the
// review on assignment, and answer with a short summary. Never signs, approves or says "safe".
import { analyze } from '../engine/walk';
import { ROLE_LABEL } from '../engine/signoffs';
import { JiraGraph } from '../graph/jira';
import type { AtlassianClient } from '../graph/http';
import { PanelData, requiredRoles } from '../panel/view';
import { reviewComment } from '../report/comment';
import { asilLabel, headline, list } from '../report/text';
import type { Invocation } from './a2a';

export interface ReviewWriter { comment(key: string, adf: unknown): Promise<void>; addLabel(key: string, label: string): Promise<void> }
export interface ReviewIo { client: AtlassianClient; writer: ReviewWriter; site?: string; timeoutMs?: number }

/** Invocations where someone handed the work item to the agent: post the review there. */
const WRITES = new Set(['ISSUE_ASSIGNMENT', 'ISSUE_MANUAL_TRIGGER', 'ISSUE_WORKFLOW_ASSIGNMENT']);
const KEY = /\b[A-Z][A-Z0-9_]+-\d+\b/;
const SIGN_HERE = 'Sign in the Redline panel on this work item. Redline can\'t sign or approve for anyone.';

async function run(inv: Invocation, io: ReviewIo): Promise<string> {
  const key = inv.issueKey ?? KEY.exec(inv.text)?.[0];
  if (!key) return 'Which work item should I review? Assign it to me, or give its key, like BS-17.';
  const graph = new JiraGraph(io.client, io.site);
  const result = await analyze(graph, { changeKey: key });
  if (result.relevance === 'not-in-safety-case') return `${key} isn't linked to any safety item. Redline can't judge it.`;

  const panel: PanelData = {
    issueKey: key, me: { accountId: 'redline', name: 'Redline' },
    onboarding: { show: false, sampleLoaded: false, reviewSent: false },
    result, signatures: [], verdicts: {}, source: 'jira', decisionsReadable: !graph.decisionsFailed, statelessSignoffs: true,
  };
  const lines = [
    `${asilLabel(result.highestAsil)}. ${headline(panel)}.`,
    result.reverify.length ? `Re-run ${list(result.reverify.map((t) => t.key))}.` : 'No test sits below the changed items.',
    `Sign-offs needed from ${list(requiredRoles(panel).map((r) => ROLE_LABEL[r].toLowerCase()))}.`,
  ];
  if (!panel.decisionsReadable) lines.push('Decisions were not checked from the agent: open the Redline panel. Approval stays blocked until they are.');
  else if (result.decisions.length) lines.push(`May conflict with ${list(result.decisions.map((d) => d.title.split(' ')[0]))}: a person confirms in the panel.`);

  if (inv.invocationType && WRITES.has(inv.invocationType)) {
    const mentions = result.start.filter((n) => n.ownerId).map((n) => ({ accountId: n.ownerId!, name: n.owner ?? 'owner' }))
      .filter((m, i, a) => a.findIndex((x) => x.accountId === m.accountId) === i);
    await io.writer.comment(key, reviewComment({ data: panel, mentions }));
    await io.writer.addLabel(key, 'impact-review');
    lines.push(`Posted the Redline review as a comment on ${key}.`);
  }
  return [...lines, SIGN_HERE].join('\n');
}

/** Same answer as run(), or an honest "took too long" inside the 55 s A2A window. Never a half result. */
export async function reviewForAgent(inv: Invocation, io: ReviewIo): Promise<string> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<string>((resolve) => {
    timer = setTimeout(() => resolve(`The review took too long. Open the Redline panel on ${inv.issueKey ?? 'the work item'}.`), io.timeoutMs ?? 40_000);
  });
  try {
    return await Promise.race([run(inv, io), late]);
  } catch (e) {
    const status = (e as { status?: number }).status;
    if (status === 401 || status === 403) return 'Redline was refused access to this work item. Check the app can see the project, then assign it again.';
    return `Redline could not finish the review: ${e instanceof Error ? e.message.slice(0, 200) : String(e)}`;
  } finally {
    clearTimeout(timer);
  }
}
