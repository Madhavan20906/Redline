// The storage lock and the all-or-nothing write, against an in-memory KVS.
const kv = new Map<string, unknown>();
jest.mock('@forge/kvs', () => ({ WhereConditions: {}, kvs: {
  get: async (k: string) => structuredClone(kv.get(k)),
  set: async (k: string, v: unknown, o?: { keyPolicy?: string }) => { if (o?.keyPolicy === 'FAIL_IF_EXISTS' && kv.has(k)) throw new Error('KEY_EXISTS'); kv.set(k, structuredClone(v)); },
  delete: async (k: string) => { kv.delete(k); },
  transact: () => { const ops: [string, unknown][] = []; const t = { set: (k: string, v: unknown) => { ops.push([k, v]); return t; }, execute: async () => { ops.forEach(([k, v]) => kv.set(k, structuredClone(v))); } }; return t; },
} }));
import { store } from '../src/store';

beforeEach(() => kv.clear());

test('locked: two writers at once both land, and the lock is released even after an error', async () => {
  const add = (x: string) => store.locked('n', async () => { const now = (kv.get('list') as string[]) ?? []; await new Promise((r) => setTimeout(r, 20)); kv.set('list', [...now, x]); });
  await Promise.all([add('a'), add('b')]);
  expect((kv.get('list') as string[]).sort()).toEqual(['a', 'b']);
  await expect(store.locked('n', async () => { throw new Error('x'); })).rejects.toThrow('x');
  expect(kv.has('lock:n')).toBe(false);
});

test('locked: a lock left by a dead run is taken over', async () => {
  kv.set('lock:n', { id: 'dead', until: Date.now() - 1 });
  expect(await store.locked('n', async () => 'ran')).toBe('ran');
});

test('the firewall log stays under the storage limit and keeps the newest entries', async () => {
  const e = { at: '', tool: 'check_patch', decision: 'BLOCK' as const, verdict: 'x', files: Array(40).fill('src/some/long/path/file.c'), requirements: [], by: 'A', reasons: ['r'.repeat(5000)] };
  kv.set('firewall:BS', Array.from({ length: 200 }, (_, i) => ({ ...e, reasons: ['r'.repeat(300)], verdict: String(i) })));
  await store.appendFirewall('BS', { ...e, verdict: 'last' });
  const log = await store.firewall('BS');
  expect(JSON.stringify(log).length).toBeLessThanOrEqual(200_000);
  expect(log.at(-1)).toMatchObject({ verdict: 'last', reasons: ['r'.repeat(300)] });
});

test('a review and its audit entry are written together', async () => {
  await store.record('CR-1', { signatures: [], verdicts: {} }, { id: '1' } as never);
  await store.record('CR-1', { signatures: [], verdicts: {} }, { id: '2' } as never);
  expect((await store.audit('CR-1')).map((x) => x.id)).toEqual(['1', '2']);
  expect(kv.has('review:CR-1')).toBe(true);
});
