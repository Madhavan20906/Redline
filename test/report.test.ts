import { analyze } from '../src/engine/walk';
import { parseProposals } from '../src/engine/conflicts';
import { MemoryGraph } from '../src/engine/memory';
import { SAMPLE_DECISIONS, SAMPLE_ITEMS } from '../src/seed/sample';
import { sampleDecision } from '../src/seed/content';
import { PanelData } from '../src/panel/view';
import { affectedChain, plainText, sections, SECTION_ORDER } from '../src/report/text';
import { reviewComment } from '../src/report/comment';
import { esc, reportBody } from '../src/report/confluence';

const graph = () => new MemoryGraph(
  SAMPLE_ITEMS.map((i) => ({ key: i.ref, kind: i.kind, summary: i.summary, asil: i.asil, files: i.files, owner: i.ref === 'TSR-1' ? 'Arjun Mehta' : undefined, proposals: parseProposals(i.details) })),
  SAMPLE_ITEMS.flatMap((i) => i.links.map((l) => [i.ref, l] as [string, string])),
  SAMPLE_DECISIONS.map((d) => sampleDecision(d)),
);
async function data(input: { changeKey?: string; filePath?: string }, extra: Partial<PanelData> = {}): Promise<PanelData> {
  return {
    issueKey: input.changeKey ?? 'X-1', me: { accountId: 'u', name: 'Me' },
    onboarding: { show: false, sampleLoaded: true, reviewSent: false },
    result: await analyze(graph(), input, { now: () => new Date('2026-12-18T09:02:00Z') }),
    signatures: [], verdicts: {}, source: 'jira', decisionsReadable: true, ...extra,
  };
}

test('CR-1 sections: same order, chain up to the hazard, D-1 quoted as a high-priority conflict', async () => {
  const s = sections(await data({ changeKey: 'CR-1' }));
  expect(s.map((x) => x.title)).toEqual([...SECTION_ORDER]);
  expect(s[0].text).toBe('TSR-1 → FSR-1 → safety goal SG-1 (ASIL C) → hazard H-1. Code: src/charge/cutoff.c.');
  expect(s[1].text).toContain('Conflicts with D-1 (Mar 2026), high priority: "Cutoff stays at 4.20 V');
  expect(s[1].text).toContain('outside the accepted limit ≤ 4.2 V');
  expect(s[1].text).toContain('History, not conflicts: D-0 (superseded).');
  expect(s[1].text).toContain('suggestion, please confirm');
  expect(s[2].text).toBe('Re-run T-1 and T-2.');
  expect(s[3].text).toBe('Needed from owner, safety engineer and safety manager.');
});

test('plain text for agents never says "safe" and leads with the ASIL', async () => {
  for (const input of [{ changeKey: 'CR-1' }, { changeKey: 'CR-2' }, { filePath: 'src/ui/theme.c' }]) {
    const t = plainText(await data(input));
    expect(t.toLowerCase()).not.toMatch(/\bsafe\b/);
  }
  expect(plainText(await data({ changeKey: 'CR-1' }))).toMatch(/^ASIL C\. Impact review: approval blocked until 3 sign-offs\./);
  expect(plainText(await data({ filePath: 'src/ui/theme.c' }))).toContain('src/ui/theme.c is not in the safety case');
  expect(plainText(await data({ changeKey: 'CR-2' }))).toContain('SW-3 has no path to any safety goal');
});

test('affected chain from a file starts at the software requirement', async () => {
  expect(affectedChain((await data({ filePath: 'src/charge/cutoff.c' })).result)).toBe('SW-1 → TSR-1 → FSR-1 → safety goal SG-1 (ASIL C) → hazard H-1');
});

test('comment is valid-shaped ADF with ASIL status and mentions', async () => {
  const doc: any = reviewComment({ data: await data({ changeKey: 'CR-1' }), mentions: [{ accountId: 'acc-1', name: 'Arjun Mehta' }], reportUrl: 'https://x/wiki/1' });
  expect(doc).toMatchObject({ type: 'doc', version: 1 });
  expect(doc.content[0].content[0]).toEqual({ type: 'status', attrs: { text: 'ASIL C', color: 'red' } });
  const json = JSON.stringify(doc);
  expect(json).toContain('"type":"mention","attrs":{"id":"acc-1","text":"@Arjun Mehta"}');
  expect(json).toContain('"href":"https://x/wiki/1"');
  for (const n of doc.content) expect(n.type).toBe('paragraph');
});

test('report escapes markup and records verdicts, signatures and approval', async () => {
  const d = await data({ changeKey: 'CR-1' }, {
    signatures: [{ role: 'owner', by: 'Arjun <script>', at: '2026-12-18T09:10:00Z' }],
    verdicts: { 'D-1': { verdict: 'conflict', by: 'Lena', at: '2026-12-18T09:35:00Z' } },
  });
  const html = reportBody({ data: d, changeSummary: 'Raise cutoff & "more" range', version: 2, generatedAt: '2026-12-18T10:00:00Z', sampleData: true });
  expect(html).not.toContain('<script>');
  expect(html).toContain('Arjun &lt;script&gt;, 18 Dec 2026, 09:10 UTC');
  expect(html).toContain('Raise cutoff &amp; &quot;more&quot; range');
  expect(html).toContain('Conflict confirmed by Lena');
  expect(html).toContain('<ac:parameter ac:name="title">ASIL C</ac:parameter>');
  expect(html).toContain('Invented sample data');
  expect(html.indexOf('<h2>Affected')).toBeLessThan(html.indexOf('<h2>Decisions'));
  expect(html.indexOf('<h2>Sign-offs')).toBeLessThan(html.indexOf('<h2>Gaps'));
  expect(esc('<a&b>')).toBe('&lt;a&amp;b&gt;');
});

test('report for an item outside the safety case', async () => {
  const html = reportBody({ data: await data({ filePath: 'src/ui/theme.c' }), changeSummary: 'Theme', version: 1, generatedAt: '2026-12-18T10:00:00Z' });
  expect(html).toContain('is not in the safety case');
  expect(html).toContain('None: not in the safety case.');
});

test('a caller that cannot read sign-offs (Redline Reviewer) states what is needed, never "blocked" or "approved"', async () => {
  const t = plainText(await data({ changeKey: 'CR-1' }, { statelessSignoffs: true }));
  expect(t).toMatch(/^ASIL C\. Impact review: approval needs 3 sign-offs in the Redline panel\./);
  expect(t).toContain('The Redline panel shows who has signed and whether it is approved.');
  expect(t).not.toMatch(/blocked until|Approved by|All signed/);
});

test('headline counts the sign-offs still missing, then names what else blocks', async () => {
  const sig = (role: 'owner' | 'safety-engineer' | 'safety-manager') => ({ role, by: 'x', at: '' });
  expect(plainText(await data({ changeKey: 'CR-1' }, { signatures: [sig('owner'), sig('safety-engineer')] }))).toContain('approval blocked until 1 more sign-off.');
  expect(plainText(await data({ changeKey: 'CR-1' }, { signatures: [sig('owner'), sig('safety-engineer'), sig('safety-manager')] }))).toMatch(/approval blocked\. Mark D-1/);
});
