// Write-side Jira and Confluence calls used by the review flow and the loader.
import { route } from '@forge/api';
import { Fetchers, HttpError } from './graph/client';

async function ok<T>(res: { ok: boolean; status: number; json(): Promise<unknown>; text(): Promise<string> }, what: string): Promise<T> {
  if (!res.ok) throw new HttpError(res.status, what, await res.text().catch(() => ''));
  return res.status === 204 ? (undefined as T) : ((await res.json().catch(() => undefined)) as T);
}
const post = (body: unknown) => ({ method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) });
const put = (body: unknown) => ({ ...post(body), method: 'PUT' });

export function writer(f: Fetchers) {
  return {
    async myself() {
      return ok<{ accountId: string; displayName: string }>(await f.requestJira(route`/rest/api/3/myself`), 'Reading your profile');
    },
    /** Group names of an account; the server checks these on every sign-off. */
    async groupsOf(accountId: string): Promise<string[]> {
      const r = await ok<{ name: string }[]>(await f.requestJira(route`/rest/api/3/user/groups?accountId=${accountId}`), 'Reading your Jira groups');
      return r.map((g) => g.name);
    },
    /** Reporter and assignee of a work item: the people policy can bar from independent roles. */
    async people(key: string): Promise<{ reporter?: string; assignee?: string }> {
      const r = await ok<{ fields: { reporter?: { accountId: string } | null; assignee?: { accountId: string } | null } }>(
        await f.requestJira(route`/rest/api/3/issue/${key}?fields=reporter,assignee`), `Reading ${key}`);
      return { reporter: r.fields.reporter?.accountId, assignee: r.fields.assignee?.accountId };
    },
    async siteUrl() {
      return (await ok<{ baseUrl: string }>(await f.requestJira(route`/rest/api/3/serverInfo`), 'Reading site info')).baseUrl;
    },
    async comment(key: string, adf: unknown) {
      await ok(await f.requestJira(route`/rest/api/3/issue/${key}/comment`, post({ body: adf })), `Commenting on ${key}`);
    },
    async addLabel(key: string, label: string) {
      await ok(await f.requestJira(route`/rest/api/3/issue/${key}`, put({ update: { labels: [{ add: label }] } })), `Labelling ${key}`);
    },
    async issueTypeId(projectKey: string) {
      const r = await ok<{ issueTypes?: { id: string; name: string; subtask?: boolean }[]; values?: { id: string; name: string; subtask?: boolean }[] }>(
        await f.requestJira(route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes`), `Reading issue types of ${projectKey}`);
      const types = (r.issueTypes ?? r.values ?? []).filter((t) => !t.subtask);
      const pick = types.find((t) => t.name === 'Task') ?? types[0];
      if (!pick) throw new Error(`Project ${projectKey} has no issue type Redline can create.`);
      return pick.id;
    },
    async createIssue(fields: Record<string, unknown>) {
      return (await ok<{ key: string }>(await f.requestJira(route`/rest/api/3/issue`, post({ fields })), `Creating "${fields.summary}"`)).key;
    },
    async issueType(key: string) {
      return (await ok<{ fields: { issuetype: { id: string; subtask?: boolean } } }>(
        await f.requestJira(route`/rest/api/3/issue/${key}?fields=issuetype`), `Reading ${key}`)).fields.issuetype;
    },
    async link(a: string, b: string) {
      await ok(await f.requestJira(route`/rest/api/3/issueLink`, post({ type: { name: 'Relates' }, inwardIssue: { key: a }, outwardIssue: { key: b } })), `Linking ${a} and ${b}`);
    },
    /** globalId makes this idempotent: linking the same page twice updates one link. */
    async remoteLink(key: string, url: string, title: string) {
      await ok(await f.requestJira(route`/rest/api/3/issue/${key}/remotelink`, post({ globalId: url, object: { url, title } })), `Linking ${key} to ${title}`);
    },
    /** The REDLINE space if it exists, else create it, else the first space this user can see. */
    async space(): Promise<{ id: string; key: string }> {
      const find = async (q: URLSearchParams) =>
        (await ok<{ results: { id: string; key: string }[] }>(await f.requestConfluence(route`/wiki/api/v2/spaces?${q}`), 'Listing Confluence spaces')).results[0];
      // First Confluence call: if Confluence was not ticked at install, say how to fix it instead of a bare 403.
      const existing = await find(new URLSearchParams({ keys: 'REDLINE' })).catch((e) => {
        throw new Error(`Redline can't reach Confluence${e instanceof HttpError ? ` (${e.status})` : ''}. If Confluence isn't connected to Redline, open the install link again, tick Confluence and install. Otherwise, check that you can see Confluence spaces.`);
      });
      if (existing) return existing;
      try {
        await ok(await f.requestConfluence(route`/wiki/rest/api/space`, post({ key: 'REDLINE', name: 'Redline Safety', description: { plain: { value: 'Safety decisions and Redline impact reports.', representation: 'plain' } } })), 'Creating the REDLINE space');
        const made = await find(new URLSearchParams({ keys: 'REDLINE' }));
        if (made) return made;
      } catch { /* no permission to create spaces: fall back to any space */ }
      const any = await find(new URLSearchParams({ limit: '1', type: 'global' }));
      if (!any) throw new Error('Redline needs a Confluence space it can write to. Create one, then try again.');
      return any;
    },
    async createPage(spaceId: string, title: string, storage: string) {
      const r = await ok<{ id: string; _links?: { webui?: string; base?: string } }>(await f.requestConfluence(route`/wiki/api/v2/pages`,
        post({ spaceId, status: 'current', title, body: { representation: 'storage', value: storage } })), `Creating page "${title}"`);
      return { id: r.id, webui: r._links?.webui };
    },
    async updatePage(id: string, title: string, storage: string, version: number) {
      await ok(await f.requestConfluence(route`/wiki/api/v2/pages/${id}`,
        put({ id, status: 'current', title, body: { representation: 'storage', value: storage }, version: { number: version, message: 'Updated by Redline' } })), `Updating page "${title}"`);
    },
    /** Current version of a page, or undefined when it was deleted. */
    async pageVersion(id: string): Promise<number | undefined> {
      const res = await f.requestConfluence(route`/wiki/api/v2/pages/${id}`);
      if (res.status === 404) return undefined;
      const r = await ok<{ status?: string; version: { number: number } }>(res, 'Reading the impact report');
      return r.status && r.status !== 'current' ? undefined : r.version.number;
    },
    /** Refuses unless this user can open the project: Redline's own records about it are not public to the site. */
    async requireProject(key: string): Promise<void> {
      await ok(await f.requestJira(route`/rest/api/3/project/${key}`), `Opening project ${key}`);
    },
    /** A page in a space by exact title, with its current version number. */
    async pageByTitle(spaceId: string, title: string): Promise<{ id: string; version: number; webui?: string } | undefined> {
      const r = await ok<{ results: { id: string; version?: { number: number }; _links?: { webui?: string } }[] }>(
        await f.requestConfluence(route`/wiki/api/v2/spaces/${spaceId}/pages?${new URLSearchParams({ title, limit: '1' })}`), `Finding page "${title}"`);
      return r.results[0] ? { id: r.results[0].id, version: r.results[0].version?.number ?? 1, webui: r.results[0]._links?.webui } : undefined;
    },
    /** Work items carrying the sample label (an earlier install may have loaded them): key, summary, project. */
    async sampleIssues(): Promise<{ key: string; summary: string; project: string }[]> {
      const body = { jql: 'labels = "redline-sample" ORDER BY key ASC', fields: ['summary', 'project'], maxResults: 100 };
      const r = await ok<{ issues: { key: string; fields: { summary: string; project: { key: string } } }[] }>(
        await f.requestJira(route`/rest/api/3/search/jql`, post(body)), 'Finding the sample work items');
      return r.issues.map((i) => ({ key: i.key, summary: i.fields.summary, project: i.fields.project.key }));
    },
    async setDescription(key: string, adf: unknown) {
      await ok(await f.requestJira(route`/rest/api/3/issue/${key}`, put({ fields: { description: adf } })), `Updating ${key}`);
    },
    async labelPage(id: string, label: string) {
      await ok(await f.requestConfluence(route`/wiki/rest/api/content/${id}/label`, post([{ prefix: 'global', name: label }])), `Labelling page ${id}`);
    },
  };
}
export type Writer = ReturnType<typeof writer>;
