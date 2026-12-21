// check_patch: the patch-aware MCP tool. Diff → hunks → symbols → requirements (trace map, then "Files:") →
// the same deterministic walk as the panel → one structured verdict. Never says a change may go ahead unreviewed.
import { analyze, RedlineError } from '../engine/walk';
import { ASIL_ORDER, Asil, Decision, ImpactResult, Role, SafetyNode } from '../engine/model';
import { resolveEvidence, testState } from '../engine/evidence';
import { parseDiff, mapHunks, mapAge, HunkResult, TraceMap, unstatedValues } from '../engine/patch';
import { parseProposals, triage } from '../engine/conflicts';
import { ROLE_LABEL } from '../engine/signoffs';
import { buildPanel, loadEvidence, policyFor } from '../service';
import { fingerprint, mismatch, PatchFingerprint } from '../engine/binding';
import type { Deps } from '../service';
import type { FirewallEntry } from '../store';
import { isRequirement, issueKeyOf, traceMapOf } from './actions';
import type { ActionPayload } from './actions';
import { list } from '../report/text';

export type Verdict = 'NOT_IN_SAFETY_CASE' | 'CHANGE_REQUEST_REQUIRED' | 'REQUIRES_REVIEW' | 'APPROVED_PATCH' | 'PATCH_MISMATCH';
export interface PatchPayload extends ActionPayload { diff?: unknown; traceMap?: unknown; baseRevision?: unknown; commitsBehind?: unknown; changeKey?: unknown }

export interface PatchAssessment {
  schema: 'redline-check-patch/1';
  verdict: Verdict;
  asil: Asil | 'unknown' | null;
  hunks: HunkResult[];
  requirements: string[];
  goals: string[]; hazards: string[]; tests: { key: string; lastResult?: string; state: string; detail: string }[];
  decisions: { ref: string; priority?: string; reason?: string; url?: string }[];
  history: string[];
  signoffs: string[];
  findings: string[];            // everything that forces REQUIRES_REVIEW, each with its reason
  map?: { revision: string; reviewedAt: string; ageDays: number; stale: boolean };
  baseRevision?: string;
  /** Present when changeKey was sent: is this diff the one people approved? */
  approval?: { changeKey: string; status: 'MATCH' | 'MISMATCH' | 'NOT_APPROVED' | 'NO_PATCH_BOUND' | 'NOT_COVERED'; by?: string; at?: string; patch?: string; why: string[] };
  fingerprint: string;   // SHA-256 of the diff: changed and context lines, renames, modes (engine/binding)
  evidence?: { id: string; title: string; covers: string[]; labels: string[]; url?: string; recorded?: string }[];   // read back from the Teamwork Graph
}

const max = (xs: (Asil | undefined)[]) => xs.reduce<Asil | undefined>((m, a) => (a && (!m || ASIL_ORDER.indexOf(a) > ASIL_ORDER.indexOf(m)) ? a : m), undefined);
const byKey = <T extends { key: string }>(xs: T[]) => [...new Map(xs.map((x) => [x.key, x])).values()].sort((a, b) => a.key.localeCompare(b.key));

