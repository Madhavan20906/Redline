// Rovo actions (and, later, MCP tools). Each returns plain text the agent relays.
// The engine decides; these only read it out. None of them signs or approves for anyone.
import { analyze, findGaps, RedlineError } from '../engine/walk';
import { normalizePath } from '../engine/files';
import { FilePatch, mapHunks, parseDiff, parseTraceMap, TraceMap, unstatedValues } from '../engine/patch';
import { parseProposals } from '../engine/conflicts';
import { samePath } from '../engine/files';
import { testState } from '../engine/evidence';
import type { SafetyNode } from '../engine/model';
import { fingerprint, PatchFingerprint } from '../engine/binding';
import { buildPanel, policyFor, roleMapFor, sendReview } from '../service';
import type { Deps } from '../service';
import { gate, PanelData, requiredRoles, signoffRows } from '../panel/view';
import { ROLE_LABEL } from '../engine/signoffs';
import { asilLabel, list, plainText } from '../report/text';

const ISSUE = /^[A-Z][A-Z0-9_]+-\d+$/;
const PROJECT = /^[A-Z][A-Z0-9_]+$/;
const PEOPLE_SIGN = 'Each person signs and approves in the Redline panel on the work item. Redline and Rovo can\'t sign or approve for anyone.';

/** Inputs come from an LLM, so they are validated here. Rovo adds context.jira when chatting on a work item. */
export interface ActionPayload {
  issueKey?: unknown;
  projectKey?: unknown;
  filePath?: unknown;
  description?: unknown;
  diff?: unknown;
  traceMap?: unknown;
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

// ---- MCP tools for coding agents: ask before editing a file. ----

export function filePathOf(p: ActionPayload): string {
  const v = typeof p.filePath === 'string' ? normalizePath(p.filePath) : '';
  if (!v || v.length > 300 || /[\u0000-\u001f]/.test(v)) throw new RedlineError('bad-input', 'Which file? Give its path from the repo root, like src/charge/cutoff.c.');
  return v;
}

function descriptionOf(p: ActionPayload, required: boolean): string {
  const v = typeof p.description === 'string' ? p.description.trim().slice(0, 2000) : '';
  if (required && v.length < 5) throw new RedlineError('bad-input', 'Describe the change in a sentence, for example "Raise the charge cutoff to 4.25 V".');
  return v;
}

/** Impact of editing a file: no work item yet, so no sign-offs recorded. */
async function filePanel(d: Deps, filePath: string): Promise<PanelData> {
  const result = await analyze(d.graph, { filePath });
  return {
    issueKey: filePath, me: d.me, onboarding: { show: false, sampleLoaded: false, reviewSent: false },
    result, signatures: [], verdicts: {}, source: d.source ?? 'jira', sourceNote: d.sourceNote,
    decisionsReadable: !d.graph.decisionsFailed,
  };
}

function advice(panel: PanelData, path: string): string {
  const r = panel.result;
  if (r.relevance === 'not-in-safety-case') return `Redline can't judge ${path}: it is not in the safety case. Use your normal review.`;
  const roles = list(requiredRoles(panel).map((x) => ROLE_LABEL[x].toLowerCase()));
  const why = r.relevance === 'unknown' ? 'its safety relevance is unknown' : `it implements ${asilLabel(r.highestAsil)} requirements`;
  return `Do not edit ${path} yet: ${why}. Call open_change_request with this change so it gets a Redline review and sign-off from ${roles}.`;
}

export async function getSafetyContext(d: Deps, p: ActionPayload): Promise<string> {
  const path = filePathOf(p);
  return `File ${path}.\n${plainText(await filePanel(d, path))}`;
}

export async function checkChange(d: Deps, p: ActionPayload): Promise<string> {
  const path = filePathOf(p);
  const desc = descriptionOf(p, false);
  const panel = await filePanel(d, path);
  const r = panel.result;
  const decision = r.relevance === 'not-in-safety-case' ? 'NOT_JUDGED' : 'BLOCK';
  const project = r.start[0]?.key.split('-')[0];
  if (project) await d.store.appendFirewall(project, { at: new Date().toISOString(), tool: 'check_change', decision, verdict: r.relevance, files: [path],
    requirements: r.start.map((n) => n.key), asil: r.highestAsil, by: d.me.name, reasons: [advice(panel, path)], ...(d.via ? { via: d.via } : {}) });
  return [`Firewall: ${decision}. File ${path}.${desc ? ` Proposed change: ${desc}` : ''}`, plainText(panel), advice(panel, path)].join('\n');
}

/** First sentence, at most ~100 chars on a word boundary: agents write long descriptions. */
export function shortTitle(desc: string): string {
  const first = desc.split('\n')[0].split(/(?<=[a-z0-9)])\.\s/i)[0].replace(/\.$/, '');
  return first.length <= 100 ? first : `${first.slice(0, 100).replace(/\s+\S*$/, '')}…`;
}

