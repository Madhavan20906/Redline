// Copy guard: Redline must never tell anyone a change is safe, approved or compliant. Two checks:
// every user-facing string in the source, and every answer the engine actually produces on the sample.
import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import { setup } from './fixtures';
import { SAMPLE_ITEMS } from '../src/seed/sample';
import { buildPanel } from '../src/service';
import { plainText } from '../src/report/text';
import { reviewComment } from '../src/report/comment';
import { reportBody } from '../src/report/confluence';
import { analyzeImpact, checkChange, findSafetyGaps, getSafetyContext, requiredSignoffs } from '../src/agent/actions';
import { reviewForAgent } from '../src/remote/review';

const BANNED = [
  /\bsafe\b/i, /\bsafely\b/i, /\bcompliant\b/i, /\bcertif(y|ied|ies)\b/i, /\bguarantee/i,
  /\bno (safety )?risk\b/i, /redline (has )?(approved|approves|signed)/i, /approved by redline/i,
];
// Rules *about* the word are allowed: 'Never call a change "safe"'.
const ALLOWED = /never[^.\n]{0,40}"safe"/gi;

const offending = (text: string) => BANNED.filter((re) => re.test(text.replace(ALLOWED, ''))).map(String);

function files(dir: string, ext: RegExp): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? (f === 'node_modules' || f === 'dev' ? [] : files(p, ext)) : ext.test(f) ? [p] : [];
  });
}
// Drop comments, keep strings and JSX text: comments are for developers, not users.
const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

describe('copy guard', () => {
  const root = join(__dirname, '..');
  const sources = [
    ...files(join(root, 'src'), /\.ts$/), ...files(join(root, 'static/panel/src'), /\.tsx?$/),
    ...files(join(root, 'remote-agent/src'), /\.ts$/),
  ];

  test.each(sources.map((p) => [p.slice(root.length + 1), p]))('%s says nothing is safe, approved or compliant', (_n, p) => {
    expect(offending(stripComments(readFileSync(p, 'utf8')))).toEqual([]);
  });

  test('no mis-encoded UTF-8 (e.g. a dash saved as \u00e2\u20ac\u201d) in the manifest or sources', () => {
    const bad = ['manifest.yml', ...sources].filter((p) => /\u00e2[\u0080-\u00bf\u2000-\u20ff]/.test(readFileSync(p.startsWith(root) ? p : join(root, p), 'utf8')));
    expect(bad).toEqual([]);
  });

  test('manifest: agent prompts and descriptions', () => {
    const manifest = readFileSync(join(root, 'manifest.yml'), 'utf8').replace(/^\s*#.*$/gm, '');
    expect(offending(manifest)).toEqual([]);
  });

  test('every answer Redline produces on the sample safety case', async () => {
    const outputs: string[] = [];
    const { d } = setup();
    for (const it of SAMPLE_ITEMS) {
      const panel = await buildPanel(d, it.ref);
      outputs.push(plainText(panel), JSON.stringify(reviewComment({ data: panel })),
        reportBody({ data: panel, changeSummary: it.summary, version: 1, generatedAt: '2026-12-19' }),
        await analyzeImpact(d, { issueKey: it.ref.replace(/^(\w+)-/, 'X$1-') }).catch((e: Error) => e.message));
      for (const f of it.files ?? []) outputs.push(await getSafetyContext(d, { filePath: f }), await checkChange(d, { filePath: f, description: 'Raise the limit' }));
    }
    outputs.push(await checkChange(d, { filePath: 'docs/readme.md' }), await findSafetyGaps(d, { projectKey: 'BMS' }),
      await requiredSignoffs(d, { issueKey: 'CR-1' }).catch((e: Error) => e.message));
    const writer = { comment: async () => {}, addLabel: async () => {} };
    const client = { getIssue: async () => null, searchIssues: async () => [], decisionPages: async () => [] };
    outputs.push(await reviewForAgent({ invocationType: 'ISSUE_ASSIGNMENT', issueKey: 'BS-1', text: '' }, { client, writer }));
    expect(outputs.length).toBeGreaterThan(SAMPLE_ITEMS.length * 4);
    const bad = outputs.map((o, i) => [i, offending(o)] as const).filter(([, b]) => b.length);
    expect(bad).toEqual([]);
  });
});
