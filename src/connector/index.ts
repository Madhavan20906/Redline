// Teamwork Graph connector "Redline safety evidence": Forge handlers. Ingests an external evidence register as
// documents linked to the Jira work items Redline's engine maps their code to. Logs counts and ids only.
import api, { fetch } from '@forge/api';
import { kvs } from '@forge/kvs';
import { graph, types } from '@forge/teamwork-graph';
import { analyze } from '../engine/walk';
import { forgeClient } from '../graph/client';
import { JiraGraph } from '../graph/jira';
import { checkRegisterUrl, parseRegister, removedIds, toObject } from './evidence';

type Request = { action?: 'CREATED' | 'UPDATED' | 'DELETED'; connectionId: string; configProperties?: { registerUrl?: string } };
interface SyncResult { at: string; records: number; accepted: number; rejected: number; skipped: string[]; deleted: number; unlinked: string[]; error?: string }
/** links: record id → the work items it was linked to, so a review reads back only the records about it. */
interface State { registerUrl: string; ids: string[]; links?: Record<string, string[]>; rootTaskId?: string; lastScanId?: string; last?: SyncResult }

const key = (connectionId: string) => `twg:${connectionId}`;
const BATCH = 100;

async function fetchRegister(url: string) {
  const res = await fetch(url, { headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`Register fetch failed (${res.status}).`);
  return parseRegister(await res.json());
}

async function retry<T>(fn: () => Promise<T>, tries = 3): Promise<T> {
  for (let i = 1; ; i++) {
    try { return await fn(); } catch (e) { if (i >= tries) throw e; await new Promise((r) => setTimeout(r, 500 * 2 ** i)); }
  }
}

/** Full sync, mirror fidelity: upsert every valid record, delete the ones that left the register. Idempotent. */
export async function sync(connectionId: string, state: State): Promise<SyncResult> {
  const started = Date.now();
  const reg = await fetchRegister(state.registerUrl);
  const jira = new JiraGraph(forgeClient(api.asApp()));          // no user in a connector run: app reads, links only
  const seq = Date.now();
  const unlinked: string[] = [];
  const objects: ReturnType<typeof toObject>[] = [];
  for (const r of reg.records) {
    const keys = new Set<string>();
    for (const f of r.files) {
      const impact = await analyze(jira, { filePath: f });           // the same engine as the panel decides the links
      [...impact.start, ...impact.reverify].forEach((n) => keys.add(n.key));
    }
    if (!keys.size) unlinked.push(r.id);
    objects.push(toObject(state.registerUrl, r, [...keys].sort(), seq));
  }
  // Remember every id before writing any: a run that dies half-way must still be able to delete what it added.
  const ids = reg.records.map((r) => r.id);
  await kvs.set(key(connectionId), { ...state, ids: [...new Set([...state.ids, ...ids])] });
  const problems: string[] = [];
  let accepted = 0, rejected = 0;
  for (let i = 0; i < objects.length; i += BATCH) {
    const res = await retry(() => graph.setObjects({ connectionId, objects: objects.slice(i, i + BATCH) as never }));
    const rej = res.results?.rejected ?? [];
    accepted += res.results?.accepted?.length ?? 0;
    rejected += rej.length;
    if (!res.success && !rej.length) problems.push('The Teamwork Graph refused a batch of records.');
    if (!res.success || rej.length) console.error('[redline-twg] setObjects batch problem', { batch: i / BATCH + 1, rejected: rej.length, error: res.error });
  }
  if (rejected) problems.push(`The Teamwork Graph rejected ${rejected} of ${objects.length} records.`);
  const gone = removedIds(state.ids, ids);
  let kept: string[] = [];
  if (gone.length) {
    const del = await retry(() => graph.deleteObjectsByExternalId({ connectionId, objectType: 'atlassian:document', externalIds: gone }));
    if (!del.success) {
      kept = gone;                                   // still in the graph: try again next time
      problems.push(`${gone.length} removed record${gone.length === 1 ? '' : 's'} could not be deleted from the Teamwork Graph.`);
      console.error('[redline-twg] delete failed', { count: gone.length, error: del.error });
    }
  }
  const result: SyncResult = { at: new Date().toISOString(), records: reg.records.length, accepted, rejected, skipped: reg.skipped, deleted: gone.length - kept.length, unlinked, ...(problems.length ? { error: problems.join(' ') } : {}) };
  await kvs.set(key(connectionId), { ...state, ids: [...ids, ...kept], links: Object.fromEntries(objects.map((o) => [o.id, o.associations?.set?.flatMap((a) => a.values) ?? []])), last: result });
  console.log('[redline-twg] sync', { records: result.records, accepted, rejected, skipped: reg.skipped.length, deleted: result.deleted, unlinked: unlinked.length, ms: Date.now() - started });
  return result;
}

export async function validateConnection(request: Request) {
  try {
    const url = checkRegisterUrl(request.configProperties?.registerUrl);
    const reg = await fetchRegister(url);
    if (!reg.records.length) return { success: false, message: `No valid records in the register${reg.skipped.length ? ` (${reg.skipped.length} skipped)` : ''}.` };
    return { success: true, message: `Found ${reg.records.length} evidence records${reg.skipped.length ? `, ${reg.skipped.length} skipped as malformed` : ''}.` };
  } catch (e) {
    return { success: false, message: e instanceof Error ? e.message : 'Could not read the register.' };
  }
}

export async function onConnectionChange(request: Request) {
  const { action, connectionId } = request;
  if (action === 'DELETED') {
    await kvs.delete(key(connectionId));                // Atlassian removes the ingested objects itself
    return { success: true };
  }
  try {
    const before = (await kvs.get(key(connectionId))) as State | undefined;
    const state: State = { ids: [], ...before, registerUrl: checkRegisterUrl(request.configProperties?.registerUrl) };
    state.rootTaskId ??= crypto.randomUUID();
    await kvs.set(key(connectionId), state);
    const sched = await graph.scheduleOrUpdateTask({
      connectionId,
      scheduleInterval: { value: 6, timeUnit: 'hours' },
      task: { taskId: state.rootTaskId, taskType: types.FORGE_TASK_TYPES.ENTITY_INGESTION_FULL },
    });
    if (sched.error) console.error('[redline-twg] schedule failed', { error: sched.error });
    const done = await sync(connectionId, state);        // after scheduling: a first sync that fails is retried
    return done.error ? { success: false, message: `${done.error} Redline tries again every 6 hours.` } : { success: true };
  } catch (e) {
    console.error('[redline-twg] connection change failed', { action, error: e instanceof Error ? e.message : 'error' });
    return { success: false, message: e instanceof Error ? e.message : 'Sync failed.' };
  }
}

type TaskRequest = { taskId: string; scanId: string; taskExecutionId: string; connectionId: string };
export async function taskRunner({ taskId, scanId, taskExecutionId, connectionId }: TaskRequest) {
  const report = (status: 'success' | 'failure', failureReason?: 'ENTITY_NOT_FOUND' | 'RETRYABLE_ERROR') =>
    graph.updateTaskStatus({ scanId, taskExecutionId, connectionId, status, task: { taskId }, ...(failureReason ? { failureReason } : {}) });
  const state = (await kvs.get(key(connectionId))) as State | undefined;
  if (!state) { await report('failure', 'ENTITY_NOT_FOUND'); return { success: false }; }
  if (state.lastScanId === scanId) { await report('success'); return { success: true }; }   // at-least-once delivery
  try {
    const done = await sync(connectionId, state);
    if (done.error) throw new Error(done.error);
    await kvs.set(key(connectionId), { ...((await kvs.get(key(connectionId))) as State), lastScanId: scanId });
    await report('success');
    return { success: true };
  } catch (e) {
    console.error('[redline-twg] scheduled sync failed', { error: e instanceof Error ? e.message : 'error' });
    await report('failure', 'RETRYABLE_ERROR');
    return { success: false };
  }
}
