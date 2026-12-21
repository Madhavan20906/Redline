// Forge entry points. Resolver keys match static/panel/src/api.ts.
import api, { fetch, route } from '@forge/api';
import Resolver from '@forge/resolver';
import { RedlineError } from './engine/walk';
import { forgeClient, HttpError } from './graph/client';
import { JiraGraph } from './graph/jira';
import { writer } from './atlassian';
import { store } from './store';
import * as svc from './service';
import { readGraphEvidence } from './connector/readback';
import * as admin from './admin';
import * as rovo from './agent/actions';
import * as patch from './agent/patch';
import * as insight from './agent/insight';
import type { ActionPayload } from './agent/actions';
import type { Deps } from './service';

type Ctx = { accountId?: string; extension?: { issue?: { key?: string }; project?: { key?: string } } };

async function deps(): Promise<Deps> {
  const f = api.asUser();          // act as the person using the panel: their permissions, their name
  const w = writer(f);
  const [me, site] = await Promise.all([w.myself(), w.siteUrl()]);
  return { graph: new JiraGraph(forgeClient(f), site), store, writer: w, me: { accountId: me.accountId, name: me.displayName }, site, source: 'jira', graphEvidence: readGraphEvidence,
    appGraph: () => new JiraGraph(forgeClient(api.asApp()), site),
    exists: async (key) => (await api.asApp().requestJira(route`/rest/api/3/issue/${key}?fields=summary`)).status !== 404,
    fetchText: async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.text(); },
    changelog: async (key) => {
      if (!/^[A-Z][A-Z0-9_]+-\d+$/.test(key)) return [];
      type Entry = { created: string; author?: { displayName?: string }; items?: { field: string; fromString?: string; toString?: string }[] };
      const all: Entry[] = [];
      for (let last = false; !last;) {
        const r = await f.requestJira(route`/rest/api/3/issue/${key}/changelog?maxResults=100&startAt=${all.length}`);
        if (!r.ok) throw new HttpError(r.status, `Reading the history of ${key}`, '');     // said in the answer, never shown as "no edits"
        const j = await r.json() as { values?: Entry[]; isLast?: boolean };
        all.push(...(j.values ?? []));
        last = j.isLast !== false || !j.values?.length;
      }
      return all.flatMap((h) => (h.items ?? []).map((i) => ({ at: new Date(h.created).toISOString(), author: h.author?.displayName ?? 'someone', field: i.field, from: i.fromString ?? undefined, to: i.toString ?? undefined })));
    } };
}

/** Errors become a message the panel can show; nothing is half-recorded silently. */
export function explain(e: unknown): string {
  if (e instanceof RedlineError) return e.message;
  if (e instanceof HttpError) {
    if (e.status === 401 || e.status === 403) return `${e.what} was refused (${e.status}). Redline acts with your permissions: check you can see this project and the Confluence space, then try again.`;
    if (e.status === 404) return `${e.what}: not found. It may have been deleted or moved.`;
    return e.message;
  }
  return e instanceof Error ? e.message : String(e);
}

const resolver = new Resolver();
function action(name: string, run: (d: Deps, issueKey: string, payload: Record<string, unknown>, ctx: Ctx) => Promise<unknown>) {
  resolver.define(name, async ({ payload, context }) => {
    const ctx = context as Ctx;
    const issueKey = ctx.extension?.issue?.key;
    try {
      if (!issueKey) throw new RedlineError('bad-input', 'Open Redline from a Jira work item.');
      return await run(await deps(), issueKey, (payload ?? {}) as Record<string, unknown>, ctx);
    } catch (e) {
      console.error(`redline ${name} failed`, e);
      return { error: explain(e) };
    }
  });
}

action('load', (d, k) => svc.buildPanel(d, k));
action('sign', (d, k, p) => svc.sign(d, k, p.role, p));
action('verdict', (d, k, p) => svc.verdict(d, k, p.decisionId, p.verdict, p));
action('acceptTest', (d, k, p) => svc.acceptRerun(d, k, p.testKey, p));
action('approve', (d, k, p) => svc.approve(d, k, p));
action('sendReview', (d, k) => svc.sendReview(d, k));
action('loadSample', (d, k, _p, ctx) => {
  const projectKey = ctx.extension?.project?.key ?? k.split('-')[0];
  return svc.loadSample(d, k, projectKey);
});
action('dismissOnboarding', (d, k) => svc.dismissOnboarding(d, k));
action('simulate', (d, k, p) => svc.simulatePanel(d, k, p.edits));

export const panelHandler = resolver.getDefinitions();

