// Panel actions, independent of Forge. index.ts wires real Jira/Confluence/KVS; tests wire fakes.
// The server re-checks every rule the panel shows: the UI is never trusted to enforce the gate.
import { analyze, RedlineError } from './engine/walk';
import { GraphSource, Role, SafetyNode } from './engine/model';
import { gate, openTests, PanelData, requiredRoles, Verdict } from './panel/view';
import { decisionRef } from './report/text';
import { reviewComment } from './report/comment';
import { reportBody, reportTitle } from './report/confluence';
import { SAMPLE_DECISIONS, SAMPLE_ITEMS } from './seed/sample';
import { decisionStorage, sampleDescription, sampleLabels } from './seed/content';
import type { ReviewState, SampleState, store as realStore } from './store';
import type { Writer } from './atlassian';
import { compare, decisionHash, describe, snapshot } from './engine/assessment';
import { chain } from './engine/provenance';
import { parseEdits, simulate, PanelSimulation } from './engine/simulate';
import { DEFAULT_POLICY, mayHold, RoleMap, SAMPLE_POLICY, SafetyPolicy } from './engine/policy';
import { ROLE_LABEL } from './engine/signoffs';
import type { AuditEntry } from './store';
import type { GraphEvidenceResult } from './connector/readback';
import { checkEvidenceUrl, evidenceKey, LoadedSource, parseAlm, parseJUnit, resolveEvidence, testState, unproven } from './engine/evidence';

/** Fetch and parse each policy evidence source; a source that fails is recorded, never skipped silently. */
export async function loadEvidence(d: Pick<Deps, 'fetchText'>, policy: SafetyPolicy): Promise<LoadedSource[]> {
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
  graph: GraphSource & { decisionsFailed?: string; forget?(): void; projectNodes?(projectKey: string): Promise<SafetyNode[]>; projectChanges?(projectKey: string): Promise<SafetyNode[]> };
  changelog?: (key: string) => Promise<{ at: string; author: string; field: string; from?: string; to?: string }[]>;   // Jira history, for "what changed since"
  store: typeof realStore;
  writer: Pick<Writer, 'groupsOf' | 'people' | 'pageByTitle' | 'pageVersion' | 'requireProject' | 'setDescription' | 'sampleIssues' | 'comment' | 'addLabel' | 'createIssue' | 'issueType' | 'issueTypeId' | 'link' | 'remoteLink' | 'space' | 'createPage' | 'updatePage' | 'labelPage'>;
  me: { accountId: string; name: string };
  site: string;                       // e.g. https://acme.atlassian.net
  source?: 'teamwork-graph' | 'jira';
  sourceNote?: string;
  fetchText?: (url: string) => Promise<string>;   // external evidence; absent = sources report UNAVAILABLE
  exists?: (key: string) => Promise<boolean>;   // as the app: is this work item still there, whoever is asking?
  appGraph?: () => GraphSource;                 // the same safety case as the app sees it, to notice items hidden from this person
  graphEvidence?: (keys: string[]) => Promise<GraphEvidenceResult>;   // Teamwork Graph read-back (Forge only)
}

const ROLES: Role[] = ['owner', 'safety-engineer', 'safety-manager'];