/** Longest diff a change request can carry: Jira shows it whole, because people sign the whole of it. */
const MAX_SIGNED_DIFF = 30_000;

/** The trace map, with the sample's own refs (SW-1…) read as the work items the loader made on this site. Real keys win. */
export async function traceMapOf(d: Deps, input: unknown): Promise<TraceMap | undefined> {
  if (input === undefined || input === '') return undefined;
  const map = parseTraceMap(input);
  const sample = (await d.store.sample())?.keys ?? {};
  for (const m of map.mappings) {
    if (sample[m.requirement] && !(await d.graph.node(m.requirement).catch(() => null))) m.requirement = sample[m.requirement];
  }
  return map;
}

export const isRequirement = (n: SafetyNode | null): n is SafetyNode & { kind: 'swreq' | 'hwreq' | 'tsr' | 'fsr' } => !!n && ['swreq', 'hwreq', 'tsr', 'fsr'].includes(n.kind);

const para = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });

export async function openChangeRequest(d: Deps, p: ActionPayload): Promise<string> {
  const path = filePathOf(p);
  const desc = descriptionOf(p, true);
  const panel = await filePanel(d, path);
  // Optional: the exact diff. People then sign that patch, and check_patch later lets the agent apply only it.
  let proposal: PatchFingerprint | undefined, diffText = '';
  const nodes = new Map(panel.result.start.map((n) => [n.key, n]));
  if (p.diff !== undefined && p.diff !== '') {
    let files: FilePatch[], map: TraceMap | undefined;
    try { files = parseDiff(p.diff); map = await traceMapOf(d, p.traceMap); } catch (e) { throw new RedlineError('bad-input', e instanceof Error ? e.message : String(e)); }
    if (String(p.diff).length > MAX_SIGNED_DIFF) throw new RedlineError('bad-input', `The diff is ${String(p.diff).length} characters; a change request can show ${MAX_SIGNED_DIFF}. People have to see the whole diff they sign, so split it into smaller changes.`);
    const unstated = unstatedValues(parseProposals(desc), files);
    if (unstated.length) throw new RedlineError('bad-input', `No change request opened. ${unstated.join(' ')}`);
    // People sign the whole diff, so the review has to cover every safety file in it, not only filePath.
    for (const key of new Set((await mapHunks(files, map, async (f) => (await d.graph.requirementsForFile(f)).map((n) => n.key))).flatMap((h) => h.requirements))) {
      const n = await d.graph.node(key).catch(() => null);
      if (!isRequirement(n)) throw new RedlineError('bad-input', `No change request opened. The trace map names ${key}, which is not a requirement Redline can read. Fix the map first.`);
      nodes.set(n.key, n);
    }
    if (!files.some((f) => samePath(f.path, path) || (f.oldPath && samePath(f.oldPath, path)))) throw new RedlineError('bad-input', `The diff does not change ${path}. Send the diff for the file this change request is about.`);
    proposal = fingerprint(files);
    diffText = String(p.diff);
  }
  const start = [...nodes.values()];
  if (!start.length) return `No change request opened. ${advice(panel, path)}`;
  const project = start[0].key.split('-')[0];   // keys carry their project
  const key = await d.writer.createIssue({
    project: { key: project }, issuetype: { id: await d.writer.issueTypeId(project) },
    summary: `${shortTitle(desc)} (${path})`,
    labels: ['safety-change', 'redline-mcp'],
    description: { type: 'doc', version: 1, content: [para(desc), para(`File: ${path}`), para('Opened by a coding agent through Redline. Do not edit the file until the change is approved.'),
      ...(proposal ? [para(`Proposed patch (sha256 ${proposal.hash.slice(0, 12)}). Sign-offs and approval cover exactly this diff:`),
        { type: 'codeBlock', attrs: { language: 'diff' }, content: [{ type: 'text', text: diffText }] }] : [])] },
  });
  if (proposal) {
    const s = await d.store.review(key);
    await d.store.saveReview(key, { ...s, proposal: { ...proposal, by: d.me.name, at: new Date().toISOString() } });
  }
  for (const n of start) await d.writer.link(key, n.key);
  const review = await sendReview(d, key);
  const url = review.review?.reportUrl;
  return [`Opened change request ${key}, linked to ${list(start.map((n) => n.key))}, and posted the Redline review${url ? ` (report: ${url})` : ''}.`,
    plainText(review), proposal ? `Wait until ${key} is approved, then call check_patch with changeKey ${key} and the same diff before applying it. Any other diff will be refused.` : `Wait until ${key} is approved before editing ${path}.`, PEOPLE_SIGN].join('\n');
}

