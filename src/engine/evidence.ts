// External verification evidence: JUnit XML from CI and an ALM export (fictional format redline-alm/1).
// Deterministic: the same files, tests and clock give the same states. Unreadable sources fail closed.
import type { SafetyNode } from './model';

export type EvidenceState = 'PASSED' | 'FAILED' | 'STALE' | 'MISSING' | 'UNAVAILABLE';
export interface TestRecord { test: string; result: 'passed' | 'failed' | 'skipped'; at?: string; source: string }
export interface EvidenceSource { name: string; kind: 'junit' | 'alm'; url: string }
export interface LoadedSource { name: string; kind: EvidenceSource['kind']; records?: TestRecord[]; error?: string }
export interface TestEvidence { state: EvidenceState; source?: string; at?: string; detail: string }

export const MAX_EVIDENCE_BYTES = 1_000_000;
const RAW = /^https:\/\/raw\.githubusercontent\.com\/[\w.-]+\/[\w.-]+\/[\w./-]+\.(xml|json)$/;
/** Only public raw GitHub files: they match the egress allowlist and need no credentials. */
export const checkEvidenceUrl = (url: string) => RAW.test(url);
export const MAX_TEST_RECORDS = 5000;

const attr = (tag: string, name: string) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];
const unescape = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const iso = (s?: string) => (s && !Number.isNaN(Date.parse(s)) ? new Date(s).toISOString() : undefined);

/** JUnit XML: one record per <testcase>; the time is its <testsuite timestamp>. Throws on anything else. */
export function parseJUnit(xml: string, source: string): TestRecord[] {
  if (xml.length > MAX_EVIDENCE_BYTES) throw new Error(`${source}: the JUnit file is larger than 1 MB.`);
  if (!/<testsuites?[\s>]/.test(xml)) throw new Error(`${source}: not a JUnit XML file (no <testsuite>).`);
  const out: TestRecord[] = [];
  for (const suite of xml.matchAll(/<testsuite\b([^>]*)>([\s\S]*?)<\/testsuite>/g)) {
    const at = iso(attr(suite[1], 'timestamp'));
    for (const tc of suite[2].matchAll(/<testcase\b([^>]*?)(\/>|>([\s\S]*?)<\/testcase>)/g)) {
      const name = attr(tc[1], 'name');
      if (!name) continue;
      const body = tc[3] ?? '';
      const result = /<(failure|error)\b/.test(body) ? 'failed' : /<skipped\b/.test(body) ? 'skipped' : 'passed';
      out.push({ test: unescape(name), result, at, source });
      if (out.length > MAX_TEST_RECORDS) throw new Error(`${source}: more than ${MAX_TEST_RECORDS} test cases.`);
    }
  }
  return out;
}

/** ALM export, schema redline-alm/1: { schema, exported_at, records: [{ test, result, executed_at }] }. Throws on a bad record. */
export function parseAlm(body: unknown, source: string): TestRecord[] {
  const b = body as { schema?: unknown; records?: unknown };
  if (!b || b.schema !== 'redline-alm/1' || !Array.isArray(b.records)) throw new Error(`${source}: expected schema "redline-alm/1" with a records list.`);
  if (b.records.length > MAX_TEST_RECORDS) throw new Error(`${source}: more than ${MAX_TEST_RECORDS} records.`);
  return b.records.map((r: { test?: unknown; result?: unknown; executed_at?: unknown }, i: number) => {
    if (typeof r?.test !== 'string' || !['passed', 'failed', 'skipped'].includes(r.result as string)) throw new Error(`${source}: record ${i + 1} needs a test name and a result of passed, failed or skipped.`);
    return { test: r.test, result: r.result as TestRecord['result'], at: iso(typeof r.executed_at === 'string' ? r.executed_at : undefined), source };
  });
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
/** A record belongs to a test when its name is the work item key, starts with "<key> ", or equals the summary. */
const matches = (t: SafetyNode, name: string) => {
  const n = norm(name), k = t.key.toLowerCase();
  return n === k || n.startsWith(`${k} `) || n.startsWith(`${k}:`) || n === norm(t.summary);
};

/**
 * One state per test. Latest record wins across sources. With no sources configured there is no evidence to judge
 * (undefined). A test with no record is UNAVAILABLE when any source failed to load (it might be there), else MISSING.
 */
export function resolveEvidence(tests: SafetyNode[], sources: LoadedSource[], now: Date, maxAgeDays: number): Record<string, TestEvidence> | undefined {
  if (!sources.length) return undefined;
  const failed = sources.filter((s) => s.error);
  const records = sources.flatMap((s) => s.records ?? []);
  const out: Record<string, TestEvidence> = {};
  for (const t of tests) {
    const hits = records.filter((r) => matches(t, r.test)).sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''));
    const r = hits[0];
    if (!r) {
      out[t.key] = failed.length
        ? { state: 'UNAVAILABLE', detail: `Can't be checked. ${failed.map((s) => s.error).join(' ')}` }
        : { state: 'MISSING', detail: `No result in ${sources.map((s) => s.name).join(' or ')}.` };
      continue;
    }
    const age = r.at ? (now.getTime() - Date.parse(r.at)) / 86_400_000 : Infinity;
    const when = r.at ? r.at.slice(0, 10) : 'no date';
    if (r.result === 'failed') out[t.key] = { state: 'FAILED', source: r.source, at: r.at, detail: `Failed in ${r.source} (${when}).` };
    else if (r.result === 'skipped') out[t.key] = { state: 'MISSING', source: r.source, at: r.at, detail: `Skipped in ${r.source} (${when}): not a result.` };
    else if (age > maxAgeDays) out[t.key] = { state: 'STALE', source: r.source, at: r.at, detail: r.at ? `Passed in ${r.source} on ${when}, older than ${maxAgeDays} days.` : `Passed in ${r.source} with no date, so its age is unknown.` };
    else out[t.key] = { state: 'PASSED', source: r.source, at: r.at, detail: `Passed in ${r.source} on ${when}.` };
  }
  return out;
}

/** Stable string for the assessment id: a new result changes the assessment and voids earlier sign-offs. */
export const evidenceKey = (e?: Record<string, TestEvidence>) =>
  e ? Object.keys(e).sort().map((k) => `${k}:${e[k].state}@${e[k].at ?? ''}`).join(',') : 'none';
