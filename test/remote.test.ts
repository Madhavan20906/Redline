import { atlassianClient, Get } from '../src/graph/http';
import { apiBases, FitError, Jwk, verifyFit } from '../src/remote/fit';
import { handleRpc, parseInvocation } from '../src/remote/a2a';
import { reviewForAgent } from '../src/remote/review';
import { fakeSite } from './fixtures';

const APP = 'ari:cloud:ecosystem::app/9a7ea354-1082-49ae-a844-01643cbc58d4';
const b64url = (b: ArrayBuffer | Uint8Array) => Buffer.from(b instanceof Uint8Array ? b : new Uint8Array(b)).toString('base64url');
const part = (o: object) => b64url(new TextEncoder().encode(JSON.stringify(o)));

async function keyPair(kid: string) {
  const k = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const jwk = (await crypto.subtle.exportKey('jwk', k.publicKey)) as Jwk;
  return { privateKey: k.privateKey, jwk: { ...jwk, kid } };
}
async function sign(privateKey: CryptoKey, claims: object, header: object = { alg: 'RS256', kid: 'k1' }) {
  const data = `${part(header)}.${part(claims)}`;
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, new TextEncoder().encode(data));
  return `Bearer ${data}.${b64url(sig)}`;
}

describe('FIT verification', () => {
  const now = 1_800_000_000;
  const good = { iss: 'forge/invocation-token', aud: APP, exp: now + 25, nbf: now - 1, app: { id: APP }, context: { cloudId: 'c1' } };
  let trusted: Awaited<ReturnType<typeof keyPair>>;
  let attacker: Awaited<ReturnType<typeof keyPair>>;
  beforeAll(async () => { trusted = await keyPair('k1'); attacker = await keyPair('k1'); });
  const opts = () => ({ appId: APP, now, jwks: async () => [trusted.jwk] });

  test('accepts a token signed by Atlassian\'s key for this app', async () => {
    expect((await verifyFit(await sign(trusted.privateKey, good), opts())).context?.cloudId).toBe('c1');
  });
  test.each([
    ['missing', async () => null],
    ['not a JWT', async () => 'Bearer nope'],
    ['expired', async () => sign(trusted.privateKey, { ...good, exp: now - 60 })],
    ['wrong audience', async () => sign(trusted.privateKey, { ...good, aud: 'ari:cloud:ecosystem::app/other' })],
    ['wrong app claim', async () => sign(trusted.privateKey, { ...good, app: { id: 'ari:cloud:ecosystem::app/other' } })],
    ['wrong issuer', async () => sign(trusted.privateKey, { ...good, iss: 'someone' })],
    ['forged signature', async () => sign(attacker.privateKey, good)],
    ['alg none', async () => sign(trusted.privateKey, good, { alg: 'none', kid: 'k1' })],
  ])('rejects %s', async (_name, token) => {
    await expect(verifyFit(await token(), opts())).rejects.toBeInstanceOf(FitError);
  });
  test('refetches the key set once when the key id is unknown (rotation)', async () => {
    const seen: boolean[] = [];
    const jwks = async (refresh: boolean) => { seen.push(refresh); return refresh ? [trusted.jwk] : []; };
    await verifyFit(await sign(trusted.privateKey, good), { ...opts(), jwks });
    expect(seen).toEqual([false, true]);
  });
});

/** The fake Jira from the panel tests, served over HTTP paths, so the REST client is what's tested. */
function restGet(failConfluence = false) {
  const site = fakeSite();
  const paths: string[] = [];
  const get: Get = async (product, path) => {
    paths.push(`${product} ${path}`);
    const u = new URL(`https://x${path}`);
    let status = 200;
    let body: unknown;
    if (product === 'jira' && u.pathname.startsWith('/rest/api/3/issue/')) {
      body = await site.client.getIssue(decodeURIComponent(u.pathname.split('/').pop()!), []);
      if (!body) status = 404;
    } else if (product === 'jira' && u.pathname === '/rest/api/3/search/jql') {
      body = { issues: await site.client.searchIssues(u.searchParams.get('jql')!, []), isLast: true };
    } else if (product === 'confluence' && !failConfluence) {
      body = { results: (await site.client.decisionPages()).map((p) => ({ id: p.id, title: p.title, body: { storage: { value: p.storage } }, _links: { webui: `/p/${p.id}` } })), _links: { base: 'https://site/wiki' } };
    } else status = 403;
    return { ok: status < 300, status, json: async () => body, text: async () => (status === 403 ? 'forbidden' : '') };
  };
  return { get, paths, key: site.key };
}
function writer() {
  const calls: string[] = [];
  return { calls, w: { comment: async (k: string, adf: unknown) => { calls.push(`comment ${k} ${JSON.stringify(adf).includes('acc-arjun') ? 'mentions-owner' : ''}`.trim()); }, addLabel: async (k: string, l: string) => { calls.push(`label ${k} ${l}`); } } };
}