// ---- Investigation actions (Rovo skills and MCP): read-only, same engine and gate as the panel. ----

/** Release readiness: the gate, read from the server-side state. READY only when the panel would let someone approve. */
export async function releaseReadiness(d: Deps, p: ActionPayload): Promise<string> {
  const key = issueKeyOf(p);
  const panel = await buildPanel(d, key);
  const g = gate(panel);
  const r = panel.result;
  const status = panel.approval ? 'APPROVED' : r.relevance === 'not-in-safety-case' ? 'NOT_IN_SAFETY_CASE' : g.canApprove ? 'READY_FOR_HUMAN_APPROVAL' : 'BLOCKED';
  const unreviewed = r.decisions.filter((x) => !panel.verdicts[x.id]);
  const confirmed = r.decisions.filter((x) => panel.verdicts[x.id]?.verdict === 'conflict');
  const untested = r.reverify.filter((t) => testState(t, r.evidence).state !== 'PASSED');
  const out = [
    `Release readiness for ${key}: ${status}.`,
    `Assessment ${panel.assessment?.id ?? 'n/a'} (engine ${panel.assessment?.engine ?? 'n/a'}, policy ${panel.policy ? `${panel.policy.name} v${panel.policy.version}` : 'n/a'}, roles ${panel.roleMap ? `v${panel.roleMap.version}` : 'not configured'}).`,
    `- ASIL: ${asilLabel(r.highestAsil)}. Safety goals: ${list(r.goals.map((x) => x.key)) || 'none'}.`,
    `- Sign-offs: ${signoffRows(panel).map((x) => `${x.label} ${x.signed ? `signed by ${x.signed.by}` : 'missing'}`).join('; ') || 'none required'}.`,
    `- Decisions: ${r.decisions.length ? r.decisions.map((x) => `${x.title.split(' ')[0]} ${x.priority ?? ''} priority, ${panel.verdicts[x.id] ? panel.verdicts[x.id].verdict : 'not reviewed'}`).join('; ') : 'none linked'}.`,
    `- Tests to re-run: ${r.reverify.length ? r.reverify.map((t) => `${t.key} (${testState(t, r.evidence).state}: ${testState(t, r.evidence).detail}${panel.accepted?.[t.key] ? ` ${panel.accepted[t.key].by} accepted that it is re-run before release.` : ''})`).join(', ') : 'none'}.`,
    `- Gaps: ${r.gaps.length ? r.gaps.map((x) => x.message).join(' ') : 'none'}.`,
  ];
  if (panel.invalidated) out.push(`- Changed since people signed: ${panel.invalidated.changes.join(' ') || 'the assessment changed'} ${panel.invalidated.signatures} sign-off(s) no longer count.`);
  // Two lists: what stops someone approving now, and what the approved change still owes before release.
  const blockers = panel.approval ? [] : g.reasons;
  const beforeRelease: string[] = [];
  if (confirmed.length) beforeRelease.push(`Confirmed conflict with ${list(confirmed.map((x) => x.title.split(' ')[0]))}: the change contradicts an accepted decision; resolve it before release.`);
  if (untested.length) beforeRelease.push(`No ${r.evidence ? 'fresh passing external result' : 'passing result recorded'} for ${list(untested.map((t) => t.key))}. Re-run before release.`);
  if (blockers.length) out.push(`Blockers:\n${blockers.map((b) => `- ${b}`).join('\n')}`);
  else out.push(panel.approval ? `Approved by ${panel.approval.by} on ${panel.approval.at.slice(0, 10)}.` : 'Nothing blocks approval. A person still has to approve in the panel.');
  if (beforeRelease.length) out.push(`Before release:\n${beforeRelease.map((b) => `- ${b}`).join('\n')}`);
  out.push(graphEvidenceLine(panel));
  out.push(PEOPLE_SIGN);
  out.push(`Data: ${JSON.stringify({ schema: 'redline-readiness/1', graphEvidence: panel.graphEvidence?.records.map((e) => ({ id: e.id, covers: e.covers })) ?? null, issueKey: key, status, assessment: panel.assessment?.id, blockers, beforeRelease,
    missingRoles: g.missingRoles, unreviewedDecisions: unreviewed.map((x) => x.title.split(' ')[0]), invalidated: panel.invalidated ?? null })}`);
  return out.join('\n');
}

