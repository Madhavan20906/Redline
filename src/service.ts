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
import { chain } from './engine/provenance';
import { parseEdits, simulate, PanelSimulation } from './engine/simulate';
import { DEFAULT_POLICY, mayHold, RoleMap, SAMPLE_POLICY, SafetyPolicy } from './engine/policy';
import { ROLE_LABEL } from './engine/signoffs';
import type { AuditEntry } from './store';
import type { GraphEvidenceResult } from './connector/readback';
import { checkEvidenceUrl, evidenceKey, LoadedSource, parseAlm, parseJUnit, resolveEvidence } from './engine/evidence';

/** Fetch and parse each policy evidence source; a source that fails is recorded, never skipped silently. */
async function loadEvidence(d: Deps, policy: SafetyPolicy): Promise<LoadedSource[]> {
  return Promise.all((policy.evidence?.sources ?? []).map(async (s): Promise<LoadedSource> => {
    try {
      if (!checkEvidenceUrl(s.url)) throw new Error('only public raw.githubusercontent.com .xml/.json files are read.');
      if (!d.fetchText) throw new Error('no network access here.');
      const text = await d.fetchText(s.url);
      return { name: s.name, kind: s.kind, records: s.kind === 'junit' ? parseJUnit(text, s.name) : parseAlm(JSON.parse(text), s.name) };
    } catch (e) {
      return { name: s.name, kind: s.kind, error: `${s.name}: ${(e as Error).message}` };
    }
  }));
}

export interface Deps {
  via?: 'runner';   // set when an admin runs an agent tool from Redline settings
  graph: GraphSource & { decisionsFailed?: string; projectNodes?(projectKey: string): Promise<SafetyNode[]>; projectChanges?(projectKey: string): Promise<SafetyNode[]> };
  changelog?: (key: string) => Promise<{ at: string; author: string; field: string; from?: string; to?: string }[]>;   // Jira history, for "what changed since"
  store: typeof realStore;
  writer: Pick<Writer, 'groupsOf' | 'people' | 'pageByTitle' | 'setDescription' | 'sampleIssues' | 'comment' | 'addLabel' | 'createIssue' | 'issueType' | 'issueTypeId' | 'link' | 'remoteLink' | 'space' | 'createPage' | 'updatePage' | 'labelPage'>;
  me: { accountId: string; name: string };
  site: string;                       // e.g. https://acme.atlassian.net
  source?: 'teamwork-graph' | 'jira';
  sourceNote?: string;
  fetchText?: (url: string) => Promise<string>;   // external evidence; absent = sources report UNAVAILABLE
  graphEvidence?: (keys: string[]) => Promise<GraphEvidenceResult>;   // Teamwork Graph read-back (Forge only)
}

const ROLES: Role[] = ['owner', 'safety-engineer', 'safety-manager'];

/** The project's policy: saved, else the sample policy for the sample project, else the default. */
export async function policyFor(d: Deps, projectKey: string): Promise<SafetyPolicy> {
  const [saved, sample] = await Promise.all([d.store.policy(projectKey), d.store.sample()]);
  return saved ?? (sample?.projectKey === projectKey ? SAMPLE_POLICY : DEFAULT_POLICY);
}

/** The project's role mapping: saved by an admin, else (sample project only) every role to whoever loaded the sample. */
export async function roleMapFor(d: Deps, projectKey: string): Promise<RoleMap | undefined> {
  const [saved, sample] = await Promise.all([d.store.roles(projectKey), d.store.sample()]);
  if (saved || sample?.projectKey !== projectKey || !sample.loadedBy) return saved;
  const me = { groups: [], users: [sample.loadedBy] };
  return { version: 0, by: 'Sample loader', at: sample.at, note: 'Sample project: every role is mapped to the person who loaded the sample.',
    roles: { owner: me, 'safety-engineer': me, 'safety-manager': me } };
}