export async function assessPatch(d: Deps, p: PatchPayload, now = new Date()): Promise<PatchAssessment> {
  let files, map: TraceMap | undefined;
  try {
    files = parseDiff(p.diff);
    map = await traceMapOf(d, p.traceMap);
  } catch (e) { throw new RedlineError('bad-input', e instanceof Error ? e.message : String(e)); }
  const base = typeof p.baseRevision === 'string' && /^[\w./-]{1,80}$/.test(p.baseRevision) ? p.baseRevision : undefined;
  const behind = typeof p.commitsBehind === 'number' && Number.isInteger(p.commitsBehind) && p.commitsBehind >= 0 ? p.commitsBehind : undefined;
  const findings: string[] = [];

  const hunks = await mapHunks(files, map, async (path) => (await d.graph.requirementsForFile(path)).map((n) => n.key));
  const reqKeys = [...new Set(hunks.flatMap((h) => h.requirements))].sort();

  // Every requirement the map names must exist and be a requirement; otherwise the mapping can't be trusted.
  const results: ImpactResult[] = [];
  // Resolve the policy before the walk: a project may require other roles than the default.
  const policy = await policyFor(d, (reqKeys[0] ?? 'X-1').split('-')[0]);
  for (const key of reqKeys) {
    const node = await d.graph.node(key).catch(() => null);
    if (!isRequirement(node)) { findings.push(`The trace map names ${key}, which is ${node ? `a ${node.kind}, not a requirement` : 'not a work item Redline can read'} (unresolved mapping).`); continue; }
    results.push(await analyze(d.graph, { changeKey: key }, { matrix: policy.matrix }));
  }
  for (const h of hunks.filter((x) => x.status === 'UNMAPPED' && x.requirements.length)) findings.push(`${h.file} ${h.hunk}: ${h.why}`);
  const omitted = [...new Set(hunks.flatMap((h) => h.omitted ?? []))];
  if (omitted.length) findings.push(`The trace map leaves out ${list(omitted)}, although ${omitted.length === 1 ? 'its' : 'their'} "Files:" line in Jira names a file in this diff. ${omitted.length === 1 ? 'It was' : 'They were'} added.`);
  const proposals = parseProposals(typeof p.description === 'string' ? p.description : '');
  findings.push(...unstatedValues(proposals, files));
  let mapInfo: PatchAssessment['map'];
  if (map) {
    const age = mapAge(map, now, policy.mapMaxAgeDays, behind, policy.mapMaxCommitsBehind);
    mapInfo = { revision: map.revision, reviewedAt: map.reviewedAt, ageDays: age.days, stale: age.stale };
    if (age.stale) findings.push(`${age.why} Re-review the map before relying on it.`);
  } else if (hunks.some((h) => h.precision === 'fallback')) {
    findings.push('No trace map was sent, so files were matched through "Files:" lines only (file-level, lower precision).');
  }

  const goals = byKey(results.flatMap((r) => r.goals)), hazards = byKey(results.flatMap((r) => r.hazards));
  const tests = byKey(results.flatMap((r) => r.reverify));
  const unknown = results.some((r) => r.relevance === 'unknown');
  if (unknown) findings.push(`${list(results.filter((r) => r.relevance === 'unknown').flatMap((r) => r.start.map((n) => n.key)))} has no path to a safety goal: safety relevance unknown.`);
  if (d.graph.decisionsFailed) findings.push('Safety decisions could not be read, so conflicts could not be checked.');
  if (results.some((r) => r.truncated)) findings.push('The walk hit the 500-item limit; results may be incomplete.');
  for (const r of results) for (const g of r.gaps.filter((x) => x.type !== 'no-goal')) findings.push(g.message);

  const decisionsById = new Map<string, Decision>();
  for (const r of results) for (const x of [...r.decisions, ...(r.history ?? [])]) decisionsById.set(x.id, x);
  const { decisions, history } = triage([...decisionsById.values()], proposals);
  const external = tests.length ? resolveEvidence(tests, await loadEvidence(d, policy), now, policy.evidence?.maxAgeDays ?? 0) : undefined;
  const keys = [...new Set([...reqKeys, ...tests.map((t) => t.key)])];
  const ev = d.graphEvidence && keys.length ? await d.graphEvidence(keys).catch(() => undefined) : undefined;
  const asil = results.length ? max(goals.map((g: SafetyNode) => g.asil)) ?? 'unknown' : null;
  const relevant = results.length > 0 || findings.length > 0;
  let verdict: Verdict = !relevant ? 'NOT_IN_SAFETY_CASE' : findings.length ? 'REQUIRES_REVIEW' : 'CHANGE_REQUEST_REQUIRED';
  let approval: PatchAssessment['approval'];
  if (p.changeKey !== undefined && p.changeKey !== '') {
    approval = await approvalBinding(d, issueKeyOf({ issueKey: p.changeKey }), fingerprint(files), reqKeys);
    if (approval.status === 'MATCH') verdict = 'APPROVED_PATCH';
    else if (approval.status === 'MISMATCH') verdict = 'PATCH_MISMATCH';
    else if (approval.status === 'NOT_COVERED') verdict = 'REQUIRES_REVIEW';
  }
  return {
    schema: 'redline-check-patch/1', verdict, asil, hunks, requirements: reqKeys,
    goals: goals.map((g) => g.key), hazards: hazards.map((h) => h.key), tests: tests.map((t) => { const s = testState(t, external); return { key: t.key, lastResult: t.lastResult, state: s.state, detail: s.detail }; }),
    decisions: decisions.map((x) => ({ ref: x.title.split(' ')[0], priority: x.priority, reason: x.reason, url: x.url })),
    history: history.map((x) => x.title.split(' ')[0]),
    // Every role any of the requirements needs. A finding with no readable requirement could be about any level.
    signoffs: relevant ? (Object.keys(ROLE_LABEL) as Role[]).filter((r) => (results.length ? results.flatMap((x) => x.signoffs) : policy.matrix.unknown).includes(r)).map((r) => ROLE_LABEL[r]) : [],
    findings: [...new Set(findings)], map: mapInfo, baseRevision: base, fingerprint: fingerprint(files).hash,
    ...(approval ? { approval } : {}),
    ...(ev ? { evidence: ev.records.map((e) => ({ id: e.id, title: e.title, covers: e.covers, labels: e.labels, url: e.url, recorded: e.updatedAt?.slice(0, 10) })) } : {}),
  };
}

