// Cloudflare Worker for the "Redline Reviewer" agent connector. Verifies the Forge Invocation Token,
// then runs the shared engine over Jira REST with the tokens Forge sends. Stores nothing, calls no LLM.
import { atlassianClient, HttpError } from '../../src/graph/http';
import { handleRpc } from '../../src/remote/a2a';
import { FitError, Jwk, verifyFit } from '../../src/remote/fit';
import { reviewForAgent } from '../../src/remote/review';

interface Env { APP_ID: string; GIT_SHA?: string }

const JWKS_URL = 'https://forge.cdn.prod.atlassian-dev.net/.well-known/jwks.json';
let jwksCache: { keys: Jwk[]; at: number } | undefined;
async function jwks(refresh: boolean): Promise<Jwk[]> {
  if (!refresh && jwksCache && Date.now() - jwksCache.at < 600_000) return jwksCache.keys;
  const res = await fetch(JWKS_URL);
  if (!res.ok) throw new FitError(`JWKS fetch failed (${res.status})`);
  jwksCache = { keys: ((await res.json()) as { keys: Jwk[] }).keys, at: Date.now() };
  return jwksCache.keys;
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (req.method === 'GET' && url.pathname === '/health') return json({ ok: true, version: env.GIT_SHA ?? 'dev' });
    if (req.method !== 'POST' || url.pathname !== '/a2a') return json({ error: 'not found' }, 404);

    const started = Date.now();
    let claims;
    try {
      claims = await verifyFit(req.headers.get('authorization'), { appId: env.APP_ID, jwks });
    } catch (e) {
      console.log(JSON.stringify({ event: 'fit-rejected', reason: e instanceof Error ? e.message : 'error' }));
      return json({ error: 'unauthorized' }, 401);
    }
    const cloudId = claims.context?.cloudId ?? '';
    if (!/^[0-9a-f-]{36}$/i.test(cloudId)) return json({ error: 'no cloud id' }, 400);
    const jiraBase = (claims.app?.tenantApiBaseUrl ?? `https://api.atlassian.com/ex/jira/${cloudId}`).replace(/\/+$/, '');
    const confluenceBase = `https://api.atlassian.com/ex/confluence/${cloudId}`;
    const userToken = req.headers.get('x-forge-oauth-user');
    const systemToken = req.headers.get('x-forge-oauth-system');
    const readToken = userToken ?? systemToken;     // reads as the assigning user: only what they can see
    const writeToken = systemToken ?? userToken;    // the comment is posted as Redline
    if (!readToken || !writeToken) return json({ error: 'no app token' }, 400);

    const call = (base: string, token: string, path: string, init: RequestInit = {}) =>
      fetch(base + path, { ...init, headers: { authorization: `Bearer ${token}`, accept: 'application/json', 'content-type': 'application/json' } });
    const write = async (path: string, method: string, body: unknown, what: string) => {
      const res = await call(jiraBase, writeToken, path, { method, body: JSON.stringify(body) });
      if (!res.ok) throw new HttpError(res.status, what, await res.text().catch(() => ''));
    };
    const client = atlassianClient((product, path) => call(product === 'jira' ? jiraBase : confluenceBase, readToken, path));
    const writer = {
      comment: (key: string, adf: unknown) => write(`/rest/api/3/issue/${encodeURIComponent(key)}/comment`, 'POST', { body: adf }, `Commenting on ${key}`),
      addLabel: (key: string, label: string) => write(`/rest/api/3/issue/${encodeURIComponent(key)}`, 'PUT', { update: { labels: [{ add: label }] } }, `Labelling ${key}`),
    };

    const body = await req.text();
    const res = await handleRpc(body, {
      review: (inv) => reviewForAgent(inv, { client, writer, site: claims.context?.siteUrl }),
      newId: () => crypto.randomUUID(),
      now: () => new Date().toISOString(),
    });
    // Never log tokens or issue text: method, timing, environment and the API host only.
    let method = 'unknown';
    try { method = String(JSON.parse(body).method); } catch { /* parse error already answered */ }
    console.log(JSON.stringify({ event: 'rpc', method, ms: Date.now() - started, env: claims.app?.environment?.type, apiBase: new URL(jiraBase).host + new URL(jiraBase).pathname.replace(cloudId, '<cloud>') , error: 'error' in res ? res.error.code : undefined }));
    return json(res);
  },
};
