// HTTP logic for Jira and Confluence with no Forge imports, so the Forge app and the remote agent
// (Cloudflare Worker) share one implementation. Callers supply how a GET reaches each product.
export interface RawIssue {
  id?: string;
  key: string;
  fields: {
    summary?: string;
    labels?: string[];
    description?: unknown;              // ADF
    assignee?: { accountId: string; displayName: string } | null;
    issuelinks?: { inwardIssue?: { key: string }; outwardIssue?: { key: string } }[];
    project?: { key: string };
  };
  properties?: Record<string, unknown>;   // requested: redline.safety (the typed schema)
}
export interface RawPage { id: string; title: string; storage: string; url?: string; createdAt?: string }

export interface AtlassianClient {
  getIssue(key: string, fields: string[]): Promise<RawIssue | null>;
  searchIssues(jql: string, fields: string[], max?: number): Promise<RawIssue[]>;
  decisionPages(): Promise<RawPage[]>;
}

export class HttpError extends Error {
  constructor(public status: number, public what: string, detail: string) {
    super(`${what} failed (${status})${detail ? `: ${detail.slice(0, 200)}` : ''}`);
  }
}


export interface Res { ok: boolean; status: number; json(): Promise<unknown>; text(): Promise<string> }
/** GET a product path such as /rest/api/3/issue/KEY. Paths are built here with every value encoded. */
export type Get = (product: 'jira' | 'confluence', path: string) => Promise<Res>;

async function json<T>(res: Res, what: string): Promise<T> {
  if (!res.ok) throw new HttpError(res.status, what, await res.text().catch(() => ''));
  return (await res.json()) as T;
}

const enc = encodeURIComponent;

export function atlassianClient(get: Get): AtlassianClient {
  return {
    async getIssue(key, fields) {
      const res = await get('jira', `/rest/api/3/issue/${enc(key)}?fields=${enc(fields.join(','))}&properties=redline.safety`);
      if (res.status === 404) return null;
      return json<RawIssue>(res, `Reading ${key}`);
    },
    async searchIssues(jql, fields, max = 500) {
      const out: RawIssue[] = [];
      let nextPageToken: string | undefined;
      do {
        const params = new URLSearchParams({ jql, fields: fields.join(','), properties: 'redline.safety', maxResults: '100' });
        if (nextPageToken) params.set('nextPageToken', nextPageToken);
        const page = await json<{ issues: RawIssue[]; nextPageToken?: string; isLast?: boolean }>(
          await get('jira', `/rest/api/3/search/jql?${params}`), 'Jira search');
        out.push(...page.issues);
        nextPageToken = page.isLast === false || page.nextPageToken ? page.nextPageToken : undefined;
      } while (nextPageToken && out.length < max);
      return out.slice(0, max);
    },
    async decisionPages() {
      const params = new URLSearchParams({ cql: 'label = "safety-decision" and type = page', expand: 'body.storage,history', limit: '100' });
      const body = await json<{ results: { id: string; title: string; body?: { storage?: { value?: string } }; history?: { createdDate?: string }; _links?: { webui?: string } }[]; _links?: { base?: string } }>(
        await get('confluence', `/wiki/rest/api/content/search?${params}`), 'Confluence search');
      const base = body._links?.base ?? '';
      return body.results.map((p) => ({
        id: p.id, title: p.title, storage: p.body?.storage?.value ?? '',
        url: p._links?.webui ? base + p._links.webui : undefined, createdAt: p.history?.createdDate,
      }));
    },
  };
}
