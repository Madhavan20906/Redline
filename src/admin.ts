// Redline settings (Jira admin page): map sign-off roles to Jira groups per project. Versioned; Jira admins only.
import { route } from '@forge/api';
import { RedlineError } from './engine/walk';
import { Role } from './engine/model';
import { RoleMap, SafetyPolicy } from './engine/policy';
import { checkEvidenceUrl, EvidenceSource } from './engine/evidence';
import { policyFor } from './service';
import { labelFindings, propertyFromLabels, readTyped, SAFETY_PROPERTY, SafetyProperty } from './engine/schema';
import { Fetchers, HttpError } from './graph/client';
import type { store as realStore } from './store';

export const ROLES: Role[] = ['owner', 'safety-engineer', 'safety-manager'];
const PROJECT = /^[A-Z][A-Z0-9_]{0,19}$/;

async function json<T>(res: { ok: boolean; status: number; json(): Promise<unknown>; text(): Promise<string> }, what: string): Promise<T> {
  if (!res.ok) throw new HttpError(res.status, what, await res.text().catch(() => ''));
  return (await res.json()) as T;
}

export interface AdminDeps {
  f: Fetchers;
  store: Pick<typeof realStore, 'roles' | 'saveRoles' | 'policy' | 'savePolicy' | 'sample'>;
  me: { accountId: string; name: string };
}

/** Server-side check: the module is admin-only in Jira, but the resolver re-checks rather than trust that. */
export async function requireAdmin(f: Fetchers) {
  const r = await json<{ permissions: Record<string, { havePermission: boolean }> }>(
    await f.requestJira(route`/rest/api/3/mypermissions?permissions=ADMINISTER`), 'Checking your Jira admin permission');
  if (!r.permissions.ADMINISTER?.havePermission) throw new RedlineError('forbidden', 'Only Jira admins can change Redline settings.');
}

async function allProjects(f: Fetchers) {
  const out: { key: string; name: string }[] = [];
  for (let last = false; !last && out.length < 5000;) {
    const page = await json<{ values: { key: string; name: string }[]; isLast?: boolean }>(
      await f.requestJira(route`/rest/api/3/project/search?maxResults=100&orderBy=key&startAt=${out.length}`), 'Listing projects');
    out.push(...page.values.map((p) => ({ key: p.key, name: p.name })));
    last = page.isLast !== false || !page.values.length;
  }
  return out;
}

/** groupQuery: Jira returns at most 100 groups at a time, so larger sites search by name. */
export async function load(d: AdminDeps, projectKey?: unknown, groupQuery?: unknown) {
  await requireAdmin(d.f);
  const query = typeof groupQuery === 'string' ? groupQuery.trim().slice(0, 100) : '';
  const [projects, groups, sample] = await Promise.all([
    allProjects(d.f),
    json<{ groups: { name: string }[]; total?: number }>(await d.f.requestJira(route`/rest/api/3/groups/picker?maxResults=100&caseInsensitive=true&query=${query}`), 'Listing groups'),
    d.store.sample(),
  ]);
  const first = projects.find((p) => p.key === sample?.projectKey) ?? projects[0];     // the project people are most likely here for
  const key = typeof projectKey === 'string' && PROJECT.test(projectKey) ? projectKey : first?.key;
  const policy = key ? await policyFor(d, key) : undefined;
  return {
    projects,
    groups: groups.groups.map((g) => g.name).sort((a, b) => a.localeCompare(b)),
    groupTotal: groups.total ?? groups.groups.length,
    policy: policy ? { version: policy.version, name: policy.name, evidence: policy.evidence ?? null } : null,
    projectKey: key,
    map: key ? (await d.store.roles(key)) ?? null : null,
    setup: key ? await setupState(d, key) : null,
  };
}

/** Adoption checklist, from stored state only. "Agent requests" proves MCP tools are on and used; Redline can't read the toggle itself. */
async function setupState(d: AdminDeps, key: string) {
  const s = d.store as Partial<typeof realStore>;
  const [map, sample, agent, connections] = await Promise.all([d.store.roles(key), s.sample?.(), s.firewall?.(key), s.connections?.()]);
  return { roles: !!map || sample?.projectKey === key, rolesFromSample: !map && sample?.projectKey === key, sample: !!sample, sampleProject: sample?.projectKey, sampleChange: sample?.changeKey,
    agentRequests: agent?.filter((e) => !e.via).length ?? 0, lastAgentRequest: agent?.filter((e) => !e.via).at(-1)?.at, connector: (connections ?? 0) > 0 };
}

