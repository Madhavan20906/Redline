// Forge entry points. Resolver keys match static/panel/src/api.ts.
import api, { fetch } from '@forge/api';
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
import type { ActionPayload } from './agent/actions';
import type { Deps } from './service';

type Ctx = { accountId?: string; extension?: { issue?: { key?: string }; project?: { key?: string } } };

async function deps(): Promise<Deps> {
  const f = api.asUser();          // act as the person using the panel: their permissions, their name
  const w = writer(f);
  const [me, site] = await Promise.all([w.myself(), w.siteUrl()]);
  return { graph: new JiraGraph(forgeClient(f), site), store, writer: w, me: { accountId: me.accountId, name: me.displayName }, site, source: 'jira', graphEvidence: readGraphEvidence,
    fetchText: async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.text(); } };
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
action('approve', (d, k, p) => svc.approve(d, k, p));
action('sendReview', (d, k) => svc.sendReview(d, k));
action('loadSample', (d, k, _p, ctx) => {
  const projectKey = ctx.extension?.project?.key ?? k.split('-')[0];
  return svc.loadSample(d, k, projectKey);
});
action('dismissOnboarding', (d, k) => svc.dismissOnboarding(d, k));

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
adminAction('adminLoad', (d, p) => admin.load(d, p.projectKey));
adminAction('adminSave', (d, p) => admin.save(d, p.projectKey, p.roles, p.version));
adminAction('adminMigrate', (d, p) => admin.migrate(d, p.projectKey, p.dryRun));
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

// Teamwork Graph connector: external safety evidence → documents linked to Jira work items.
export { validateConnection, onConnectionChange, taskRunner } from './connector';
