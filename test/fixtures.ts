// Shared fake Jira/Confluence/KVS for service and action tests: the sample safety case in memory.
import { MemoryGraph } from '../src/engine/memory';
import { SAMPLE_DECISIONS, SAMPLE_ITEMS } from '../src/seed/sample';
import type { Deps } from '../src/service';
import type { ReviewState, SampleState } from '../src/store';

export function setup(opts: { decisionsFail?: boolean } = {}) {
  const graph = Object.assign(new MemoryGraph(
    SAMPLE_ITEMS.map((i) => ({ key: i.ref, kind: i.kind, summary: i.summary, asil: i.asil, files: i.files,
      owner: i.ref === 'TSR-1' ? 'Arjun Mehta' : undefined, ownerId: i.ref === 'TSR-1' ? 'acc-arjun' : undefined })),
    SAMPLE_ITEMS.flatMap((i) => i.links.map((l) => [i.ref, l] as [string, string])),
    SAMPLE_DECISIONS.map((d) => ({ id: d.ref, title: d.title, excerpt: d.decision, linkedKeys: d.links })),
  ), {
    decisionsFailed: opts.decisionsFail ? 'Confluence search failed (403)' : undefined,
    async projectNodes(this: MemoryGraph) { return SAMPLE_ITEMS.filter((i) => i.kind !== 'change').map((i) => this.get(i.ref)!); },
  });
  const db = new Map<string, unknown>();
  const store = {
    review: async (k: string) => structuredClone((db.get(`review:${k}`) as ReviewState) ?? { signatures: [], verdicts: {} }),
    saveReview: async (k: string, s: ReviewState) => { db.set(`review:${k}`, structuredClone(s)); },
    onboarding: async (a: string) => (db.get(`ob:${a}`) as object) ?? {},
    saveOnboarding: async (a: string, v: object) => { db.set(`ob:${a}`, v); },
    sample: async () => db.get('sample') as SampleState | undefined,
    saveSample: async (s: SampleState) => { db.set('sample', s); },
  };
  const calls: string[] = [];
  let n = 0;
  const writer: Deps['writer'] = {
    comment: async (k, adf) => { calls.push(`comment ${k} ${JSON.stringify(adf).includes('mention') ? 'with-mention' : ''}`.trim()); },
    addLabel: async (k, l) => { calls.push(`label ${k} ${l}`); },
    createIssue: async (f) => { calls.push(`create ${f.summary}`); return `BMS-${++n}`; },
    issueType: async () => ({ id: '10001' }),
    issueTypeId: async () => '10002',
    link: async (a, b) => { calls.push(`link ${a} ${b}`); },
    remoteLink: async (k) => { calls.push(`remote ${k}`); },
    space: async () => ({ id: 'S1', key: 'REDLINE' }),
    createPage: async (_s, title) => { calls.push(`page ${title}`); return { id: `P${++n}`, webui: `/spaces/REDLINE/pages/${n}` }; },
    updatePage: async (id, _t, _b, v) => { calls.push(`update ${id} v${v}`); },
    labelPage: async (id, l) => { calls.push(`pagelabel ${id} ${l}`); },
  };
  const d: Deps = { graph, store: store as never, writer, me: { accountId: 'acc-lena', name: 'Lena Fischer' }, site: 'https://acme.atlassian.net' };
  return { d, calls, db };
}