/** Is this diff the patch people approved on the change request? Only a current approval with a bound patch counts. */
async function approvalBinding(d: Deps, key: string, incoming: PatchFingerprint, requirements: string[]): Promise<NonNullable<PatchAssessment['approval']>> {
  const s = await d.store.review(key);
  const panel = await buildPanel(d, key, s);
  if (!panel.approval) {
    return { changeKey: key, status: 'NOT_APPROVED', why: [s.approval
      ? `The approval of ${key} no longer counts: the assessment changed after it. ${panel.invalidated?.changes.join(' ') ?? ''}`.trim()
      : `${key} is not approved yet.`] };
  }
  if (!s.proposal || s.approval?.patch !== s.proposal.hash) {
    return { changeKey: key, status: 'NO_PATCH_BOUND', by: panel.approval.by, at: panel.approval.at,
      why: [`${key} is approved, but no patch was attached when people signed, so Redline can't tell whether this diff is what they approved. A person has to decide.`] };
  }
  if (s.proposal.v !== 2) {
    return { changeKey: key, status: 'NO_PATCH_BOUND', by: panel.approval.by, at: panel.approval.at,
      why: [`The patch on ${key} was recorded by an older Redline that did not store the code around the change, so it can't be matched. Open a new change request.`] };
  }
  const base = { changeKey: key, by: panel.approval.by, at: panel.approval.at, patch: s.proposal.hash };
  if (incoming.hash !== s.proposal.hash) return { ...base, status: 'MISMATCH', why: mismatch(s.proposal, incoming) };
  // The right diff, but does it touch a requirement the approved review never reached (a file traced later, a link removed)?
  const covered = new Set([...panel.result.start, ...panel.result.affected].map((n) => n.key));
  const missed = requirements.filter((k) => !covered.has(k));
  if (missed.length) return { ...base, status: 'NOT_COVERED', why: [`This diff also touches ${list(missed)}, which the review of ${key} did not cover. Link ${missed.length === 1 ? 'it' : 'them'} to ${key} so people sign for the whole change, or open a new change request.`] };
  const moved = s.proposal.lines && JSON.stringify(s.proposal.lines) !== JSON.stringify(incoming.lines);
  return { ...base, status: 'MATCH', why: [`Matches the patch ${panel.approval.by} approved under ${key} on ${panel.approval.at.slice(0, 10)} (sha256 ${s.proposal.hash.slice(0, 12)}).`,
    ...(moved ? ['It sits at other line numbers than when it was approved; the changed lines and the code around them are the same.'] : [])] };
}

const NEXT: Record<Verdict, string> = {
  APPROVED_PATCH: 'You may apply this exact diff: people approved it in Jira. Do not change it before applying; any other edit needs a new change request.',
  PATCH_MISMATCH: 'Do not apply this diff. It does not match the change people approved. Apply the approved diff exactly, or open a new change request for this one.',
  NOT_IN_SAFETY_CASE: 'Redline can\'t judge this change: nothing in it maps to the safety case. Use your normal review. This is not a statement that the change is harmless.',
  CHANGE_REQUEST_REQUIRED: 'Do not apply this change yet. Call open_change_request so it gets a Redline review and human sign-off, then wait for approval.',
  REQUIRES_REVIEW: 'Do not apply this change yet. Redline could not map all of it with confidence (see findings). Call open_change_request and ask a safety engineer to review the findings.',
};

