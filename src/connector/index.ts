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
interface State { registerUrl: string; ids: string[]; rootTaskId?: string; lastScanId?: string; last?: SyncResult }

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
  let accepted = 0, rejected = 0;
  for (let i = 0; i < objects.length; i += BATCH) {
    const res = await retry(() => graph.setObjects({ connectionId, objects: objects.slice(i, i + BATCH) as never }));
    const rej = res.results?.rejected ?? [];
    accepted += res.results?.accepted?.length ?? 0;
    rejected += rej.length;
    if (!res.success || rej.length) console.error('[redline-twg] setObjects batch problem', { batch: i / BATCH + 1, rejected: rej.length, error: res.error });
  }
  const gone = removedIds(state.ids, reg.records.map((r) => r.id));
  if (gone.length) {
    const del = await retry(() => graph.deleteObjectsByExternalId({ connectionId, objectType: 'atlassian:document', externalIds: gone }));
    if (!del.success) console.error('[redline-twg] delete failed', { count: gone.length, error: del.error });
  }
  const result: SyncResult = { at: new Date().toISOString(), records: reg.records.length, accepted, rejected, skipped: reg.skipped, deleted: gone.length, unlinked };
  await kvs.set(key(connectionId), { ...state, ids: reg.records.map((r) => r.id), last: result });
  console.log('[redline-twg] sync', { records: result.records, accepted, rejected, skipped: reg.skipped.length, deleted: gone.length, unlinked: unlinked.length, ms: Date.now() - started });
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
    await sync(connectionId, state);
    const sched = await graph.scheduleOrUpdateTask({
      connectionId,
      scheduleInterval: { value: 6, timeUnit: 'hours' },
      task: { taskId: state.rootTaskId, taskType: types.FORGE_TASK_TYPES.ENTITY_INGESTION_FULL },
    });
    if (sched.error) console.error('[redline-twg] schedule failed', { error: sched.error });
    return { success: true };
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
    await sync(connectionId, state);
    await kvs.set(key(connectionId), { ...((await kvs.get(key(connectionId))) as State), lastScanId: scanId });
    await report('success');
    return { success: true };
  } catch (e) {
    console.error('[redline-twg] scheduled sync failed', { error: e instanceof Error ? e.message : 'error' });
    await report('failure', 'RETRYABLE_ERROR');
    return { success: false };
  }
}
