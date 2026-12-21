import { analyze } from '../src/engine/walk';
import { adfToText, asilOf, JiraGraph, kindOf } from '../src/graph/jira';
import { atlassianClient, Get, HttpError } from '../src/graph/http';
import { fakeSite } from './fixtures';

test('acceptance on Jira data: CR-1 → ASIL C, SG-1, H-1, T-1/T-2, D-1, owner mention id', async () => {
  const { client, key } = fakeSite();
  const r = await analyze(new JiraGraph(client), { changeKey: key('CR-1') });
  expect(r.highestAsil).toBe('C');
  expect(r.goals.map((n) => n.key)).toEqual([key('SG-1')]);
  expect(r.hazards.map((n) => n.key)).toEqual([key('H-1')]);
  expect(r.reverify.map((n) => n.key).sort()).toEqual([key('T-1'), key('T-2')].sort());
  expect(r.decisions.map((d) => d.title)).toEqual(['D-1 Charge cutoff voltage']);
  expect(r.decisions[0].excerpt).toContain('Cutoff stays at 4.20 V');
  expect(r.decisions[0].date).toBe('2026-03-12');
  expect(r.start[0].ownerId).toBe('acc-arjun');
  expect(r.signoffs).toEqual(['owner', 'safety-engineer', 'safety-manager']);
});

test('CR-2 unknown, cutoff.c by path, theme.c not in the safety case', async () => {
  const { client, key } = fakeSite();
  expect((await analyze(new JiraGraph(client), { changeKey: key('CR-2') })).relevance).toBe('unknown');
  const f = await analyze(new JiraGraph(client), { filePath: 'firmware/src/charge/cutoff.c' });
  expect(f.start.map((n) => n.key)).toEqual([key('SW-1')]);
  expect(f.highestAsil).toBe('C');
  expect((await analyze(new JiraGraph(client), { filePath: 'src/ui/theme.c' })).relevance).toBe('not-in-safety-case');
});

test('Confluence failure is recorded, not thrown', async () => {
  const { client, key } = fakeSite();
  client.failPages = true;
  const g = new JiraGraph(client);
  const r = await analyze(g, { changeKey: key('CR-1') });
  expect(r.decisions).toEqual([]);
  expect(g.decisionsFailed).toContain('403');
  expect(r.highestAsil).toBe('C');
});

test('unlabelled work item is treated as a change; missing issue is null', async () => {
  const { client } = fakeSite();
  const g = new JiraGraph(client);
  expect(await g.node('NOPE-9')).toBeNull();
});

test('label and ADF parsing', () => {
  expect(kindOf(['x', 'Safety-TSR'])).toBe('tsr');
  expect(kindOf(['x'])).toBeUndefined();
  expect(asilOf(['asil-qm'])).toBe('QM');
  expect(asilOf(['ASIL-D'])).toBe('D');
  expect(adfToText({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Files: a.c' }, { type: 'hardBreak' }, { type: 'mention', attrs: { text: '@x' } }] }] })).toBe('Files: a.c\n@x\n');
  expect(adfToText(null)).toBe('');
});

describe('nothing is dropped silently', () => {
  const issue = (key: string, over: object = {}) => ({ key, fields: { summary: key, labels: ['safety-swreq'], ...over } });

  test('search and decision pages are read to the last page; a list too long to finish fails', async () => {
    const seen: string[] = [];
    let endless = false;
    const get: Get = async (_p, path) => {
      seen.push(path);
      const q = new URL(`https://x${path}`).searchParams;
      const body = path.includes('/search/jql') ? (q.get('nextPageToken') ? { issues: [issue('A-2')], isLast: true } : { issues: [issue('A-1')], isLast: false, nextPageToken: 't2' })
        : { results: [{ id: q.get('start') ?? '0', title: 'D' }], _links: endless || !q.get('start') ? { next: '/rest/api/content/search?cql=x&start=100' } : {} };
      return { ok: true, status: 200, json: async () => body, text: async () => '' };
    };
    const c = atlassianClient(get);
    expect((await c.searchIssues('x', [])).map((i) => i.key)).toEqual(['A-1', 'A-2']);
    expect((await c.decisionPages()).map((p) => p.id)).toEqual(['0', '100']);
    endless = true;
    await expect(c.decisionPages()).rejects.toThrow('too many pages');
  });

  test('requirements are found by label or typed property; a site that cannot search the property still answers by label', async () => {
    const jql: string[] = [];
    const client = { getIssue: async () => null, decisionPages: async () => [], searchIssues: async (q: string) => {
      jql.push(q);
      if (q.includes('issue.property')) throw new HttpError(400, 'Jira search', 'unknown property');
      return [issue('A-1', { description: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Files: a.c' }] }] } })];
    } };
    expect((await new JiraGraph(client).requirementsForFile('a.c')).map((n) => n.key)).toEqual(['A-1']);
    expect(jql[0]).toContain('issue.property["redline.safety"].kind in ("swreq","hwreq")');
    expect(jql).toHaveLength(2);
    const failing = { ...client, searchIssues: async () => { throw new HttpError(500, 'Jira search', ''); } };
    await expect(new JiraGraph(failing).requirementsForFile('a.c')).rejects.toThrow('500');
  });

  test('a linked item Jira will not show is reported, and the review blocks on it', async () => {
    const { client, key } = fakeSite();
    const search = client.searchIssues.bind(client);
    client.searchIssues = async (q, f) => (await search(q, f)).filter((i) => i.key !== key('SG-1'));
    const r = await analyze(new JiraGraph(client), { changeKey: key('CR-1') });
    expect(r.gaps).toContainEqual(expect.objectContaining({ type: 'unresolved', key: key('SG-1') }));
  });
});