// Redline settings: Jira admin page.
const adminResolver = new Resolver();
function adminAction(name: string, run: (d: admin.AdminDeps, payload: Record<string, unknown>) => Promise<unknown>) {
  adminResolver.define(name, async ({ payload }) => {
    try {
      const f = api.asUser();
      const me = await writer(f).myself();
      return await run({ f, store, me: { accountId: me.accountId, name: me.displayName } }, (payload ?? {}) as Record<string, unknown>);
    } catch (e) {
      console.error(`redline admin ${name} failed`, e instanceof Error ? e.message : 'error');
      return { error: explain(e) };
    }
  });
}
adminAction('adminLoad', (d, p) => admin.load(d, p.projectKey, p.groupQuery));
adminAction('adminSaveEvidence', (d, p) => admin.saveEvidence(d, p.projectKey, p.evidence, p.version));
adminAction('adminSave', (d, p) => admin.save(d, p.projectKey, p.roles, p.version));
adminAction('adminMigrate', (d, p) => admin.migrate(d, p.projectKey, p.dryRun));
/** "Run as agent": the MCP tools, run from the settings page with the admin's own permissions, output shown verbatim. */
const RUNNABLE: Record<string, (d: Deps, p: Record<string, unknown>) => Promise<string>> = {
  check_change: (d, p) => rovo.checkChange(d, p), check_patch: (d, p) => patch.checkPatch(d, p), simulate_change: (d, p) => insight.simulateChange(d, p),
  validate_release_readiness: (d, p) => rovo.releaseReadiness(d, p), get_traceability_chain: (d, p) => rovo.traceabilityChain(d, p),
  explain_approval: (d, p) => insight.explainApproval(d, p), safety_case_metrics: (d, p) => insight.safetyCaseMetrics(d, p),
  agent_firewall_log: (d, p) => insight.firewallLog(d, p), export_evidence: (d, p) => insight.exportEvidence(d, p), verify_evidence: (d, p) => insight.verifyEvidence(d, p),
};
adminAction('adminRun', async (d, p) => {
  await admin.requireAdmin(d.f);
  const tool = String(p.tool ?? '');
  if (!RUNNABLE[tool]) throw new RedlineError('bad-input', `Unknown tool ${tool}.`);
  const started = Date.now();
  const text = await RUNNABLE[tool]({ ...(await deps()), via: 'runner' }, (p.input ?? {}) as Record<string, unknown>);
  return { tool, text, ms: Date.now() - started };
});
adminAction('adminUpgradeSample', async (d) => {
  await admin.requireAdmin(d.f);
  const w = writer(d.f);
  return svc.upgradeSample({ graph: null as never, store, writer: w, me: d.me, site: await w.siteUrl() });
});
export const adminHandler = adminResolver.getDefinitions();

/** Rovo actions: same deps, as the person chatting. Errors come back as text the agent can relay. */
function rovoAction(name: string, run: (d: Deps, p: ActionPayload) => Promise<string>) {
  return async (payload: ActionPayload) => {
    try {
      return await run(await deps(), payload ?? {});
    } catch (e) {
      console.error(`redline ${name} failed`, e);
      return `Redline could not finish: ${explain(e)}`;
    }
  };
}

export const analyzeImpact = rovoAction('analyze-impact', rovo.analyzeImpact);
export const requiredSignoffs = rovoAction('required-signoffs', rovo.requiredSignoffs);
export const findSafetyGaps = rovoAction('find-safety-gaps', rovo.findSafetyGaps);
export const publishImpactReport = rovoAction('publish-impact-report', rovo.publishImpactReport);

// MCP tools (rovo:mcp): the same actions, for coding agents.
export const getSafetyContext = rovoAction('get_safety_context', rovo.getSafetyContext);
export const checkChange = rovoAction('check_change', rovo.checkChange);
export const openChangeRequest = rovoAction('open_change_request', rovo.openChangeRequest);
export const checkPatch = rovoAction('check_patch', patch.checkPatch);
export const releaseReadiness = rovoAction('release-readiness', rovo.releaseReadiness);
export const investigateDecisions = rovoAction('investigate-decisions', rovo.investigateDecisions);
export const traceabilityChain = rovoAction('traceability-chain', rovo.traceabilityChain);
export const safetyPolicy = rovoAction('safety-policy', rovo.safetyPolicy);
export const simulateChange = rovoAction('simulate_change', insight.simulateChange);
export const explainApproval = rovoAction('explain_approval', insight.explainApproval);
export const safetyCaseMetrics = rovoAction('safety_case_metrics', insight.safetyCaseMetrics);
export const agentFirewallLog = rovoAction('agent_firewall_log', insight.firewallLog);
export const exportEvidence = rovoAction('export_evidence', insight.exportEvidence);
export const verifyEvidence = rovoAction('verify_evidence', insight.verifyEvidence);

// Teamwork Graph connector: external safety evidence → documents linked to Jira work items.
export { validateConnection, onConnectionChange, taskRunner } from './connector';