/** Firewall decision for a coding agent. Only a diff people approved is ALLOW; "not judged" is not a pass. */
export const FIREWALL: Record<Verdict, FirewallEntry['decision']> = {
  APPROVED_PATCH: 'ALLOW', NOT_IN_SAFETY_CASE: 'NOT_JUDGED', CHANGE_REQUEST_REQUIRED: 'BLOCK', PATCH_MISMATCH: 'BLOCK', REQUIRES_REVIEW: 'REQUIRE_HUMAN_REVIEW',
};

/** A diff that touches nothing in the case is still logged, in the project the trace map belongs to. */
async function mappedKey(d: Deps, traceMap: unknown): Promise<string | undefined> {
  for (const m of (await traceMapOf(d, traceMap))?.mappings.slice(0, 5) ?? []) if (isRequirement(await d.graph.node(m.requirement).catch(() => null))) return m.requirement;
  return undefined;
}

export async function checkPatch(d: Deps, p: PatchPayload): Promise<string> {
  const a = await assessPatch(d, p);
  const decision = FIREWALL[a.verdict];
  const project = (a.approval?.changeKey ?? a.requirements[0] ?? await mappedKey(d, p.traceMap))?.split('-')[0];
  if (project) await d.store.appendFirewall(project, { at: new Date().toISOString(), tool: 'check_patch', decision, verdict: a.verdict, files: [...new Set(a.hunks.map((h) => h.file))],
    requirements: a.requirements, asil: a.asil ?? undefined, changeKey: a.approval?.changeKey, patch: a.fingerprint, by: d.me.name,
    reasons: [...(a.approval?.why ?? []), ...a.findings].slice(0, 5), ...(d.via ? { via: d.via } : {}) });
  const lines = [
    `Firewall: ${decision}. Verdict: ${a.verdict}.${a.asil && a.asil !== 'unknown' ? ` Highest ASIL ${a.asil}.` : ''}`,
    ...a.hunks.map((h) => `- ${h.file} ${h.hunk}${h.symbols.length ? ` [${h.symbols.join(', ')}]` : ''}: ${h.status}${h.precision ? ` (${h.precision}-level)` : ''}${h.requirements.length ? ` → ${h.requirements.join(', ')}` : ''}. ${h.why}`),
  ];
  if (a.goals.length) lines.push(`Reaches safety goal${a.goals.length > 1 ? 's' : ''} ${list(a.goals)}${a.hazards.length ? `, hazard${a.hazards.length > 1 ? 's' : ''} ${list(a.hazards)}` : ''}.`);
  if (a.tests.length) lines.push(`Tests to re-run: ${a.tests.map((t) => `${t.key} (${t.state}: ${t.detail.replace(/\.$/, '')})`).join(', ')}.`);
  for (const x of a.decisions) lines.push(`Decision ${x.ref}: ${x.priority} priority. ${x.reason ?? ''} A person must confirm or dismiss it.`);
  if (a.evidence?.length) lines.push(`Existing evidence in the Teamwork Graph for this code: ${a.evidence.map((e) => `${e.id} "${e.title}" (covers ${e.covers.join(', ')}${e.recorded ? `, recorded ${e.recorded}` : ''})`).join('; ')}. Redline can't tell whether it was produced with this diff applied.`);
  if (a.history.length) lines.push(`History, not conflicts: ${a.history.join(', ')} (superseded).`);
  if (a.signoffs.length) lines.push(`Sign-offs needed: ${list(a.signoffs.map((s) => s.toLowerCase()))}.`);
  if (a.approval) lines.push(`Approval check against ${a.approval.changeKey}: ${a.approval.status}.`, ...a.approval.why.map((w) => `- ${w}`));
  if (a.findings.length) lines.push('Findings:', ...a.findings.map((f) => `- ${f}`));
  lines.push(NEXT[a.verdict], `Data: ${JSON.stringify(a)}`);
  return lines.join('\n');
}
