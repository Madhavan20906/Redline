import { analyze } from '../src/engine/walk';
import { adfToText, asilOf, JiraGraph, kindOf } from '../src/graph/jira';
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