/** The project's policy: saved, else the sample policy for the sample project, else the default. */
export async function policyFor(d: { store: Pick<typeof realStore, 'policy' | 'sample'> }, projectKey: string): Promise<SafetyPolicy> {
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
  const [s, ob, sample, fw] = await Promise.all([saved ?? d.store.review(issueKey), d.store.onboarding(d.me.accountId), liveSample(d), d.store.firewall(project)]);
  // An answer counts only for the text it was given about: an edited decision or a newer test result asks again.
  const verdicts = Object.fromEntries(result.decisions.flatMap((x) => s.verdicts[x.id]?.of === decisionHash(x) ? [[x.id, s.verdicts[x.id]]] : []));
  const accepted = Object.fromEntries(unproven(result.reverify, evidence).flatMap((t) => s.accepted?.[t.key]?.of === evidenceKey([t], evidence) ? [[t.key, s.accepted[t.key]]] : []));
  // Only answers about this change: checked against its approval, or for the exact diff it proposes.
  const firewall = fw.filter((e) => e.changeKey === issueKey || (!!s.proposal && e.patch === s.proposal.hash)).slice(-8)
    .map(({ at, tool, decision, verdict, by, via }) => ({ at, tool, decision, verdict, by, ...(via ? { via } : {}) }));
  const base: PanelData = {
    issueKey, me: d.me,
    onboarding: { show: !ob.dismissed, sampleLoaded: !!sample, sampleChangeKey: sample?.changeKey, reviewSent: !!ob.reviewSent },
    result, signatures: [], verdicts, ...(Object.keys(accepted).length ? { accepted } : {}),
    source: d.source ?? 'jira', sourceNote: d.sourceNote,
    decisionsReadable: !d.graph.decisionsFailed,
    review: s.review ? { at: s.review.at, reportUrl: s.review.reportUrl } : undefined,
    ...(s.proposal ? { proposal: s.proposal } : {}),
    policy: { id: policy.id, version: policy.version, name: policy.name, separateRoles: policy.separateRoles, independent: policy.independent },
    roleMap: roleMap ? { version: roleMap.version, by: roleMap.by, at: roleMap.at, note: roleMap.note } : null,
    ...(graphEvidence ? { graphEvidence } : {}),
    ...(firewall.length ? { firewall } : {}),
  };
  const assessment = snapshot(result, requiredRoles(base), { policy: `${policy.id}@${policy.version}`, roles: `v${roleMap?.version ?? 'none'}`, evidence: evidenceKey(result.reverify, evidence), ...(s.proposal ? { patch: s.proposal.hash } : {}) });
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

/** Saves the review and its audit entry in one transaction: neither can exist without the other. */
async function record(d: Deps, issueKey: string, s: ReviewState, p: PanelData, sub: Submission, e: Pick<AuditEntry, 'action' | 'role' | 'detail'>) {
  const id = typeof sub.requestId === 'string' && /^[\w-]{8,64}$/.test(sub.requestId) ? sub.requestId : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  await d.store.record(issueKey, s, chain(await d.store.audit(issueKey), { id, actor: d.me.accountId, name: d.me.name, assessment: p.assessment!.id, at: new Date().toISOString(), ...e }));
}

/** Every write to one review runs alone, on state read inside the lock. */
const alone = <T>(d: Deps, issueKey: string, fn: () => Promise<T>) => d.store.locked(`review:${issueKey}`, fn);

/**
 * Jira shows each person only the items they may open, and silently drops links to the rest. Someone who can't see
 * the whole safety case can't sign for it: the same walk as the app must find nothing this person's walk missed.
 */
async function requireFullView(d: Deps, issueKey: string, p: PanelData): Promise<void> {
  if (!d.appGraph) return;
  let full;
  // The app may be kept out of a project the person can open; then there is nothing to compare with.
  try { full = await analyze(d.appGraph(), { changeKey: issueKey }); } catch (e) { console.warn('[redline] no app view to compare', issueKey, e instanceof Error ? e.message : 'error'); return; }
  const keys = (r: typeof full) => [...r.hazards, ...r.goals, ...r.affected, ...r.reverify].map((n) => n.key).concat(r.decisions.map((x) => x.id));
  const seen = new Set(keys(p.result));
  const hidden = new Set(keys(full).filter((k) => !seen.has(k))).size;
  if (hidden) throw new RedlineError('forbidden', `This change also reaches ${hidden} safety item${hidden === 1 ? '' : 's'} or decision${hidden === 1 ? '' : 's'} you don't have permission to see. Someone who can see the whole safety case has to sign and approve it.`);
}

export const sign = (d: Deps, issueKey: string, role: unknown, sub: Submission = {}) => alone(d, issueKey, () => signNow(d, issueKey, role, sub));
async function signNow(d: Deps, issueKey: string, role: unknown, sub: Submission): Promise<PanelData> {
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
  await requireFullView(d, issueKey, p);
  // Signatures made against an older assessment are dropped here; the panel already stopped counting them.
  if (!p.signatures.length) s.baseline = p.assessment;
  s.signatures = [...p.signatures, { role: role as Role, by: d.me.name, at: new Date().toISOString(), accountId: d.me.accountId, assessment: p.assessment!.id }];
  await record(d, issueKey, s, p, sub, { action: 'sign', role: role as Role });
  return buildPanel(d, issueKey, s);
}

export const verdict = (d: Deps, issueKey: string, decisionId: unknown, v: unknown, sub: Submission = {}) => alone(d, issueKey, () => verdictNow(d, issueKey, decisionId, v, sub));
async function verdictNow(d: Deps, issueKey: string, decisionId: unknown, v: unknown, sub: Submission): Promise<PanelData> {
  if (v !== 'conflict' && v !== 'no-conflict') throw new RedlineError('bad-input', 'Answer must be conflict or not a conflict.');
  const s = await d.store.review(issueKey);
  const p = await buildPanel(d, issueKey, s);
  if (await checkSubmission(d, issueKey, p, sub)) return p;
  if (p.approval) throw new RedlineError('bad-input', 'This change is already approved.');
  const about = p.result.decisions.find((x) => x.id === decisionId);
  if (!about) throw new RedlineError('bad-input', 'That decision is not linked to this change.');
  s.verdicts[about.id] = { verdict: v as Verdict, by: d.me.name, at: new Date().toISOString(), of: decisionHash(about) };
  await record(d, issueKey, s, p, sub, { action: 'verdict', detail: `${decisionRef(about.title)}: ${v}` });
  return buildPanel(d, issueKey, s);
}

/** A person accepts that a test has no result that counts yet and must be re-run before release. Failed or unreadable results can't be accepted. */
export const acceptRerun = (d: Deps, issueKey: string, testKey: unknown, sub: Submission = {}) => alone(d, issueKey, () => acceptNow(d, issueKey, testKey, sub));
async function acceptNow(d: Deps, issueKey: string, testKey: unknown, sub: Submission): Promise<PanelData> {
  const s = await d.store.review(issueKey);
  const p = await buildPanel(d, issueKey, s);
  if (await checkSubmission(d, issueKey, p, sub)) return p;
  if (p.approval) throw new RedlineError('bad-input', 'This change is already approved.');
  const t = openTests(p).find((x) => x.key === testKey);
  if (!t) throw new RedlineError('bad-input', 'That test has no missing or out-of-date result to accept.');
  await requireSigner(d, issueKey, p, 'accept a test without a current result');
  (s.accepted ??= {})[t.key] = { by: d.me.name, at: new Date().toISOString(), of: evidenceKey([t], p.result.evidence) };
  await record(d, issueKey, s, p, sub, { action: 'accept-rerun', detail: `${t.key}: ${testState(t, p.result.evidence).state}` });
  return buildPanel(d, issueKey, s);
}

/** The person must hold one of the required roles: approving is not open to anyone with the panel. */
async function requireSigner(d: Deps, issueKey: string, p: PanelData, what: string) {
  const map = await roleMapFor(d, issueKey.split('-')[0]);
  const groups = await d.writer.groupsOf(d.me.accountId);
  if (!map || !requiredRoles(p).some((r) => mayHold(map, r, d.me.accountId, groups))) {
    throw new RedlineError('forbidden', `Only someone mapped to one of the required sign-off roles can ${what}.`);
  }
}

export const approve = (d: Deps, issueKey: string, sub: Submission = {}) => alone(d, issueKey, () => approveNow(d, issueKey, sub));
async function approveNow(d: Deps, issueKey: string, sub: Submission): Promise<PanelData> {
  const s = await d.store.review(issueKey);
  const p = await buildPanel(d, issueKey, s);
  if (await checkSubmission(d, issueKey, p, sub)) return p;
  const g = gate(p);
  if (!g.canApprove) throw new RedlineError('bad-input', `Approval is blocked. ${g.reasons.join(' ')}`);
  await requireSigner(d, issueKey, p, 'approve this change');
  await requireFullView(d, issueKey, p);
  s.approval = { by: d.me.name, at: new Date().toISOString(), accountId: d.me.accountId, assessment: p.assessment!.id, snapshot: p.assessment, ...(s.proposal ? { patch: s.proposal.hash } : {}) };
  await record(d, issueKey, s, p, sub, { action: 'approve', ...(s.proposal ? { detail: `patch sha256:${s.proposal.hash}` } : {}) });
  const after = await buildPanel(d, issueKey, s);
  // The approval is recorded. What follows only tells people about it, so a failure here is a warning, not "couldn't approve".
  const failed: string[] = [];
  const tell = async (what: string, run: () => Promise<unknown>) => { try { await run(); } catch (e) { console.error(`redline after-approval: ${what}`, e); failed.push(what); } };
  if (s.review?.pageId) await tell('the impact report was not updated', () => publishReport(d, after, s));
  await tell('the comment was not posted', () => d.writer.comment(issueKey, { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [
    { type: 'text', text: `Approved by ${d.me.name} in Redline after ${s.signatures.length} sign-offs.`, marks: [{ type: 'strong' }] },
    ...(s.proposal ? [{ type: 'text', text: ` The approval covers only the attached patch (sha256 ${s.proposal.hash.slice(0, 12)}, ${s.proposal.files.join(', ')}); a coding agent may apply that exact diff and nothing else.` }] : []),
  ] }] }));
  return failed.length ? { ...after, warning: `The approval is recorded, but ${failed.join(' and ')}.` } : after;
}

