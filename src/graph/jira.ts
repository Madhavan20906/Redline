// GraphSource over Jira issue links + Confluence pages labelled safety-decision.
// The fallback the brief requires; same interface as the Teamwork Graph source.
import { Asil, Decision, GraphSource, Kind, LABEL_TO_KIND, SafetyNode } from '../engine/model';
import { parseFiles, samePath } from '../engine/files';
import { excerptFor, mentionedKeys, storageToText } from '../engine/decisions';
import { parseProposals, parseRecord } from '../engine/conflicts';
import { AtlassianClient, RawIssue } from './http';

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

export function kindOf(labels: string[] = []): Kind | undefined {
  for (const l of labels) { const k = LABEL_TO_KIND[l.toLowerCase()]; if (k) return k; }
  return undefined;
}
export function asilOf(labels: string[] = []): Asil | undefined {
  for (const l of labels) {
    const m = /^asil-(qm|a|b|c|d)$/i.exec(l);
    if (m) return (m[1].toUpperCase() === 'QM' ? 'QM' : m[1].toUpperCase()) as Asil;
  }
  return undefined;
}

export function toNode(raw: RawIssue, site?: string): SafetyNode | null {
  const kind = kindOf(raw.fields.labels);
  if (!kind) return null;
  const text = adfToText(raw.fields.description);
  const last = /^\s*last result\s*:\s*(.+)$/im.exec(text)?.[1]?.trim();
  return {
    key: raw.key, kind, summary: raw.fields.summary ?? raw.key,
    asil: asilOf(raw.fields.labels),
    files: kind === 'swreq' || kind === 'hwreq' ? parseFiles(text) : undefined,
    owner: raw.fields.assignee?.displayName, ownerId: raw.fields.assignee?.accountId,
    lastResult: last, url: site ? `${site}/browse/${raw.key}` : undefined,
    ...(kind === 'change' ? { proposals: parseProposals(text) } : {}),
  };
}

const quoteKeys = (keys: string[]) => keys.map((k) => `"${k.replace(/"/g, '')}"`).join(',');

export class JiraGraph implements GraphSource {
  private raw = new Map<string, RawIssue>();
  private pages?: Promise<Decision[]>;
  decisionsFailed?: string;

  constructor(private client: AtlassianClient, private site?: string) {}

  private async fetchMany(keys: string[]) {
    const missing = keys.filter((k) => !this.raw.has(k));
    for (let i = 0; i < missing.length; i += 50) {
      const batch = missing.slice(i, i + 50);
      for (const r of await this.client.searchIssues(`key in (${quoteKeys(batch)})`, ISSUE_FIELDS, batch.length)) this.raw.set(r.key, r);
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
    const reqs = await this.client.searchIssues('labels in ("safety-swreq","safety-hwreq") ORDER BY key', ISSUE_FIELDS, 500);
    reqs.forEach((r) => this.raw.set(r.key, r));
    return reqs.map((r) => toNode(r, this.site)).filter((n): n is SafetyNode => !!n && (n.files ?? []).some((f) => samePath(f, path)));
  }

  /** Every safety-case item in a project (change requests excluded), cached for the walk. */
  async projectNodes(projectKey: string): Promise<SafetyNode[]> {
    const labels = Object.keys(LABEL_TO_KIND).filter((l) => LABEL_TO_KIND[l] !== 'change');
    const raw = await this.client.searchIssues(`project = ${quoteKeys([projectKey])} AND labels in (${quoteKeys(labels)}) ORDER BY key`, ISSUE_FIELDS, 500);
    raw.forEach((r) => this.raw.set(r.key, r));
    return raw.map((r) => toNode(r, this.site)).filter((n): n is SafetyNode => !!n);
  }

  /** Decision pages that mention any visited key. A Confluence failure is recorded, never thrown: the gate blocks on it. */
  async decisionsFor(keys: string[]): Promise<Decision[]> {
    this.pages ??= this.client.decisionPages().then((ps) => ps.map((p) => {
      const text = storageToText(p.storage);
      const date = /^\s*date\s*:\s*(\d{4}-\d{2}-\d{2})/im.exec(text)?.[1] ?? p.createdAt?.slice(0, 10);
      const rec = parseRecord(p.storage);
      return { id: p.id, title: p.title, url: p.url, excerpt: excerptFor(text), date: (rec && !('error' in rec) && rec.date) || date, linkedKeys: mentionedKeys(text),
        ...(rec && 'error' in rec ? { recordError: rec.error } : rec ? { record: rec } : {}) };
    })).catch((e) => { this.decisionsFailed = e instanceof Error ? e.message : String(e); return []; });
    const ks = new Set(keys);
    return (await this.pages).filter((d) => d.linkedKeys.some((k) => ks.has(k)));
  }
}