/** Decisions behind a change, with priority, reason, the human verdict so far, and superseded history. */
export async function investigateDecisions(d: Deps, p: ActionPayload): Promise<string> {
  const key = issueKeyOf(p);
  const panel = await buildPanel(d, key);
  const r = panel.result;
  if (!panel.decisionsReadable) return `Decisions for ${key} could not be checked: Redline can't read the Confluence pages labelled safety-decision. Approval stays blocked until it can.`;
  if (!r.decisions.length && !r.history?.length) return `No decision page is linked to the items ${key} affects.`;
  const out = [`Decisions for ${key} (highest priority first). Every one needs a person to confirm or dismiss it in the panel:`];
  for (const x of r.decisions) {
    const v = panel.verdicts[x.id];
    const rec = x.record;
    out.push(`- ${x.title}${x.url ? ` (${x.url})` : ''}: ${(x.priority ?? 'low').toUpperCase()}. ${x.reason ?? ''}`
      + `${rec ? ` Record: status ${rec.status}${rec.constraint ? `, ${rec.constraint.parameter} ${rec.constraint.min !== undefined ? `≥ ${rec.constraint.min} ` : ''}${rec.constraint.max !== undefined ? `≤ ${rec.constraint.max} ` : ''}${rec.constraint.unit}` : ''}${rec.approver ? `, approved by ${rec.approver}` : ''}.` : ''}`
      + ` ${v ? `${v.verdict === 'conflict' ? 'Conflict confirmed' : 'Dismissed as not a conflict'} by ${v.by}, ${v.at.slice(0, 10)}.` : 'Not reviewed yet.'}`);
  }
  if (r.history?.length) out.push(`History (superseded, not conflicts): ${r.history.map((x) => x.title).join(', ')}.`);
  return out.join('\n');
}

/** The trace from hazard down to code and tests, with how each item was reached. */
/** Evidence read back from the Teamwork Graph: what the connector ingested, as linked there now. */
function graphEvidenceLine(panel: PanelData): string {
  const g = panel.graphEvidence;
  if (!g) return 'Evidence in the Teamwork Graph: not read here.';
  if (!g.connections) return 'Evidence in the Teamwork Graph: no Redline evidence connector is connected on this site.';
  const found = g.records.length
    ? g.records.map((e) => `${e.id} "${e.title}" covers ${e.covers.join(', ')}${e.labels.length ? ` [${e.labels.join(', ')}]` : ''}${e.url ? ` ${e.url}` : ''}`).join('; ')
    : `none of the ${g.checked} ingested records is linked to these items`;
  return `Evidence in the Teamwork Graph (read back during this review): ${found}.${g.error ? ` ${g.error}` : ''}`;
}