export async function buildPanel(d: Deps, issueKey: string, saved?: ReviewState): Promise<PanelData> {
  const project = issueKey.split('-')[0];
  const [policy, roleMap] = await Promise.all([policyFor(d, project), roleMapFor(d, project)]);
  const [result, sources] = await Promise.all([analyze(d.graph, { changeKey: issueKey }, { matrix: policy.matrix }), loadEvidence(d, policy)]);
  const evidence = resolveEvidence(result.reverify, sources, new Date(result.computedAt), policy.evidence?.maxAgeDays ?? 0);
  if (evidence) result.evidence = evidence;
  const reviewKeys = [...new Set([...result.start, ...result.goals, ...result.affected, ...result.reverify].map((n) => n.key))];
  const graphEvidence = d.graphEvidence && reviewKeys.length
    ? await d.graphEvidence(reviewKeys).catch((e: Error): GraphEvidenceResult => ({ records: [], checked: 0, connections: 0, error: `Teamwork Graph read failed: ${e.message}` }))
    : undefined;
  const [s, ob, sample, fw] = await Promise.all([saved ?? d.store.review(issueKey), d.store.onboarding(d.me.accountId), d.store.sample(), d.store.firewall(project)]);
  // Only answers about this change: checked against its approval, or for the exact diff it proposes.
  const firewall = fw.filter((e) => e.changeKey === issueKey || (!!s.proposal && e.patch === s.proposal.hash)).slice(-8)
    .map(({ at, tool, decision, verdict, by, via }) => ({ at, tool, decision, verdict, by, ...(via ? { via } : {}) }));
  const base: PanelData = {
    issueKey, me: d.me,
    onboarding: { show: !ob.dismissed, sampleLoaded: !!sample, sampleChangeKey: sample?.changeKey, reviewSent: !!ob.reviewSent },
    result, signatures: [], verdicts: s.verdicts,
    source: d.source ?? 'jira', sourceNote: d.sourceNote,
    decisionsReadable: !d.graph.decisionsFailed,
    review: s.review ? { at: s.review.at, reportUrl: s.review.reportUrl } : undefined,
    ...(s.proposal ? { proposal: s.proposal } : {}),
    policy: { id: policy.id, version: policy.version, name: policy.name, separateRoles: policy.separateRoles, independent: policy.independent },
    roleMap: roleMap ? { version: roleMap.version, by: roleMap.by, at: roleMap.at, note: roleMap.note } : null,
    ...(graphEvidence ? { graphEvidence } : {}),
    ...(firewall.length ? { firewall } : {}),
  };
  const assessment = snapshot(result, requiredRoles(base), { policy: `${policy.id}@${policy.version}`, roles: `v${roleMap?.version ?? 'none'}`, evidence: evidenceKey(evidence), ...(s.proposal ? { patch: s.proposal.hash } : {}) });
  // Only signatures and approvals given against this exact assessment count: changed evidence voids them.
  const valid = s.signatures.filter((x) => x.assessment === assessment.id);
  const voided = s.signatures.filter((x) => x.assessment !== assessment.id);
  const stale = voided.length;
  const approvalStale = !!s.approval && s.approval.assessment !== assessment.id;
  const changes = s.baseline && s.baseline.id !== assessment.id ? describe(compare(s.baseline, assessment)) : [];
  return {
    ...base, assessment, signatures: valid,
    approval: s.approval && !approvalStale ? s.approval : undefined,
    ...(stale || approvalStale || changes.length ? { invalidated: { signatures: stale, approval: approvalStale, changes, ...(stale ? { voided } : {}) } } : {}),
  };
}

/** What the client saw: the assessment id it acted on and a unique id per click, so retries are idempotent. */
export interface Submission { assessment?: unknown; requestId?: unknown }

/** Replay and staleness checks shared by every write. Returns true when this request was already applied. */
async function checkSubmission(d: Deps, issueKey: string, p: PanelData, sub: Submission): Promise<boolean> {
  const rid = typeof sub.requestId === 'string' && /^[\w-]{8,64}$/.test(sub.requestId) ? sub.requestId : undefined;
  if (rid && (await d.store.audit(issueKey)).some((e) => e.id === rid)) return true;
  if (sub.assessment !== undefined && sub.assessment !== p.assessment!.id) {
    throw new RedlineError('bad-input', 'The safety case changed since you opened the panel. Reload to see the new assessment, then try again.');
  }
  return false;
}

async function audit(d: Deps, issueKey: string, p: PanelData, sub: Submission, e: Pick<AuditEntry, 'action' | 'role' | 'detail'>) {
  const id = typeof sub.requestId === 'string' && /^[\w-]{8,64}$/.test(sub.requestId) ? sub.requestId : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  await d.store.appendAudit(issueKey, chain(await d.store.audit(issueKey), { id, actor: d.me.accountId, name: d.me.name, assessment: p.assessment!.id, at: new Date().toISOString(), ...e }));
}