async function publishReport(d: Deps, p: PanelData, s: ReviewState) {
  const summary = (await d.graph.node(p.issueKey))?.summary ?? p.issueKey;
  const title = reportTitle(p.issueKey, summary);
  const sample = await d.store.sample();
  const body = (version: number) => reportBody({ data: p, changeSummary: summary, version, generatedAt: new Date().toISOString(),
    issueUrl: (k) => `${d.site}/browse/${k}`, sampleData: !!sample && Object.values(sample.keys).includes(p.issueKey) });
  // People edit and delete pages: continue from the version Confluence has now, and start again if the page is gone.
  const current = s.review?.pageId ? await d.writer.pageVersion(s.review.pageId) : undefined;
  if (s.review?.pageId && current !== undefined) {
    await d.writer.updatePage(s.review.pageId, title, body(current + 1), current + 1);
    s.review = { ...s.review, version: current + 1 };
  } else {
    const spaceId = sample?.spaceId ?? (await d.writer.space()).id;
    const old = await d.writer.pageByTitle(spaceId, title);      // left by a run that failed before it was recorded
    const version = (old?.version ?? 0) + 1;
    if (old) await d.writer.updatePage(old.id, title, body(version), version);
    const page = old ?? await d.writer.createPage(spaceId, title, body(version));
    s.review = { at: new Date().toISOString(), pageId: page.id, version, reportUrl: page.webui ? `${d.site}/wiki${page.webui}` : undefined };
    await d.writer.labelPage(page.id, 'redline-impact-report');
  }
  await d.store.saveReview(p.issueKey, s);
}