/** Strict: exactly the three roles, group names only (≤ 20 per role), at least one group per role. */
export function parseRoles(input: unknown): RoleMap['roles'] {
  const x = input as Record<string, unknown>;
  if (!x || typeof x !== 'object') throw new RedlineError('bad-input', 'Send a group list for each role.');
  const out = {} as RoleMap['roles'];
  for (const r of ROLES) {
    const g = x[r];
    if (!Array.isArray(g) || !g.length || g.length > 20 || g.some((n) => typeof n !== 'string' || !n.trim() || n.length > 255)) {
      throw new RedlineError('bad-input', `Pick between 1 and 20 Jira groups for ${r}.`);
    }
    out[r] = { groups: [...new Set((g as string[]).map((n) => n.trim()))], users: [] };
  }
  return out;
}

export async function save(d: AdminDeps, projectKey: unknown, roles: unknown, expectedVersion: unknown) {
  await requireAdmin(d.f);
  if (typeof projectKey !== 'string' || !PROJECT.test(projectKey)) throw new RedlineError('bad-input', 'Which project?');
  const parsed = parseRoles(roles);
  const prev = await d.store.roles(projectKey);
  // Two admins editing at once: the second save is refused instead of silently overwriting the first.
  if ((prev?.version ?? 0) !== expectedVersion) throw new RedlineError('bad-input', 'Someone else changed these roles. Reload and try again.');
  const map: RoleMap = { version: (prev?.version ?? 0) + 1, roles: parsed, by: d.me.name, at: new Date().toISOString() };
  await d.store.saveRoles(projectKey, map);
  console.log('[redline-admin] roles saved', { projectKey, version: map.version });
  return map;
}

/** Strict: up to five named sources, each a public raw GitHub file, and a maximum age in whole days. */
export function parseEvidence(input: unknown): SafetyPolicy['evidence'] {
  const x = input as { maxAgeDays?: unknown; sources?: unknown } | null;
  if (!x || typeof x !== 'object' || !Array.isArray(x.sources) || x.sources.length > 5) throw new RedlineError('bad-input', 'Send at most five evidence sources.');
  if (!x.sources.length) return undefined;
  const age = x.maxAgeDays;
  if (typeof age !== 'number' || !Number.isInteger(age) || age < 1 || age > 3650) throw new RedlineError('bad-input', 'The oldest result that counts must be 1 to 3650 days.');
  const sources = x.sources.map((s: Record<string, unknown>): EvidenceSource => {
    const name = typeof s?.name === 'string' ? s.name.trim() : '', url = typeof s?.url === 'string' ? s.url.trim() : '';
    if (!name || name.length > 60) throw new RedlineError('bad-input', 'Give every evidence source a name of at most 60 characters.');
    if (s.kind !== 'junit' && s.kind !== 'alm') throw new RedlineError('bad-input', `${name}: choose JUnit XML or ALM export.`);
    if (!checkEvidenceUrl(url) || !url.endsWith(s.kind === 'junit' ? '.xml' : '.json')) throw new RedlineError('bad-input', `${name}: use a public https://raw.githubusercontent.com link to ${s.kind === 'junit' ? 'an .xml' : 'a .json'} file.`);
    return { name, kind: s.kind, url };
  });
  if (new Set(sources.map((s) => s.name)).size !== sources.length) throw new RedlineError('bad-input', 'Two evidence sources have the same name.');
  return { maxAgeDays: age, sources };
}

export async function saveEvidence(d: AdminDeps, projectKey: unknown, input: unknown, expectedVersion: unknown) {
  await requireAdmin(d.f);
  if (typeof projectKey !== 'string' || !PROJECT.test(projectKey)) throw new RedlineError('bad-input', 'Which project?');
  const evidence = parseEvidence(input);
  const current = await policyFor(d, projectKey);
  if (current.version !== expectedVersion) throw new RedlineError('bad-input', 'Someone else changed this policy. Reload and try again.');
  const { evidence: _old, ...rest } = current;
  const policy: SafetyPolicy = { ...rest, version: current.version + 1, ...(evidence ? { evidence } : {}) };
  await d.store.savePolicy(projectKey, policy);
  console.log('[redline-admin] evidence sources saved', { projectKey, version: policy.version, sources: evidence?.sources.length ?? 0 });
  return { version: policy.version, name: policy.name, evidence: policy.evidence ?? null };
}

