// Redline settings (Jira admin page): map sign-off roles to Jira groups per project. Versioned; Jira admins only.
import { route } from '@forge/api';
import { RedlineError } from './engine/walk';
import { Role } from './engine/model';
import { RoleMap } from './engine/policy';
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
  store: Pick<typeof realStore, 'roles' | 'saveRoles'>;
  me: { accountId: string; name: string };
}

/** Server-side check: the module is admin-only in Jira, but the resolver re-checks rather than trust that. */
export async function requireAdmin(f: Fetchers) {
  const r = await json<{ permissions: Record<string, { havePermission: boolean }> }>(
    await f.requestJira(route`/rest/api/3/mypermissions?permissions=ADMINISTER`), 'Checking your Jira admin permission');
  if (!r.permissions.ADMINISTER?.havePermission) throw new RedlineError('forbidden', 'Only Jira admins can change Redline settings.');
}

export async function load(d: AdminDeps, projectKey?: unknown) {
  await requireAdmin(d.f);
  const [projects, groups] = await Promise.all([
    json<{ values: { key: string; name: string }[] }>(await d.f.requestJira(route`/rest/api/3/project/search?maxResults=100&orderBy=key`), 'Listing projects'),
    json<{ groups: { name: string }[] }>(await d.f.requestJira(route`/rest/api/3/groups/picker?maxResults=100`), 'Listing groups'),
  ]);
  const key = typeof projectKey === 'string' && PROJECT.test(projectKey) ? projectKey : projects.values[0]?.key;
  return {
    projects: projects.values.map((p) => ({ key: p.key, name: p.name })),
    groups: groups.groups.map((g) => g.name).sort((a, b) => a.localeCompare(b)),
    projectKey: key,
    map: key ? (await d.store.roles(key)) ?? null : null,
  };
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