/** What-if from the panel: the engine's comparison without the two full results (the panel already has "before"). */
export async function simulatePanel(d: Deps, issueKey: string, edits: unknown): Promise<PanelSimulation> {
  const policy = await policyFor(d, issueKey.split('-')[0]);
  const { before: _b, after, ...rest } = await simulate(d.graph, issueKey, parseEdits(edits), { matrix: policy.matrix });
  return { ...rest, afterRelevance: after.relevance };
}

/** The Redline review: report page → comment with mentions → impact-review label. Never signs or approves. */
export const sendReview = (d: Deps, issueKey: string) => alone(d, issueKey, () => sendNow(d, issueKey));
async function sendNow(d: Deps, issueKey: string): Promise<PanelData> {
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

/** The loaded sample, unless someone has deleted it: then this site has none and it can be loaded again. */
async function liveSample(d: Deps): Promise<SampleState | undefined> {
  const s = await d.store.sample();
  return s && d.exists && !(await d.exists(s.changeKey).catch(() => true)) ? undefined : s;
}

/** Creates or updates one decision page, its label and its links. Safe to repeat. */
async function putDecision(d: Deps, spaceId: string, dec: (typeof SAMPLE_DECISIONS)[number], keyOf: (ref: string) => string) {
  const title = `${dec.title} (sample)`, body = decisionStorage(dec, keyOf);
  const old = await d.writer.pageByTitle(spaceId, title);
  if (old) await d.writer.updatePage(old.id, title, body, old.version + 1);
  const page = old ?? await d.writer.createPage(spaceId, title, body);
  await d.writer.labelPage(page.id, 'safety-decision');
  const url = page.webui ? `${d.site}/wiki${page.webui}` : undefined;
  if (url) await Promise.all(dec.links.map((r) => d.writer.remoteLink(keyOf(r), url, dec.title)));
}

/**
 * Creates the invented BMS safety case in the current project and its decision pages in Confluence. Each step first
 * looks for what an earlier, interrupted load left, so pressing the button again finishes the job without duplicates.
 */
export async function loadSample(d: Deps, issueKey: string, projectKey: string): Promise<PanelData> {
  await d.store.locked('sample', async () => {
    if (await liveSample(d)) return;
    const space = await d.writer.space();       // first: without Confluence there is no point in creating work items
    const prior = await d.store.sampleProgress();
    const keys: Record<string, string> = {};
    const reused = new Set<string>();
    // Search lags a little behind writes, so items this load just made come from the saved progress instead.
    const left = (await d.writer.sampleIssues()).filter((f) => f.project === projectKey);
    const progress = prior?.projectKey === projectKey ? prior.keys : {};
    const alive = new Set((await Promise.all(Object.values(progress).map(async (k) => (!d.exists || await d.exists(k)) ? k : ''))).filter(Boolean));
    const found = (it: { ref: string; summary: string }) => (alive.has(progress[it.ref]) ? progress[it.ref] : left.find((f) => f.summary === it.summary)?.key);
    const missing = SAMPLE_ITEMS.filter((it) => { const old = found(it); if (old) { reused.add(old); keys[it.ref] = old; } return !old; });
    let issuetype: { id: string } | undefined;
    if (missing.length) { const t = await d.writer.issueType(issueKey); issuetype = { id: t.subtask ? await d.writer.issueTypeId(projectKey) : t.id }; }
    for (let i = 0; i < missing.length; i += 4) {   // four at a time: one by one took 11 of the 25 seconds Forge allows
      const made = await Promise.allSettled(missing.slice(i, i + 4).map(async (it) => {
        keys[it.ref] = await d.writer.createIssue({ project: { key: projectKey }, issuetype, summary: it.summary, labels: sampleLabels(it), description: sampleDescription(it) });
      }));
      await d.store.saveSampleProgress({ projectKey, keys: { ...progress, ...keys } });
      const failed = made.find((m) => m.status === 'rejected');
      if (failed) throw failed.reason;             // what was made is saved, so the next try carries on from here
    }
    await Promise.all(SAMPLE_ITEMS.map(async (it) => {
      const from = keys[it.ref];
      const have = reused.has(from) ? new Set((await d.graph.neighbours(from)).map((n) => n.key)) : new Set<string>();
      await Promise.all(it.links.filter((l) => !have.has(keys[l])).map((l) => d.writer.link(from, keys[l])));
    }));
    for (const dec of SAMPLE_DECISIONS) await putDecision(d, space.id, dec, (r) => keys[r]);
    await d.store.saveSample({ version: SAMPLE_VERSION, loadedBy: d.me.accountId, changeKey: keys['CR-1'], keys, projectKey, spaceId: space.id, at: new Date().toISOString() });
    await d.store.saveSampleProgress();
  });
  d.graph.forget?.();                          // read the new links, not what was cached while creating them
  return buildPanel(d, issueKey);
}

export const SAMPLE_VERSION = 2;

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

/**
 * Brings a sample loaded by an older Redline up to date, in place and idempotently: structured decision
 * records, the superseded D-0, and "Changes:" lines on the change requests. Touches only the loader's own items.
 */
export async function upgradeSample(d: Deps): Promise<{ upgraded: boolean; message: string }> {
  const sample = (await d.store.sample()) ?? await adoptSample(d);
  if (typeof sample === 'string') return { upgraded: false, message: sample };
  if ((sample.version ?? 1) >= SAMPLE_VERSION) return { upgraded: false, message: `The sample in ${sample.projectKey} is already up to date.` };
  const keyOf = (r: string) => sample.keys[r];
  for (const it of SAMPLE_ITEMS.filter((i) => i.kind === 'change' && sample.keys[i.ref])) await d.writer.setDescription(keyOf(it.ref), sampleDescription(it));
  const spaceId = sample.spaceId ?? (await d.writer.space()).id;
  for (const dec of SAMPLE_DECISIONS) await putDecision(d, spaceId, dec, keyOf);
  await d.store.saveSample({ ...sample, version: SAMPLE_VERSION, loadedBy: sample.loadedBy ?? d.me.accountId });
  return { upgraded: true, message: `Updated the sample in ${sample.projectKey}: decision records, D-0 history and change values.` };
}

export async function dismissOnboarding(d: Deps, issueKey: string): Promise<PanelData> {
  const ob = await d.store.onboarding(d.me.accountId);
  await d.store.saveOnboarding(d.me.accountId, { ...ob, dismissed: true });
  return buildPanel(d, issueKey);
}