describe('Redline Reviewer review over the REST client', () => {
  test('assignment of CR-1: same result as the panel, review posted, never signs', async () => {
    const { get, paths, key } = restGet();
    const { calls, w } = writer();
    const t = await reviewForAgent({ invocationType: 'ISSUE_ASSIGNMENT', issueKey: key('CR-1'), text: '' }, { client: atlassianClient(get), writer: w });
    expect(t.split('\n')).toEqual([
      'ASIL C. Impact review: approval needs 3 sign-offs in the Redline panel.',
      `Re-run ${key('T-1')} and ${key('T-2')}.`,
      'Sign-offs needed from owner, safety engineer and safety manager.',
      'May conflict with D-1: a person confirms in the panel.',
      `Posted the Redline review as a comment on ${key('CR-1')}.`,
      "Sign in the Redline panel on this work item. Redline can't sign or approve for anyone.",
    ]);
    expect(calls).toEqual([`comment ${key('CR-1')} mentions-owner`, `label ${key('CR-1')} impact-review`]);
    expect(paths.every((p) => !p.includes(' /rest/api/3/issue/BMS') || p.includes('fields=summary%2Clabels'))).toBe(true);
  });

  test('CR-2: relevance unknown; Confluence refused → decisions not checked, approval stays blocked', async () => {
    const { get, key } = restGet(true);
    const { w } = writer();
    const t = await reviewForAgent({ invocationType: 'ISSUE_ASSIGNMENT', issueKey: key('CR-2'), text: '' }, { client: atlassianClient(get), writer: w });
    expect(t).toMatch(/^ASIL unknown\. Impact review: safety relevance unknown, manual review required\./);
    expect(t).toContain('Decisions were not checked from the agent');
  });

  test('chat or mention: answers without writing; no key → asks; no safety links → can\'t judge, never "safe"', async () => {
    const { get, key } = restGet();
    const { calls, w } = writer();
    const io = { client: atlassianClient(get), writer: w };
    expect(await reviewForAgent({ text: `what about ${key('CR-1')}?` }, io)).toMatch(/^ASIL C\./);
    expect(calls).toEqual([]);
    expect(await reviewForAgent({ text: 'hello' }, io)).toMatch(/^Which work item/);
    const none = await reviewForAgent({ invocationType: 'ISSUE_ASSIGNMENT', issueKey: 'BMS-999', text: '' }, io);
    expect(none).toMatch(/could not finish|not found/i);
    expect(none).not.toMatch(/\bsafe\b/i);
  });

  test('a slow site gives an honest timeout message, not a half result', async () => {
    const slow: Get = () => new Promise(() => {});
    const t = await reviewForAgent({ invocationType: 'ISSUE_ASSIGNMENT', issueKey: 'BMS-1', text: '' }, { client: atlassianClient(slow), writer: writer().w, timeoutMs: 20 });
    expect(t).toBe('The review took too long. Open the Redline panel on BMS-1.');
  });
});

describe('A2A JSON-RPC', () => {
  let n = 0;
  const deps = { review: async () => 'summary', newId: () => `id${++n}` };
  const assignment = { jsonrpc: '2.0', id: 'r1', method: 'SendMessage', params: { message: { role: 'ROLE_USER', messageId: 'm1', parts: [
    { text: 'Instructions' }, { data: { invocationType: 'ISSUE_ASSIGNMENT', userAccountId: '22222', agentAccountId: '11111', issue: { id: '21930', fields: { key: 'BS-17', summary: 's' } } } }] } } };

  test('parses the assignment payload', () => {
    expect(parseInvocation(assignment.params)).toEqual({ invocationType: 'ISSUE_ASSIGNMENT', issueKey: 'BS-17', text: 'Instructions' });
  });
  test('SendMessage answers with a Message, not a Task: Rovo rejects a Task that is already completed', async () => {
    type Res = { id: string; result: { task?: unknown; message: { role: string; parts: { text: string }[]; messageId: string; contextId: string } } };
    const res = await handleRpc(JSON.stringify(assignment), deps) as Res;
    expect(res.id).toBe('r1');
    expect(res.result.task).toBeUndefined();
    expect(res.result.message).toMatchObject({ role: 'ROLE_AGENT', parts: [{ text: 'summary' }] });
    expect(res.result.message.messageId).toBeTruthy();
    const inChat = { ...assignment, params: { message: { ...assignment.params.message, contextId: 'ctx-1' } } };
    expect((await handleRpc(JSON.stringify(inChat), deps) as Res).result.message.contextId).toBe('ctx-1');
  });
  test('no tasks exist, so GetTask and CancelTask say task not found', async () => {
    for (const method of ['GetTask', 'CancelTask']) {
      const res = await handleRpc(JSON.stringify({ jsonrpc: '2.0', id: 2, method, params: { id: 'rl-1' } }), deps) as { error: { code: number } };
      expect(res.error.code).toBe(-32001);
    }
  });
  test('errors: malformed -32700, unknown method -32601, foreign task -32001, bad request -32600, no message -32602', async () => {
    const code = async (raw: string) => ((await handleRpc(raw, deps)) as { error: { code: number } }).error.code;
    expect(await code('{nope')).toBe(-32700);
    expect(await code(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'SendStreamingMessage' }))).toBe(-32601);
    expect(await code(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'GetTask', params: { id: 'not-ours' } }))).toBe(-32001);
    expect(await code(JSON.stringify({ id: 1, method: 'GetTask' }))).toBe(-32600);
    expect(await code(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'SendMessage', params: {} }))).toBe(-32602);
  });
});

describe('API bases from the invocation token', () => {
  const c = '0bf3a1f2-1234-4cde-9abc-0123456789ab';
  test.each([
    ['Jira install', `https://s.atlassian.net/gateway/api/ex/jira/${c}`],
    ['Confluence install (seen live on a Jira assignment)', `https://s.atlassian.net/gateway/api/ex/confluence/${c}/`],
  ])('%s → both products on the same gateway', (_n, url) => {
    expect(apiBases({ iss: '', aud: '', exp: 0, app: { tenantApiBaseUrl: url }, context: { cloudId: c } } as never)).toEqual({
      jira: `https://s.atlassian.net/gateway/api/ex/jira/${c}`, confluence: `https://s.atlassian.net/gateway/api/ex/confluence/${c}` });
  });
  test('no tenant URL → api.atlassian.com', () => {
    expect(apiBases({ context: { cloudId: c } } as never).jira).toBe(`https://api.atlassian.com/ex/jira/${c}`);
  });
});
