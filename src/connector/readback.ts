// Read evidence back OUT of the Teamwork Graph during a review: data the connector put in comes back as
// "EV-HIL-0412 covers BS-11, BS-14". The graph is the source here (deleted or re-linked records follow it);
// the register file is not re-read.
import { kvs, WhereConditions } from '@forge/kvs';
import { graph } from '@forge/teamwork-graph';

export interface GraphEvidence { id: string; title: string; url?: string; covers: string[]; labels: string[]; updatedAt?: string; connectionId: string }
export interface GraphEvidenceResult { records: GraphEvidence[]; checked: number; connections: number; error?: string }

type Assoc = { associationType?: string; values?: string[] };
/** Written nested (associations.set, atlassian:document.labels); read back flat (associations[], labels, lastUpdated). */
interface StoredObject {
  id?: string; displayName?: string; url?: string; lastUpdatedAt?: string; lastUpdated?: string; labels?: string[];
  associations?: { set?: Assoc[] } | Assoc[];
  'atlassian:document'?: { labels?: string[] };
}

export const READ_CAP = 100;   // objects read back per review

/** Pure: objects read from the graph that are associated with any of the review's work items. */
export function matchGraphEvidence(objects: { connectionId: string; object: StoredObject }[], keys: string[]): GraphEvidence[] {
  const want = new Set(keys.map((k) => k.toUpperCase()));
  const out: GraphEvidence[] = [];
  for (const { connectionId, object: o } of objects) {
    const assoc = Array.isArray(o.associations) ? o.associations : o.associations?.set ?? [];
    const linked = assoc.filter((a) => a.associationType === 'issueIdOrKeys').flatMap((a) => a.values ?? []);
    const covers = linked.filter((k) => want.has(k.toUpperCase()));
    if (!o.id || !covers.length) continue;
    out.push({ id: o.id, title: (o.displayName ?? o.id).replace(new RegExp(`^${o.id}:\\s*`), ''), url: o.url, covers: [...new Set(covers)].sort(),
      labels: (o.labels ?? o['atlassian:document']?.labels ?? []).filter((l) => l !== 'redline-evidence'), updatedAt: o.lastUpdated ?? o.lastUpdatedAt, connectionId });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

/** Every connection's ingested ids (from the connector's own state), each object read back from the graph. */
export async function readGraphEvidence(keys: string[]): Promise<GraphEvidenceResult> {
  const conns = (await kvs.query().where('key', WhereConditions.beginsWith('twg:')).limit(20).getMany<{ ids?: string[]; links?: Record<string, string[]> }>()).results;
  const want = new Set(keys.map((k) => k.toUpperCase()));
  const all = conns.flatMap((c) => (c.value.ids ?? []).map((id) => ({ connectionId: c.key.slice(4), id, links: c.value.links?.[id] })));
  // Only the records linked to these items (a connection synced before links were kept has none: read them all).
  const about = all.filter((w) => !w.links || w.links.some((k) => want.has(k.toUpperCase())));
  const wanted = about.slice(0, READ_CAP);
  const read: { connectionId: string; object: StoredObject }[] = [];
  const failed: string[] = [];
  await Promise.all(wanted.map(async (w) => {
    const r = await graph.getObjectByExternalId({ objectType: 'atlassian:document', externalId: w.id, connectionId: w.connectionId });
    if (r.success && r.object) read.push({ connectionId: w.connectionId, object: r.object as StoredObject });
    else if (!r.success) failed.push(w.id);
  }));
  const problems = [failed.length && `${failed.length} of ${wanted.length} evidence objects could not be read from the Teamwork Graph.`,
    about.length > wanted.length && `Only the first ${READ_CAP} of ${about.length} evidence objects were read.`].filter(Boolean);
  return { records: matchGraphEvidence(read, keys), checked: all.length, connections: conns.length, ...(problems.length ? { error: problems.join(' ') } : {}) };
}
