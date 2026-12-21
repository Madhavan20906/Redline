// Predictive and historical answers, shared by Rovo, MCP and the admin tool runner:
// what-if simulation, "why was this approved and what changed since", project health, the agent firewall log,
// and sealed evidence packages anyone can verify.
import { RedlineError } from '../engine/walk';
import { parseEdits, simulate } from '../engine/simulate';
import { safetyMetrics } from '../engine/metrics';
import { compare, describe, ENGINE_VERSION } from '../engine/assessment';
import { seal, verifyChain, verifySeal } from '../engine/provenance';
import { buildPanel, policyFor } from '../service';
import type { Deps } from '../service';
import { signoffRows } from '../panel/view';
import { ROLE_LABEL } from '../engine/signoffs';
import { testState } from '../engine/evidence';
import { decisionRef, list } from '../report/text';
import { issueKeyOf, projectKeyOf } from './actions';
import type { ActionPayload } from './actions';

export interface InsightPayload extends ActionPayload { edits?: unknown; evidence?: unknown }

// ---- What-if simulation ----

export async function simulateChange(d: Deps, p: InsightPayload): Promise<string> {
  const key = issueKeyOf(p);
  const policy = await policyFor(d, key.split('-')[0]);
  const s = await simulate(d.graph, key, parseEdits(p.edits), { matrix: policy.matrix });
  const line = (label: string, x: { added: string[]; removed: string[] }) =>
    x.added.length || x.removed.length ? `- ${label}: ${[x.added.length ? `+ ${x.added.join(', ')}` : '', x.removed.length ? `− ${x.removed.join(', ')}` : ''].filter(Boolean).join('; ')}` : '';
  const out = [
    `Simulation for ${key} (nothing was changed in Jira). Edits: ${s.edits.map((e) => e.op === 'set' ? `set ${e.parameter} = ${e.value} ${e.unit}` : e.op === 'remove' ? `remove ${e.key}` : e.op === 'asil' ? `asil ${e.key} ${e.asil ?? 'unknown'}` : `${e.op} ${e.a} ${e.b}`).join('; ')}.`,
    `ASIL: ${s.asil.before} → ${s.asil.after}${s.asil.direction === 'same' ? ' (unchanged)' : ''}.`,
    ...s.risk.map((r) => `• ${r}`),
    line('Safety goals', s.goals), line('Hazards', s.hazards), line('Affected requirements', s.requirements), line('Tests to re-run', s.tests), line('Sign-offs', s.signoffs),
    ...s.gaps.added.map((g) => `- New gap: ${g}`), ...s.gaps.removed.map((g) => `- Gap resolved: ${g}`),
    ...s.lostTraceability.map((g) => `- Loses traceability: ${g}`), ...s.invalidTests.map((t) => `- Invalid test: ${t}`),
    'This is a deterministic what-if on the current safety case. Making the change still needs a change request, a Redline review and human sign-off.',
    `Data: ${JSON.stringify({ ...s, before: summary(s.before), after: summary(s.after) })}`,
  ];
  return out.filter(Boolean).join('\n');
}
const summary = (r: { highestAsil?: string; relevance: string; goals: { key: string }[]; hazards: { key: string }[]; affected: { key: string }[]; reverify: { key: string }[]; signoffs: string[]; gaps: unknown[] }) =>
  ({ asil: r.highestAsil ?? null, relevance: r.relevance, goals: r.goals.map((n) => n.key), hazards: r.hazards.map((n) => n.key), requirements: r.affected.map((n) => n.key), tests: r.reverify.map((n) => n.key), signoffs: r.signoffs, gaps: r.gaps.length });

// ---- Why was this approved, and what has changed since ----

