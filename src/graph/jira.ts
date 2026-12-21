// GraphSource over Jira issue links + Confluence pages labelled safety-decision.
// The fallback the brief requires; same interface as the Teamwork Graph source.
import { Decision, GraphSource, Kind, LABEL_TO_KIND, SafetyNode } from '../engine/model';
import { readTyped, SAFETY_PROPERTY } from '../engine/schema';
import { parseFiles, samePath } from '../engine/files';
import { excerptFor, mentionedKeys, storageToText } from '../engine/decisions';
import { parseProposals, parseRecord } from '../engine/conflicts';
import { hash } from '../engine/assessment';
import { AtlassianClient, HttpError, RawIssue } from './http';

export const ISSUE_FIELDS = ['summary', 'labels', 'description', 'assignee', 'issuelinks', 'project'];

/** Plain text from an ADF document: one line per block. */
export function adfToText(node: unknown): string {
  if (!node || typeof node !== 'object') return '';
  const n = node as { type?: string; text?: string; content?: unknown[]; attrs?: { text?: string } };
  if (n.type === 'text') return n.text ?? '';
  if (n.type === 'mention') return n.attrs?.text ?? '';
  if (n.type === 'hardBreak') return '\n';
  const inner = (n.content ?? []).map(adfToText).join('');
  return ['paragraph', 'heading', 'listItem', 'codeBlock', 'blockquote'].includes(n.type ?? '') ? inner + '\n' : inner;
}

export { kindOfLabels as kindOf, asilOfLabels as asilOf } from '../engine/schema';

export function toNode(raw: RawIssue, site?: string): SafetyNode | null {
  const typed = readTyped(raw.properties?.[SAFETY_PROPERTY], raw.fields.labels, raw.key);
  const kind = typed.kind;
  if (!kind) return null;
  const text = adfToText(raw.fields.description);
  const last = /^\s*last result\s*:\s*(.+)$/im.exec(text)?.[1]?.trim();
  return {
    key: raw.key, kind, summary: raw.fields.summary ?? raw.key,
    asil: typed.asil, schema: typed.source,
    ...(typed.findings.length ? { findings: typed.findings } : {}),
    ...(typed.decomposedFrom ? { decomposedFrom: typed.decomposedFrom, partner: typed.partner } : {}),
    files: kind === 'swreq' || kind === 'hwreq' ? parseFiles(text) : undefined,
    owner: raw.fields.assignee?.displayName, ownerId: raw.fields.assignee?.accountId,
    lastResult: last, url: site ? `${site}/browse/${raw.key}` : undefined,
    rev: hash(text.replace(/^\s*last result\s*:.*$/gim, '')),   // a new result is evidence, not an edit: see evidenceKey
    ...(kind === 'change' ? { proposals: parseProposals(text) } : {}),
  };
}

const quoteKeys = (keys: string[]) => keys.map((k) => `"${k.replace(/"/g, '')}"`).join(',');

export class JiraGraph implements GraphSource {
  private raw = new Map<string, RawIssue>();
  private pages?: Promise<Decision[]>;
  private reqs?: Promise<SafetyNode[]>;
  /** Linked items Jira would not give us. */
  readonly unreadable = new Set<string>();
  decisionsFailed?: string;

  constructor(private client: AtlassianClient, private site?: string) {}

  /** Drops everything read so far, for use after this request has changed it. */
  forget() { this.raw.clear(); this.reqs = undefined; this.pages = undefined; this.unreadable.clear(); }

  /** Items of these kinds, by label or by the typed property. Where Jira can't search the property yet, by label only. */
  private async byKind(kinds: Kind[], where: string, order: string, max: number): Promise<SafetyNode[]> {
    const labels = `labels in (${quoteKeys(Object.keys(LABEL_TO_KIND).filter((l) => kinds.includes(LABEL_TO_KIND[l])))})`;
    const typed = `issue.property["${SAFETY_PROPERTY}"].kind in (${quoteKeys(kinds)})`;
    const find = (what: string) => this.client.searchIssues(`${where}(${what}) ORDER BY ${order}`, ISSUE_FIELDS, max);
    const raw = await find(`${labels} OR ${typed}`).catch((e) => {
      if (!(e instanceof HttpError) || e.status !== 400) throw e;
      console.warn('[redline] typed property not searchable, using labels only');
      return find(labels);
    });
    raw.forEach((r) => this.raw.set(r.key, r));
    return raw.map((r) => toNode(r, this.site)).filter((n): n is SafetyNode => !!n && kinds.includes(n.kind));
  }

