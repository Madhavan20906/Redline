// Shared fake Jira/Confluence/KVS for service and action tests: the sample safety case in memory.
import { MemoryGraph } from '../src/engine/memory';
import { parseProposals } from '../src/engine/conflicts';
import { SAMPLE_DECISIONS, SAMPLE_ITEMS } from '../src/seed/sample';
import type { Deps } from '../src/service';
import type { AtlassianClient, RawIssue, RawPage } from '../src/graph/http';
import { toNode } from '../src/graph/jira';
import { decisionStorage, sampleDescription, sampleLabels, sampleDecision } from '../src/seed/content';
import type { ReviewState, SampleState } from '../src/store';

/** The sample's three signers, each mapped to one role through a Jira group. */
export const ROLE_MAP = { version: 1, by: 'Admin', at: '2026-12-01T00:00:00Z', roles: {
  owner: { groups: ['bms-owners'], users: [] }, 'safety-engineer': { groups: ['fusa-engineers'], users: [] }, 'safety-manager': { groups: ['safety-managers'], users: [] } } };
export const GROUPS: Record<string, string[]> = { 'acc-arjun': ['bms-owners', 'jira-users'], 'acc-lena': ['fusa-engineers', 'jira-users'], 'acc-sam': ['safety-managers', 'jira-users'] };

export function setup(opts: { decisionsFail?: boolean; noRoles?: boolean } = {}) {
  const graph = Object.assign(new MemoryGraph(
    SAMPLE_ITEMS.map((i) => ({ key: i.ref, kind: i.kind, summary: i.summary, asil: i.asil, files: i.files,
      owner: i.ref === 'TSR-1' ? 'Arjun Mehta' : undefined, ownerId: i.ref === 'TSR-1' ? 'acc-arjun' : undefined,
      lastResult: /^Last result: (.*)$/m.exec(i.details ?? '')?.[1],
      ...(i.kind === 'change' ? { proposals: parseProposals(i.details) } : {}) })),
    SAMPLE_ITEMS.flatMap((i) => i.links.map((l) => [i.ref, l] as [string, string])),
    SAMPLE_DECISIONS.map((d) => sampleDecision(d)),
  ), {
    decisionsFailed: opts.decisionsFail ? 'Confluence search failed (403)' : undefined,
    async projectNodes(this: MemoryGraph) { return SAMPLE_ITEMS.filter((i) => i.kind !== 'change').map((i) => this.get(i.ref)!); },
    async projectChanges(this: MemoryGraph) { return SAMPLE_ITEMS.filter((i) => i.kind === 'change').map((i) => this.get(i.ref)!); },
  });
  const db = new Map<string, unknown>();
  if (!opts.noRoles) db.set('roles:CR', structuredClone(ROLE_MAP));
  const people: Record<string, { reporter?: string; assignee?: string }> = {};
  const labelled: { key: string; summary: string; project: string }[] = [];   // work items with the sample label
  const store = {
    locked: async <T>(_name: string, fn: () => Promise<T>) => fn(),
    record: async (k: string, s: ReviewState, e: unknown) => { db.set(`review:${k}`, structuredClone(s)); db.set(`audit:${k}`, [...((db.get(`audit:${k}`) as unknown[]) ?? []), structuredClone(e)]); },
    sampleProgress: async () => structuredClone(db.get('sample-progress')) as never,
    saveSampleProgress: async (p?: unknown) => { if (p) db.set('sample-progress', structuredClone(p)); else db.delete('sample-progress'); },
    review: async (k: string) => structuredClone((db.get(`review:${k}`) as ReviewState) ?? { signatures: [], verdicts: {} }),
    saveReview: async (k: string, s: ReviewState) => { db.set(`review:${k}`, structuredClone(s)); },
    onboarding: async (a: string) => (db.get(`ob:${a}`) as object) ?? {},
    saveOnboarding: async (a: string, v: object) => { db.set(`ob:${a}`, v); },
    sample: async () => db.get('sample') as SampleState | undefined,
    saveSample: async (s: SampleState) => { db.set('sample', s); },
    policy: async (k: string) => db.get(`policy:${k}`) as never,
    savePolicy: async (k: string, p: unknown) => { db.set(`policy:${k}`, p); },
    roles: async (k: string) => db.get(`roles:${k}`) as never,
    saveRoles: async (k: string, m: unknown) => { db.set(`roles:${k}`, structuredClone(m)); },
    audit: async (k: string) => structuredClone((db.get(`audit:${k}`) as unknown[]) ?? []) as never,
    firewall: async (k: string) => structuredClone((db.get(`firewall:${k}`) as unknown[]) ?? []) as never,
    appendFirewall: async (k: string, e: unknown) => { db.set(`firewall:${k}`, [...((db.get(`firewall:${k}`) as unknown[]) ?? []), structuredClone(e)]); },
    exports: async (k: string) => structuredClone((db.get(`export:${k}`) as unknown[]) ?? []) as never,
    appendExport: async (k: string, e: unknown) => { db.set(`export:${k}`, [...((db.get(`export:${k}`) as unknown[]) ?? []), structuredClone(e)]); },
  };
  const calls: string[] = [];
  let n = 0;
  // An older sample's pages, without the D-0 that came later.
  const pages = new Map(SAMPLE_DECISIONS.filter((x) => x.ref !== 'D-0').map((x) => [`${x.title} (sample)`, { id: `P-${x.ref}`, version: 1, webui: `/pages/${x.ref}` }]));
  const writer: Deps['writer'] = {
    comment: async (k, adf) => { calls.push(`comment ${k} ${JSON.stringify(adf).includes('mention') ? 'with-mention' : ''}`.trim()); },
    addLabel: async (k, l) => { calls.push(`label ${k} ${l}`); },
    createIssue: async (f) => {
      calls.push(`create ${f.summary}`);
      const key = `BMS-${++n}`;
      graph.add(toNode({ key, fields: f as never }) ?? { key, kind: 'change', summary: String(f.summary) });
      return key;
    },
    issueType: async () => ({ id: '10001' }),
    issueTypeId: async () => '10002',
    link: async (a, b) => { calls.push(`link ${a} ${b}`); graph.link(a, b); },
    remoteLink: async (k) => { calls.push(`remote ${k}`); },
    space: async () => ({ id: 'S1', key: 'REDLINE' }),
    createPage: async (_s, title) => { calls.push(`page ${title}`); const p = { id: `P${++n}`, webui: `/spaces/REDLINE/pages/${n}` }; pages.set(title, { ...p, version: 1 }); return p; },
    updatePage: async (id, t, _b, v) => { calls.push(`update ${id} v${v}`); const p = pages.get(t); if (p) p.version = v; },
    pageVersion: async (id) => [...pages.values()].find((p) => p.id === id)?.version,
    requireProject: async () => {},
    labelPage: async (id, l) => { calls.push(`pagelabel ${id} ${l}`); },
    groupsOf: async (a) => GROUPS[a] ?? [],
    pageByTitle: async (_s, title) => structuredClone(pages.get(title)),
    setDescription: async (k) => { calls.push(`describe ${k}`); },
    sampleIssues: async () => structuredClone(labelled),
    people: async (k) => people[k] ?? {},
  };
  const d: Deps = { graph, store: store as never, writer, me: { accountId: 'acc-lena', name: 'Lena Fischer' }, site: 'https://acme.atlassian.net' };
  return { d, calls, db, people, labelled, pages };
}

// Sample loaded into a fake Jira under real-looking keys (BMS-1…): the engine must give the same answer.
export function fakeSite() {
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