export async function explainApproval(d: Deps, p: ActionPayload): Promise<string> {
  const key = issueKeyOf(p);
  const s = await d.store.review(key);
  const panel = await buildPanel(d, key, s);
  const trail = await d.store.audit(key);
  const chainCheck = verifyChain(trail);
  // Older entries name a decision by its page id; people know it by its ref.
  const refs = new Map([...panel.result.decisions, ...(panel.result.history ?? [])].map((x) => [x.id, decisionRef(x.title)]));
  const detail = (e: { detail?: string }) => (e.detail ?? '').replace(/^[^:]+/, (id) => refs.get(id) ?? id);
  if (!s.approval) {
    return [`${key} has not been approved in Redline.`, trail.length ? `Recorded so far: ${trail.map((e) => `${e.action}${e.role ? ` (${ROLE_LABEL[e.role].toLowerCase()})` : ''} by ${e.name} on ${e.at.slice(0, 10)}`).join('; ')}.` : 'No sign-offs or verdicts recorded.'].join('\n');
  }
  const a = s.approval;
  const out = [`${key} was approved by ${a.by} on ${a.at.slice(0, 10)} against assessment ${a.assessment ?? 'unknown'}${a.patch ? `, bound to patch sha256 ${a.patch.slice(0, 12)}` : ''}.`];
  const signed = trail.filter((e) => e.action === 'sign' && e.assessment === a.assessment);
  out.push(`Why: ${signed.length ? signed.map((e) => `${ROLE_LABEL[e.role!]} signed by ${e.name} on ${e.at.slice(0, 10)}`).join('; ') : 'no sign-offs against that assessment are in the trail'}.`);
  const verdicts = trail.filter((e) => e.action === 'verdict');
  if (verdicts.length) out.push(`Decision verdicts: ${verdicts.map((e) => `${detail(e)} by ${e.name}`).join('; ')}.`);
  const reruns = trail.filter((e) => e.action === 'accept-rerun' && e.assessment === a.assessment);
  if (reruns.length) out.push(`Accepted without a current test result, to be re-run before release: ${reruns.map((e) => `${e.detail} by ${e.name}`).join('; ')}.`);
  if (a.snapshot) out.push(`It covered: ASIL ${a.snapshot.asil}; goals ${list(a.snapshot.goals) || 'none'}; hazards ${list(a.snapshot.hazards) || 'none'}; requirements ${list(a.snapshot.affected) || 'none'}; tests ${list(a.snapshot.tests) || 'none'}; decisions ${a.snapshot.decisions.length}; sign-offs ${a.snapshot.roles.map((r) => ROLE_LABEL[r as keyof typeof ROLE_LABEL]).join(', ')}.`);
  const now = panel.assessment!;
  if (a.assessment === now.id) out.push('Since then: the safety case gives the same assessment today, so the approval still counts.');
  else {
    const diff = a.snapshot ? describe(compare(a.snapshot, now)) : [];
    out.push(`Since then: the assessment changed (${a.assessment} → ${now.id}), so the approval no longer counts and the change needs signing again.`,
      ...(diff.length ? diff.map((x) => `- ${x}`) : [a.snapshot ? '- The inputs changed (policy, role mapping, evidence or engine).' : '- The approved snapshot was not stored (approved before Redline 4.9), so the exact difference can\'t be listed.']));
  }
  if (d.changelog && a.snapshot) {
    const items = [...new Set([key, ...a.snapshot.goals, ...a.snapshot.affected, ...a.snapshot.tests])].slice(0, 20);
    const unread: string[] = [];
    const edits = (await Promise.all(items.map(async (k) => (await d.changelog!(k).catch(() => { unread.push(k); return []; })).filter((c) => c.at > a.at).map((c) => ({ ...c, key: k }))))).flat()
      .sort((x, y) => x.at.localeCompare(y.at));
    out.push(edits.length ? `Jira edits to these items after the approval:\n${edits.slice(0, 15).map((c) => `- ${c.at.slice(0, 10)} ${c.key} ${c.field}: ${c.from ?? '∅'} → ${c.to ?? '∅'} (${c.author})`).join('\n')}${edits.length > 15 ? `\n- …and ${edits.length - 15} more.` : ''}` : unread.length ? 'Jira history: no edits found in the items that could be read.' : 'Jira history: no edits to the approved items since the approval.');
    if (unread.length) out.push(`Jira history could not be read for ${list(unread.sort())}, so edits there may be missing from this answer.`);
  }
  out.push(`Audit trail: ${trail.length} entries; ${chainCheck.ok ? `hash chain intact (${chainCheck.checked} chained${chainCheck.unchained ? `, ${chainCheck.unchained} written before chaining` : ''})` : `HASH CHAIN BROKEN: ${chainCheck.problems.join(' ')}`}.`);
  if (panel.review?.reportUrl) out.push(`Impact report: ${panel.review.reportUrl}`);
  return out.join('\n');
}

// ---- Project health ----

export async function safetyCaseMetrics(d: Deps, p: ActionPayload): Promise<string> {
  const project = projectKeyOf(p);
  if (!d.graph.projectNodes) throw new RedlineError('bad-input', 'Project metrics need the Jira source.');
  const [nodes, changes, policy] = await Promise.all([d.graph.projectNodes(project), d.graph.projectChanges?.(project) ?? [], policyFor(d, project)]);
  if (!nodes.length) return `Project ${project} has no safety-case items yet. Load the sample from the Redline panel, or label your items.`;
  const m = await safetyMetrics(d.graph, project, nodes, changes, { matrix: policy.matrix });
  return [`Safety-case health for ${project}: ${m.items} items, measured from the graph (no estimates).`,
    ...m.metrics.map((x) => `- ${x.label}: ${x.total !== undefined ? `${x.value} of ${x.total} (${x.percent}%)` : x.value}${x.keys.length && x.keys.length <= 25 ? ` → ${x.keys.join(', ')}` : x.keys.length ? ` → ${x.keys.slice(0, 25).join(', ')}, …` : ''}${x.note ? ` ${x.note}` : ''}`),
    ...(m.truncated ? ['The walk hit the 500-item limit; numbers may be incomplete.'] : []),
    `Data: ${JSON.stringify(m)}`].join('\n');
}

// ---- Agent firewall log ----

