// Safety-evidence register → Teamwork Graph documents. Pure: no Forge imports, so it is unit-tested directly.
// The register is an external source (a JSON file in a public Git repository: HIL runs, datasheets, review
// findings). Each record names the code files it covers; the engine maps those files to Jira work items.
import { normalizePath } from '../engine/files';

export interface EvidenceRecord {
  id: string; title: string; kind: string; result: string; revision: string;
  date: string; files: string[]; summary: string; doc?: string;
}
export interface Register { source: string; records: EvidenceRecord[]; skipped: string[] }

const RAW = /^https:\/\/raw\.githubusercontent\.com\/([\w.-]+)\/([\w.-]+)\/([\w./-]+?)\/((?:[\w.-]+\/)*)([\w.-]+\.json)$/;
export const MAX_RECORDS = 1000;

/** Only public raw GitHub files: matches the egress allowlist, and public data justifies workspace-wide visibility. */
export function checkRegisterUrl(url: unknown): string {
  const u = typeof url === 'string' ? url.trim() : '';
  if (!RAW.test(u)) throw new Error('Use the raw URL of a public register file, like https://raw.githubusercontent.com/<owner>/<repo>/<branch>/evidence/register.json');
  return u;
}

/** Link shown in Rovo Search: the record's document on GitHub, or the register itself. */
export function recordUrl(registerUrl: string, r: EvidenceRecord): string {
  const [, owner, repo, ref, dir, file] = RAW.exec(registerUrl)!;
  return `https://github.com/${owner}/${repo}/blob/${ref}/${dir}${r.doc ?? file}`;
}

const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() && v.length <= max ? v.trim() : undefined);

/** Strict parse: a malformed record is skipped and reported, never half-ingested. */
export function parseRegister(body: unknown): Register {
  const b = body as { source?: unknown; records?: unknown };
  if (!b || typeof b !== 'object' || !Array.isArray(b.records)) throw new Error('Not a Redline evidence register: expected {"records": [...]}.');
  if (b.records.length > MAX_RECORDS) throw new Error(`The register has ${b.records.length} records; the limit is ${MAX_RECORDS}.`);
  const records: EvidenceRecord[] = [];
  const skipped: string[] = [];
  const seen = new Set<string>();
  b.records.forEach((x: Record<string, unknown>, i) => {
    const id = typeof x?.id === 'string' && /^[A-Za-z0-9._-]{1,64}$/.test(x.id) ? x.id : undefined;
    const title = str(x?.title, 200), summary = str(x?.summary, 2000) ?? '';
    const date = typeof x?.date === 'string' && !Number.isNaN(Date.parse(x.date)) ? new Date(x.date).toISOString() : undefined;
    const files = Array.isArray(x?.files) ? x.files.filter((f): f is string => typeof f === 'string' && f.length <= 300).map(normalizePath).slice(0, 50) : [];
    const doc = typeof x?.doc === 'string' && /^[\w.-]{1,100}$/.test(x.doc) ? x.doc : undefined;
    if (!id || !title || !date || seen.has(id)) { skipped.push(`record ${i + 1}${id ? ` (${id})` : ''}: ${!id ? 'bad id' : !title ? 'no title' : !date ? 'bad date' : 'duplicate id'}`); return; }
    seen.add(id);
    records.push({ id, title, summary, date, files, doc, kind: str(x.kind, 40) ?? 'evidence', result: str(x.result, 40) ?? 'unknown', revision: str(x.revision, 40) ?? '' });
  });
  return { source: str(b.source, 200) ?? 'Safety evidence register', records, skipped };
}

/** One Teamwork Graph document per record, associated with the Jira work items the engine found for its files. */
export function toObject(registerUrl: string, r: EvidenceRecord, issueKeys: string[], seq: number) {
  const text = [`${r.title}.`, `Kind: ${r.kind}. Result: ${r.result}.${r.revision ? ` Revision ${r.revision}.` : ''}`,
    r.files.length ? `Code: ${r.files.join(', ')}.` : '', issueKeys.length ? `Work items: ${issueKeys.join(', ')}.` : '', r.summary].filter(Boolean).join(' ');
  return {
    schemaVersion: '1.0',
    id: r.id,
    updateSequenceNumber: seq,
    displayName: `${r.id}: ${r.title}`,
    description: r.summary.slice(0, 500),
    url: recordUrl(registerUrl, r),
    createdAt: r.date,
    lastUpdatedAt: r.date,
    // The register is a public file, so workspace-wide visibility matches the source (see checkRegisterUrl).
    permissions: [{ accessControls: [{ principals: [{ type: 'EVERYONE' as const }] }] }],
    ...(issueKeys.length ? { associations: { lastUpdatedAt: new Date(seq).toISOString(), set: [{ associationType: 'issueIdOrKeys', values: issueKeys.slice(0, 500) }] } } : {}),
    'atlassian:document': {
      type: { category: 'DOCUMENT' as const, mimeType: 'text/markdown', fileExtension: 'md' },
      content: { mimeType: 'text/plain', text },
      labels: ['redline-evidence', r.kind, r.result].slice(0, 10),
    },
  };
}

/** Mirror fidelity: ids ingested last time that are gone from the register now. */
export const removedIds = (before: string[], now: string[]) => before.filter((id) => !now.includes(id));