export async function sign(d: Deps, issueKey: string, role: unknown, sub: Submission = {}): Promise<PanelData> {
  if (!ROLES.includes(role as Role)) throw new RedlineError('bad-input', 'Unknown sign-off role.');
  const s = await d.store.review(issueKey);
  const p = await buildPanel(d, issueKey, s);
  if (await checkSubmission(d, issueKey, p, sub)) return p;
  if (p.approval) throw new RedlineError('bad-input', 'This change is already approved.');
  if (!requiredRoles(p).includes(role as Role)) throw new RedlineError('bad-input', 'That role is not required for this change.');
  if (p.signatures.some((x) => x.role === role)) throw new RedlineError('bad-input', 'Someone has already signed for that role.');
  const map = await roleMapFor(d, issueKey.split('-')[0]);
  if (!map) throw new RedlineError('forbidden', 'No sign-off roles are mapped to Jira groups for this project, so nobody can sign yet. A Jira admin sets them in Apps → Redline settings.');
  if (!mayHold(map, role as Role, d.me.accountId, await d.writer.groupsOf(d.me.accountId))) {
    throw new RedlineError('forbidden', `You are not in a Jira group mapped to ${ROLE_LABEL[role as Role].toLowerCase()} for this project.`);
  }
  if (p.policy?.independent?.includes(role as Role)) {
    const who = await d.writer.people(issueKey);
    if (who.reporter === d.me.accountId || who.assignee === d.me.accountId) {
      throw new RedlineError('forbidden', `${ROLE_LABEL[role as Role]} must be independent of the change: its reporter and assignee can't sign this role.`);
    }
  }
  if (p.policy?.separateRoles && p.signatures.some((x) => x.accountId === d.me.accountId)) {
    throw new RedlineError('forbidden', `You have already signed for another role. The ${p.policy.name} policy needs a different person for each role.`);
  }
  // Signatures made against an older assessment are dropped here; the panel already stopped counting them.
  if (!p.signatures.length) s.baseline = p.assessment;
  s.signatures = [...p.signatures, { role: role as Role, by: d.me.name, at: new Date().toISOString(), accountId: d.me.accountId, assessment: p.assessment!.id }];
  await d.store.saveReview(issueKey, s);
  await audit(d, issueKey, p, sub, { action: 'sign', role: role as Role });
  return buildPanel(d, issueKey, s);
}

export async function verdict(d: Deps, issueKey: string, decisionId: unknown, v: unknown, sub: Submission = {}): Promise<PanelData> {
  if (v !== 'conflict' && v !== 'no-conflict') throw new RedlineError('bad-input', 'Answer must be conflict or not a conflict.');
  const s = await d.store.review(issueKey);
  const p = await buildPanel(d, issueKey, s);
  if (await checkSubmission(d, issueKey, p, sub)) return p;
  if (p.approval) throw new RedlineError('bad-input', 'This change is already approved.');
  if (!p.result.decisions.some((x) => x.id === decisionId)) throw new RedlineError('bad-input', 'That decision is not linked to this change.');
  s.verdicts[decisionId as string] = { verdict: v as Verdict, by: d.me.name, at: new Date().toISOString() };
  await d.store.saveReview(issueKey, s);
  await audit(d, issueKey, p, sub, { action: 'verdict', detail: `${decisionId}: ${v}` });
  return buildPanel(d, issueKey, s);
}