export async function firewallLog(d: Deps, p: ActionPayload): Promise<string> {
  const project = projectKeyOf(p);
  await d.writer.requireProject(project);
  const log = (await d.store.firewall(project)).slice(-20).reverse();
  if (!log.length) return `No coding-agent requests recorded for ${project} yet.`;
  return [`Last ${log.length} coding-agent requests for ${project} (newest first):`,
    ...log.map((e) => `- ${e.at.slice(0, 16).replace('T', ' ')} ${e.decision} (${e.verdict}) ${e.tool} on ${e.files.join(', ') || 'no files'}${e.asil ? `, ASIL ${e.asil}` : ''}${e.changeKey ? `, under ${e.changeKey}` : ''}${e.via ? ' [run from Redline settings]' : ''}${e.reasons[0] ? `: ${e.reasons[0]}` : ''}`)].join('\n');
}

// ---- Sealed evidence package ----

export async function buildEvidencePackage(d: Deps, key: string) {
  const s = await d.store.review(key);
  const panel = await buildPanel(d, key, s);
  const trail = await d.store.audit(key);
  const r = panel.result;
  return seal({
    schema: 'redline-evidence/1' as const,
    change: { key, site: d.site },
    generatedAt: new Date().toISOString(), generatedBy: d.me.name, engine: ENGINE_VERSION,
    assessment: panel.assessment!,
    policy: panel.policy, roleMap: panel.roleMap,
    impact: { relevance: r.relevance, asil: r.highestAsil ?? null, start: r.start.map((n) => n.key),
      hazards: r.hazards.map((n) => ({ key: n.key, summary: n.summary })), goals: r.goals.map((n) => ({ key: n.key, summary: n.summary, asil: n.asil ?? null })),
      requirements: r.affected.map((n) => ({ key: n.key, summary: n.summary, files: n.files ?? [] })),
      tests: r.reverify.map((t) => ({ key: t.key, summary: t.summary, evidence: testState(t, r.evidence), accepted: panel.accepted?.[t.key] ?? null, lastResult: t.lastResult ?? null })),
      gaps: r.gaps, links: r.links ?? [], truncated: r.truncated, visited: r.visitedCount, computedAt: r.computedAt },
    decisions: r.decisions.map((x) => ({ ref: x.title.split(' ')[0], title: x.title, priority: x.priority ?? null, reason: x.reason ?? null, verdict: panel.verdicts[x.id] ?? null, url: x.url ?? null })),
    signoffs: signoffRows(panel).map((x) => ({ role: x.role, label: x.label, signed: x.signed ? { by: x.signed.by, at: x.signed.at } : null })),
    approval: panel.approval ?? null,
    patch: s.proposal ? { sha256: s.proposal.hash, files: s.proposal.files } : null,
    teamworkGraphEvidence: panel.graphEvidence?.records.map((e) => ({ id: e.id, covers: e.covers })) ?? null,
    audit: trail,
    auditChain: verifyChain(trail),
  });
}

export async function exportEvidence(d: Deps, p: ActionPayload): Promise<string> {
  const key = issueKeyOf(p);
  const pkg = await buildEvidencePackage(d, key);
  await d.store.appendExport(key, { digest: pkg.digest, at: pkg.generatedAt, by: d.me.name, assessment: pkg.assessment.id });
  return [`Evidence package for ${key}: sha256 ${pkg.digest}.`,
    'Save the JSON below as a file. Check it offline with: node scripts/verify-evidence.mjs <file> (recomputes the digest, the assessment id and the audit hash chain). Check that Redline issued it with verify_evidence.',
    JSON.stringify(pkg)].join('\n');
}

export async function verifyEvidence(d: Deps, p: InsightPayload): Promise<string> {
  let pkg: { digest?: string; change?: { key?: string } } & Record<string, unknown>;
  try { pkg = typeof p.evidence === 'string' ? JSON.parse(p.evidence) : p.evidence as typeof pkg; } catch { throw new RedlineError('bad-input', 'Send the evidence package JSON exactly as exported.'); }
  if (!pkg || typeof pkg !== 'object' || pkg.schema !== 'redline-evidence/1') throw new RedlineError('bad-input', 'That is not a Redline evidence package (schema redline-evidence/1).');
  const seal = verifySeal(pkg);
  const key = issueKeyOf({ issueKey: pkg.change?.key });
  const issued = (await d.store.exports(key)).find((e) => e.digest === pkg.digest);
  const chainOk = verifyChain((pkg.audit as never[]) ?? []);
  return [
    seal.ok ? `Integrity: intact. The content matches its digest ${seal.expected.slice(0, 16)}….` : `Integrity: ALTERED. The content hashes to ${seal.expected.slice(0, 16)}…, not the digest it carries (${(seal.found ?? 'none').slice(0, 16)}…).`,
    issued ? `Origin: Redline issued this digest for ${key} on ${issued.at.slice(0, 10)} (by ${issued.by}).` : `Origin: Redline has no record of issuing this digest for ${key}.`,
    `Audit chain inside the package: ${chainOk.ok ? 'intact' : `broken (${chainOk.problems.join(' ')})`}.`,
    seal.ok && issued && chainOk.ok ? 'Verdict: VERIFIED.' : 'Verdict: NOT VERIFIED.',
  ].join('\n');
}

