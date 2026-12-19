// Panel actions, independent of Forge. index.ts wires real Jira/Confluence/KVS; tests wire fakes.
// The server re-checks every rule the panel shows: the UI is never trusted to enforce the gate.
import { analyze, RedlineError } from './engine/walk';
import { GraphSource, Role, SafetyNode } from './engine/model';
import { gate, PanelData, requiredRoles, Verdict } from './panel/view';
import { reviewComment } from './report/comment';
import { reportBody, reportTitle } from './report/confluence';
import { SAMPLE_DECISIONS, SAMPLE_ITEMS } from './seed/sample';
import { decisionStorage, sampleDescription, sampleLabels } from './seed/content';
import type { ReviewState, SampleState, store as realStore } from './store';
import type { Writer } from './atlassian';
import { compare, describe, snapshot } from './engine/assessment';
import { DEFAULT_POLICY, SAMPLE_POLICY, SafetyPolicy } from './engine/policy';

export interface Deps {
  graph: GraphSource & { decisionsFailed?: string; projectNodes?(projectKey: string): Promise<SafetyNode[]> };
  store: typeof realStore;
  writer: Pick<Writer, 'comment' | 'addLabel' | 'createIssue' | 'issueType' | 'issueTypeId' | 'link' | 'remoteLink' | 'space' | 'createPage' | 'updatePage' | 'labelPage'>;
  me: { accountId: string; name: string };
  site: string;                       // e.g. https://acme.atlassian.net
  source?: 'teamwork-graph' | 'jira';
  sourceNote?: string;
}

const ROLES: Role[] = ['owner', 'safety-engineer', 'safety-manager'];

/** The project's policy: saved, else the sample policy for the sample project, else the default. */
export async function policyFor(d: Deps, projectKey: string): Promise<SafetyPolicy> {
  const [saved, sample] = await Promise.all([d.store.policy(projectKey), d.store.sample()]);
  return saved ?? (sample?.projectKey === projectKey ? SAMPLE_POLICY : DEFAULT_POLICY);
}

export async function buildPanel(d: Deps, issueKey: string, saved?: ReviewState): Promise<PanelData> {
  const policy = await policyFor(d, issueKey.split('-')[0]);
  const result = await analyze(d.graph, { changeKey: issueKey }, { matrix: policy.matrix });
  const [s, ob, sample] = await Promise.all([saved ?? d.store.review(issueKey), d.store.onboarding(d.me.accountId), d.store.sample()]);
  const base: PanelData = {
    issueKey, me: d.me,
    onboarding: { show: !ob.dismissed, sampleLoaded: !!sample, sampleChangeKey: sample?.changeKey, reviewSent: !!ob.reviewSent },
    result, signatures: [], verdicts: s.verdicts,
    source: d.source ?? 'jira', sourceNote: d.sourceNote,
    decisionsReadable: !d.graph.decisionsFailed,
    review: s.review ? { at: s.review.at, reportUrl: s.review.reportUrl } : undefined,
    policy: { id: policy.id, version: policy.version, name: policy.name, separateRoles: policy.separateRoles },
  };
  const assessment = snapshot(result, requiredRoles(base));
  // Only signatures and approvals given against this exact assessment count: changed evidence voids them.
  const valid = s.signatures.filter((x) => x.assessment === assessment.id);
  const stale = s.signatures.length - valid.length;
  const approvalStale = !!s.approval && s.approval.assessment !== assessment.id;
  const changes = s.baseline && s.baseline.id !== assessment.id ? describe(compare(s.baseline, assessment)) : [];
  return {
    ...base, assessment, signatures: valid,
    approval: s.approval && !approvalStale ? s.approval : undefined,
    ...(stale || approvalStale || changes.length ? { invalidated: { signatures: stale, approval: approvalStale, changes } } : {}),
  };
}

export async function sign(d: Deps, issueKey: string, role: unknown): Promise<PanelData> {
  if (!ROLES.includes(role as Role)) throw new RedlineError('bad-input', 'Unknown sign-off role.');
  const s = await d.store.review(issueKey);
  const p = await buildPanel(d, issueKey, s);
  if (p.approval) throw new RedlineError('bad-input', 'This change is already approved.');
  if (!requiredRoles(p).includes(role as Role)) throw new RedlineError('bad-input', 'That role is not required for this change.');
  if (p.signatures.some((x) => x.role === role)) throw new RedlineError('bad-input', 'Someone has already signed for that role.');
  if (p.policy?.separateRoles && p.signatures.some((x) => x.accountId === d.me.accountId)) {
    throw new RedlineError('forbidden', `You have already signed for another role. The ${p.policy.name} policy needs a different person for each role.`);
  }
  // Signatures made against an older assessment are dropped here; the panel already stopped counting them.
  if (!p.signatures.length) s.baseline = p.assessment;
  s.signatures = [...p.signatures, { role: role as Role, by: d.me.name, at: new Date().toISOString(), accountId: d.me.accountId, assessment: p.assessment!.id }];
  await d.store.saveReview(issueKey, s);
  return buildPanel(d, issueKey, s);
}

export async function verdict(d: Deps, issueKey: string, decisionId: unknown, v: unknown): Promise<PanelData> {
  if (v !== 'conflict' && v !== 'no-conflict') throw new RedlineError('bad-input', 'Answer must be conflict or not a conflict.');
  const s = await d.store.review(issueKey);
  const p = await buildPanel(d, issueKey, s);
  if (p.approval) throw new RedlineError('bad-input', 'This change is already approved.');
  if (!p.result.decisions.some((x) => x.id === decisionId)) throw new RedlineError('bad-input', 'That decision is not linked to this change.');
  s.verdicts[decisionId as string] = { verdict: v as Verdict, by: d.me.name, at: new Date().toISOString() };
  await d.store.saveReview(issueKey, s);
  return buildPanel(d, issueKey, s);
}

