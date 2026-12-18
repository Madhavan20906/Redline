import { analyze } from '../src/engine/walk';
import { AtlassianClient, RawIssue, RawPage } from '../src/graph/client';
import { adfToText, asilOf, JiraGraph, kindOf } from '../src/graph/jira';
import { SAMPLE_DECISIONS, SAMPLE_ITEMS } from '../src/seed/sample';
import { sampleDescription, sampleLabels, decisionStorage } from '../src/seed/content';

// Sample loaded into a fake Jira under real-looking keys (BMS-1…): the engine must give the same answer.
function fakeSite() {
  const keyOf = new Map(SAMPLE_ITEMS.map((it, i) => [it.ref, `BMS-${i + 1}`]));
  const issues = new Map<string, RawIssue>();
  for (const it of SAMPLE_ITEMS) {
    issues.set(keyOf.get(it.ref)!, { key: keyOf.get(it.ref)!, fields: {
      summary: it.summary, labels: sampleLabels(it), description: sampleDescription(it), issuelinks: [], project: { key: 'BMS' },
      assignee: it.ref === 'TSR-1' ? { accountId: 'acc-arjun', displayName: 'Arjun Mehta' } : null,
    } });
  }
  for (const it of SAMPLE_ITEMS) for (const l of it.links) {
    const a = keyOf.get(it.ref)!, b = keyOf.get(l)!;
    issues.get(a)!.fields.issuelinks!.push({ outwardIssue: { key: b } });
    issues.get(b)!.fields.issuelinks!.push({ inwardIssue: { key: a } });
  }
  const pages: RawPage[] = SAMPLE_DECISIONS.map((d, i) => ({ id: String(100 + i), title: d.title, storage: decisionStorage(d, (r) => keyOf.get(r)!), url: `https://site/wiki/${100 + i}` }));
  let calls = 0;
  const client: AtlassianClient & { calls: () => number; failPages?: boolean } = {
    calls: () => calls,
    async getIssue(key) { calls++; return issues.get(key) ?? null; },
    async searchIssues(jql) {
      calls++;
      const m = /key in \((.*)\)/.exec(jql);
      if (m) return m[1].split(',').map((k) => issues.get(k.replace(/"/g, ''))).filter((x): x is RawIssue => !!x);
      return [...issues.values()].filter((i) => i.fields.labels!.some((l) => l === 'safety-swreq' || l === 'safety-hwreq'));
    },
    async decisionPages() { calls++; if (client.failPages) throw new Error('Confluence search failed (403)'); return pages; },
  };
  return { client, key: (ref: string) => keyOf.get(ref)! };
}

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