export async function traceabilityChain(d: Deps, p: ActionPayload): Promise<string> {
  const key = issueKeyOf(p);
  const panel = await buildPanel(d, key);
  const r = panel.result;
  if (r.relevance === 'not-in-safety-case') return `${key} is not linked to any safety-case item, so there is no chain to show. Redline can't judge it.`;
  const order = ['hazard', 'goal', 'fsr', 'tsr', 'swreq', 'hwreq', 'test'];
  const all = [...r.hazards, ...r.goals, ...r.affected, ...r.reverify].filter((n, i, a) => a.findIndex((m) => m.key === n.key) === i)
    .sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || a.key.localeCompare(b.key));
  const start = new Set(r.start.map((n) => n.key));
  const out = [`Trace for ${key} (${asilLabel(r.highestAsil)}). Read from ${panel.source === 'teamwork-graph' ? 'the Teamwork Graph' : 'Jira issue links'}; every line is a retrieved link, nothing inferred:`];
  for (const n of all) {
    out.push(`- ${n.kind.toUpperCase()} ${n.key}: ${n.summary}${n.asil ? ` [ASIL ${n.asil}]` : ''}${start.has(n.key) ? ' ← linked to the change' : ''}`
      + `${n.files?.length ? ` Code: ${n.files.join(', ')} (from its "Files:" line).` : ''}${n.lastResult ? ` Last result: ${n.lastResult}.` : ''}${n.url ? ` ${n.url}` : ''}`);
  }
  if (r.gaps.length) out.push(`Missing links: ${r.gaps.map((g) => g.message).join(' ')}`);
  out.push(graphEvidenceLine(panel));
  if (r.truncated) out.push('The walk hit the 500-item limit; the chain may be incomplete.');
  return out.join('\n');
}

/** The policy and role mapping in force for a project: example defaults, never an ISO requirement. */
export async function safetyPolicy(d: Deps, p: ActionPayload): Promise<string> {
  const project = projectKeyOf(p);
  await d.writer.requireProject(project);
  const [policy, roles] = await Promise.all([policyFor(d, project), roleMapFor(d, project)]);
  const m = policy.matrix;
  return [
    `Safety policy for ${project}: ${policy.name}, version ${policy.version}. ${policy.note}`,
    `Required sign-offs: QM ${list(m.QM.map((x) => ROLE_LABEL[x]))}; A ${list(m.A.map((x) => ROLE_LABEL[x]))}; B ${list(m.B.map((x) => ROLE_LABEL[x]))}; C ${list(m.C.map((x) => ROLE_LABEL[x]))}; D ${list(m.D.map((x) => ROLE_LABEL[x]))}; unknown ASIL ${list(m.unknown.map((x) => ROLE_LABEL[x]))}.`,
    `One person per role: ${policy.separateRoles ? 'yes' : 'no'}. Independent of the change author and assignee: ${policy.independent.length ? list(policy.independent.map((x) => ROLE_LABEL[x])) : 'none'}.`,
    `Trace map: stale after ${policy.mapMaxAgeDays} days or ${policy.mapMaxCommitsBehind} commits behind.`,
    roles ? `Role mapping version ${roles.version}, set by ${roles.by}: ${(Object.keys(roles.roles) as (keyof typeof roles.roles)[]).map((r) => `${ROLE_LABEL[r]} → ${[...roles.roles[r].groups.map((g) => `group ${g}`), ...roles.roles[r].users.map(() => 'the sample loader')].join(', ')}`).join('; ')}.`
      : 'No role mapping: nobody can sign in this project until a Jira admin maps roles in Apps → Redline settings.',
  ].join('\n');
}