export async function approve(d: Deps, issueKey: string): Promise<PanelData> {
  const s = await d.store.review(issueKey);
  const p = await buildPanel(d, issueKey, s);
  const g = gate(p);
  if (!g.canApprove) throw new RedlineError('bad-input', `Approval is blocked. ${g.reasons.join(' ')}`);
  s.approval = { by: d.me.name, at: new Date().toISOString(), accountId: d.me.accountId, assessment: p.assessment!.id };
  await d.store.saveReview(issueKey, s);
  const after = await buildPanel(d, issueKey, s);
  if (s.review?.pageId) await publishReport(d, after, s);     // the audit record gains the approval
  await d.writer.comment(issueKey, { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [
    { type: 'text', text: `Approved by ${d.me.name} in Redline after ${s.signatures.length} sign-offs.`, marks: [{ type: 'strong' }] },
  ] }] });
  return after;
}

async function publishReport(d: Deps, p: PanelData, s: ReviewState) {
  const summary = (await d.graph.node(p.issueKey))?.summary ?? p.issueKey;
  const title = reportTitle(p.issueKey, summary);
  const version = (s.review?.version ?? 0) + 1;
  const sample = await d.store.sample();
  const body = reportBody({ data: p, changeSummary: summary, version, generatedAt: new Date().toISOString(),
    issueUrl: (k) => `${d.site}/browse/${k}`, sampleData: !!sample && Object.values(sample.keys).includes(p.issueKey) });
  if (s.review?.pageId) {
    await d.writer.updatePage(s.review.pageId, title, body, version);
    s.review = { ...s.review, version };
  } else {
    const space = sample?.spaceId ? { id: sample.spaceId } : await d.writer.space();
    const page = await d.writer.createPage(space.id, title, body);
    s.review = { at: new Date().toISOString(), pageId: page.id, version, reportUrl: page.webui ? `${d.site}/wiki${page.webui}` : undefined };
    await d.writer.labelPage(page.id, 'redline-impact-report');
  }
  await d.store.saveReview(p.issueKey, s);
}

/** The Redline review: report page → comment with mentions → impact-review label. Never signs or approves. */
export async function sendReview(d: Deps, issueKey: string): Promise<PanelData> {
  const s = await d.store.review(issueKey);
  const p = await buildPanel(d, issueKey, s);
  if (p.result.relevance === 'not-in-safety-case') throw new RedlineError('bad-input', `${issueKey} is not in the safety case, so there is nothing to review.`);
  await publishReport(d, p, s);
  s.review = { ...s.review!, at: new Date().toISOString() };
  await d.store.saveReview(issueKey, s);
  const mentions = p.result.start.filter((n) => n.ownerId).map((n) => ({ accountId: n.ownerId!, name: n.owner ?? 'owner' }))
    .filter((m, i, a) => a.findIndex((x) => x.accountId === m.accountId) === i);
  await d.writer.comment(issueKey, reviewComment({ data: { ...p, review: { at: s.review.at, reportUrl: s.review.reportUrl } }, mentions, reportUrl: s.review.reportUrl }));
  await d.writer.addLabel(issueKey, 'impact-review');
  const ob = await d.store.onboarding(d.me.accountId);
  await d.store.saveOnboarding(d.me.accountId, { ...ob, reviewSent: true });
  return buildPanel(d, issueKey, s);
}

/** Creates the invented BMS safety case in the current project and a decision space in Confluence. */
export async function loadSample(d: Deps, issueKey: string, projectKey: string): Promise<PanelData> {
  if (await d.store.sample()) return buildPanel(d, issueKey);
  const t = await d.writer.issueType(issueKey);
  const issuetype = { id: t.subtask ? await d.writer.issueTypeId(projectKey) : t.id };
  const keys: Record<string, string> = {};
  for (const it of SAMPLE_ITEMS) {   // sequential: keeps keys in reading order (H-1 first)
    keys[it.ref] = await d.writer.createIssue({ project: { key: projectKey }, issuetype, summary: it.summary, labels: sampleLabels(it), description: sampleDescription(it) });
  }
  await Promise.all(SAMPLE_ITEMS.flatMap((it) => it.links.map((l) => d.writer.link(keys[it.ref], keys[l]))));
  const space = await d.writer.space();
  for (const dec of SAMPLE_DECISIONS) {
    const page = await d.writer.createPage(space.id, `${dec.title} (sample)`, decisionStorage(dec, (r) => keys[r]));
    await d.writer.labelPage(page.id, 'safety-decision');
    const url = page.webui ? `${d.site}/wiki${page.webui}` : undefined;
    if (url) await Promise.all(dec.links.map((r) => d.writer.remoteLink(keys[r], url, dec.title)));
  }
  const sample: SampleState = { changeKey: keys['CR-1'], keys, projectKey, spaceId: space.id, at: new Date().toISOString() };
  await d.store.saveSample(sample);
  return buildPanel(d, issueKey);
}

export async function dismissOnboarding(d: Deps, issueKey: string): Promise<PanelData> {
  const ob = await d.store.onboarding(d.me.accountId);
  await d.store.saveOnboarding(d.me.accountId, { ...ob, dismissed: true });
  return buildPanel(d, issueKey);
}