export async function approve(d: Deps, issueKey: string, sub: Submission = {}): Promise<PanelData> {
  const s = await d.store.review(issueKey);
  const p = await buildPanel(d, issueKey, s);
  if (await checkSubmission(d, issueKey, p, sub)) return p;
  const g = gate(p);
  if (!g.canApprove) throw new RedlineError('bad-input', `Approval is blocked. ${g.reasons.join(' ')}`);
  // The approver must hold one of the required roles: approval is not open to anyone with the panel.
  const map = (await roleMapFor(d, issueKey.split('-')[0]))!;
  const groups = await d.writer.groupsOf(d.me.accountId);
  if (!requiredRoles(p).some((r) => mayHold(map, r, d.me.accountId, groups))) {
    throw new RedlineError('forbidden', 'Only someone mapped to one of the required sign-off roles can approve this change.');
  }
  s.approval = { by: d.me.name, at: new Date().toISOString(), accountId: d.me.accountId, assessment: p.assessment!.id, snapshot: p.assessment, ...(s.proposal ? { patch: s.proposal.hash } : {}) };
  await d.store.saveReview(issueKey, s);
  await audit(d, issueKey, p, sub, { action: 'approve', ...(s.proposal ? { detail: `patch sha256:${s.proposal.hash}` } : {}) });
  const after = await buildPanel(d, issueKey, s);
  if (s.review?.pageId) await publishReport(d, after, s);     // the audit record gains the approval
  await d.writer.comment(issueKey, { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [
    { type: 'text', text: `Approved by ${d.me.name} in Redline after ${s.signatures.length} sign-offs.`, marks: [{ type: 'strong' }] },
    ...(s.proposal ? [{ type: 'text', text: ` The approval covers only the attached patch (sha256 ${s.proposal.hash.slice(0, 12)}, ${s.proposal.files.join(', ')}); a coding agent may apply that exact diff and nothing else.` }] : []),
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
/** What-if from the panel: the engine's comparison without the two full results (the panel already has "before"). */
export async function simulatePanel(d: Deps, issueKey: string, edits: unknown): Promise<PanelSimulation> {
  const policy = await policyFor(d, issueKey.split('-')[0]);
  const { before: _b, after, ...rest } = await simulate(d.graph, issueKey, parseEdits(edits), { matrix: policy.matrix });
  return { ...rest, afterRelevance: after.relevance };
}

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
  const sample: SampleState = { version: SAMPLE_VERSION, loadedBy: d.me.accountId, changeKey: keys['CR-1'], keys, projectKey, spaceId: space.id, at: new Date().toISOString() };
  await d.store.saveSample(sample);
  return buildPanel(d, issueKey);
}

export const SAMPLE_VERSION = 2;

/**
 * Brings a sample loaded by an older Redline up to date, in place and idempotently: structured decision
 * records, the superseded D-0, and "Changes:" lines on the change requests. Touches only the loader's own items.
 */
/**
 * A sample loaded by an earlier install (say a development install replaced by production) leaves no record in
 * this install's storage. Rebuild the record from the labelled work items, but only on an exact, unambiguous match.
 */
async function adoptSample(d: Deps): Promise<SampleState | string> {
  const found = await d.writer.sampleIssues();
  const keys: Record<string, string> = {};
  for (const it of SAMPLE_ITEMS) {
    const hits = found.filter((f) => f.summary === it.summary);
    if (hits.length !== 1) return hits.length ? `The sample is ambiguous: ${hits.length} work items are called "${it.summary}".` : 'No sample project is loaded on this site.';
    keys[it.ref] = hits[0].key;
  }
  const projects = new Set(Object.values(keys).map((k) => k.split('-')[0]));
  if (projects.size !== 1) return 'The sample work items are spread over several projects; load a fresh sample instead.';
  return { version: 1, changeKey: keys['CR-1'], keys, projectKey: [...projects][0], at: new Date().toISOString() };
}

export async function upgradeSample(d: Deps): Promise<{ upgraded: boolean; message: string }> {
  const sample = (await d.store.sample()) ?? await adoptSample(d);
  if (typeof sample === 'string') return { upgraded: false, message: sample };
  if ((sample.version ?? 1) >= SAMPLE_VERSION) return { upgraded: false, message: `The sample in ${sample.projectKey} is already up to date.` };
  const keyOf = (r: string) => sample.keys[r];
  for (const it of SAMPLE_ITEMS.filter((i) => i.kind === 'change' && sample.keys[i.ref])) await d.writer.setDescription(keyOf(it.ref), sampleDescription(it));
  const spaceId = sample.spaceId ?? (await d.writer.space()).id;
  for (const dec of SAMPLE_DECISIONS) {
    const title = `${dec.title} (sample)`;
    const page = await d.writer.pageByTitle(spaceId, title);
    if (page) { await d.writer.updatePage(page.id, title, decisionStorage(dec, keyOf), page.version + 1); continue; }
    const made = await d.writer.createPage(spaceId, title, decisionStorage(dec, keyOf));
    await d.writer.labelPage(made.id, 'safety-decision');
    const url = made.webui ? `${d.site}/wiki${made.webui}` : undefined;
    if (url) await Promise.all(dec.links.map((r) => d.writer.remoteLink(keyOf(r), url, dec.title)));
  }
  await d.store.saveSample({ ...sample, version: SAMPLE_VERSION, loadedBy: sample.loadedBy ?? d.me.accountId });
  return { upgraded: true, message: `Updated the sample in ${sample.projectKey}: decision records, D-0 history and change values.` };
}

export async function dismissOnboarding(d: Deps, issueKey: string): Promise<PanelData> {
  const ob = await d.store.onboarding(d.me.accountId);
  await d.store.saveOnboarding(d.me.accountId, { ...ob, dismissed: true });
  return buildPanel(d, issueKey);
}