  private async fetchMany(keys: string[]) {
    const missing = keys.filter((k) => !this.raw.has(k));
    for (let i = 0; i < missing.length; i += 50) {
      const batch = missing.slice(i, i + 50);
      for (const r of await this.client.searchIssues(`key in (${quoteKeys(batch)})`, ISSUE_FIELDS, batch.length)) this.raw.set(r.key, r);
      for (const k of batch) if (!this.raw.has(k)) this.unreadable.add(k);
    }
  }

  async node(key: string): Promise<SafetyNode | null> {
    if (!this.raw.has(key)) {
      const r = await this.client.getIssue(key, ISSUE_FIELDS);
      if (!r) return null;
      this.raw.set(r.key, r);
      if (r.key !== key) this.raw.set(key, r);
    }
    const r = this.raw.get(key)!;
    // A work item with no safety label is treated as a change: what it links to is what it touches.
    return toNode(r, this.site) ?? { key: r.key, kind: 'change', summary: r.fields.summary ?? r.key };
  }

  async neighbours(key: string): Promise<SafetyNode[]> {
    if (!this.raw.has(key)) await this.node(key);
    const links = this.raw.get(key)?.fields.issuelinks ?? [];
    const keys = [...new Set(links.map((l) => l.inwardIssue?.key ?? l.outwardIssue?.key).filter((k): k is string => !!k))];
    await this.fetchMany(keys);
    return keys.map((k) => this.raw.get(k)).filter((r): r is RawIssue => !!r)
      .map((r) => toNode(r, this.site)).filter((n): n is SafetyNode => !!n);
  }

  async requirementsForFile(path: string): Promise<SafetyNode[]> {
    this.reqs ??= this.byKind(['swreq', 'hwreq'], '', 'key', 5000);     // one search per request, however many files a diff has
    return (await this.reqs).filter((n) => (n.files ?? []).some((f) => samePath(f, path)));
  }

  /** Every safety-case item in a project (change requests excluded), cached for the walk. */
  async projectNodes(projectKey: string): Promise<SafetyNode[]> {
    return this.byKind([...new Set(Object.values(LABEL_TO_KIND))].filter((k) => k !== 'change'), `project = ${quoteKeys([projectKey])} AND `, 'key', 500);
  }

  /** Change requests in a project (newest first, at most 50): for project health metrics. */
  async projectChanges(projectKey: string): Promise<SafetyNode[]> {
    return this.byKind(['change'], `project = ${quoteKeys([projectKey])} AND `, 'created DESC', 50);
  }

  /** Decision pages that mention any visited key. A Confluence failure is recorded, never thrown: the gate blocks on it. */
  async decisionsFor(keys: string[]): Promise<Decision[]> {
    this.pages ??= this.client.decisionPages().then((ps) => ps.map((p) => {
      const text = storageToText(p.storage);
      const date = /^\s*date\s*:\s*(\d{4}-\d{2}-\d{2})/im.exec(text)?.[1] ?? p.createdAt?.slice(0, 10);
      const rec = parseRecord(p.storage);
      return { id: p.id, title: p.title, url: p.url, excerpt: excerptFor(text), date: (rec && !('error' in rec) && rec.date) || date, linkedKeys: mentionedKeys(text), rev: hash(text),
        ...(rec && 'error' in rec ? { recordError: rec.error } : rec ? { record: rec } : {}) };
    })).catch((e) => { this.decisionsFailed = e instanceof Error ? e.message : String(e); return []; });
    const ks = new Set(keys);
    return (await this.pages).filter((d) => d.linkedKeys.some((k) => ks.has(k)));
  }
}