export interface MigrationItem { key: string; labels: string[]; property?: unknown }
export interface MigrationPlan { write: { key: string; property: SafetyProperty }[]; already: string[]; conflicts: string[] }

/** Pure: which items get a typed property from their labels. Existing properties are never overwritten. */
export function planMigration(items: MigrationItem[]): MigrationPlan {
  const plan: MigrationPlan = { write: [], already: [], conflicts: [] };
  for (const it of items) {
    const want = propertyFromLabels(it.labels);
    if (!want) { plan.conflicts.push(...labelFindings(it.labels, it.key)); continue; }
    if (it.property === undefined || it.property === null) { plan.write.push({ key: it.key, property: want }); continue; }
    const t = readTyped(it.property, it.labels, it.key);
    if (t.findings.length) plan.conflicts.push(...t.findings);
    else plan.already.push(it.key);
  }
  return plan;
}

const SAFETY_LABELS = ['safety-hazard', 'safety-goal', 'safety-fsr', 'safety-tsr', 'safety-swreq', 'safety-hwreq', 'safety-test'];
export const MIGRATION_CAP = 500;     // writes per run; a re-run continues where it stopped
const LIST_CAP = 5000;

/** Write the typed property on every labelled item of a project that has none. dryRun: report only. */
export async function migrate(d: AdminDeps, projectKey: unknown, dryRun: unknown) {
  await requireAdmin(d.f);
  if (typeof projectKey !== 'string' || !PROJECT.test(projectKey)) throw new RedlineError('bad-input', 'Which project?');
  const items: MigrationItem[] = [];
  let token: string | undefined;
  do {
    const params = new URLSearchParams({ jql: `project = "${projectKey}" AND labels in (${SAFETY_LABELS.join(',')}) ORDER BY key`, fields: 'labels', properties: SAFETY_PROPERTY, maxResults: '100' });
    if (token) params.set('nextPageToken', token);
    const page = await json<{ issues: { key: string; fields: { labels?: string[] }; properties?: Record<string, unknown> }[]; nextPageToken?: string }>(
      await d.f.requestJira(route`/rest/api/3/search/jql?${params}`), 'Listing safety items');
    items.push(...page.issues.map((i) => ({ key: i.key, labels: i.fields.labels ?? [], property: i.properties?.[SAFETY_PROPERTY] })));
    token = page.nextPageToken;
  } while (token && items.length < LIST_CAP);
  const plan = planMigration(items);
  const more = plan.write.length - MIGRATION_CAP;
  plan.write = plan.write.slice(0, MIGRATION_CAP);
  if (dryRun !== true) {
    for (const w of plan.write) {   // sequential: stays well under Jira rate limits, and a failure stops cleanly
      const res = await d.f.requestJira(route`/rest/api/3/issue/${w.key}/properties/${SAFETY_PROPERTY}`,
        { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(w.property) });
      if (!res.ok) throw new HttpError(res.status, `Writing the typed property on ${w.key}`, await res.text().catch(() => ''));
    }
    console.log('[redline-admin] schema migration', { projectKey, written: plan.write.length, conflicts: plan.conflicts.length });
  }
  const verb = dryRun === true ? 'Would write' : 'Wrote';
  return {
    written: dryRun === true ? 0 : plan.write.length, pending: dryRun === true ? plan.write.length : 0, already: plan.already.length, conflicts: plan.conflicts,
    message: `${verb} the typed property on ${plan.write.length} item(s) in ${projectKey}; ${plan.already.length} already had it${plan.conflicts.length ? `; ${plan.conflicts.length} disagree with their labels (left alone, shown as UNRESOLVED in reviews)` : ''}.${more > 0 ? ` ${more} more need it: run again to continue.` : ''}${items.length >= LIST_CAP ? ` Only the first ${LIST_CAP} items were read.` : ''}`,
  };
}
