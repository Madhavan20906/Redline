// Teamwork Graph connector: register parsing, object shape, and a full sync against the fake Jira
// with the Forge SDKs mocked (the real ingestion is verified on a site, see docs/TEAMWORK_GRAPH_TESTING.md).
import { readFileSync } from 'fs';
import { join } from 'path';
import { checkRegisterUrl, parseRegister, recordUrl, removedIds, toObject } from '../src/connector/evidence';
import { fakeSite } from './fixtures';

const REGISTER = JSON.parse(readFileSync(join(__dirname, '../sample-repo/evidence/register.json'), 'utf8'));
const URL_ = 'https://raw.githubusercontent.com/Madhavan20906/Redline/main/sample-repo/evidence/register.json';

const site = fakeSite();
const kv = new Map<string, unknown>();
const setCalls: { objects: { id: string; associations?: { set: { values: string[] }[] } }[] }[] = [];
const deleted: string[][] = [];
let registerBody: unknown = REGISTER;
const reject = new Set<string>();
let failDelete = false;
jest.mock('@forge/api', () => ({ __esModule: true, default: { asApp: () => ({}) }, fetch: async () => ({ ok: true, status: 200, json: async () => registerBody }) }));
jest.mock('@forge/kvs', () => ({ kvs: { get: async (k: string) => kv.get(k), set: async (k: string, v: unknown) => { kv.set(k, structuredClone(v)); }, delete: async (k: string) => { kv.delete(k); } } }));
jest.mock('@forge/teamwork-graph', () => ({
  types: { FORGE_TASK_TYPES: { ENTITY_INGESTION_FULL: 'entity_ingestion_full' } },
  graph: {
    setObjects: async (r: { objects: { id: string }[] }) => { setCalls.push(r as never); const bad = r.objects.filter((o) => reject.has(o.id)); return { success: true, results: { accepted: r.objects.filter((o) => !reject.has(o.id)), rejected: bad } }; },
    deleteObjectsByExternalId: async (r: { externalIds: string[] }) => { deleted.push(r.externalIds); return { success: !failDelete }; },
    scheduleOrUpdateTask: async () => ({ status: 'ACCEPTED' }),
    updateTaskStatus: jest.fn(async () => ({ status: 'OK' })),
  },
}));
jest.mock('../src/graph/client', () => ({ ...jest.requireActual('../src/graph/client'), forgeClient: () => site.client }));

import { onConnectionChange, taskRunner, validateConnection } from '../src/connector';
import { graph } from '@forge/teamwork-graph';

describe('evidence register', () => {
  test('sample register: 4 valid records, fictional source', () => {
    const r = parseRegister(REGISTER);
    expect(r.records.map((x) => x.id)).toEqual(['EV-HIL-0412', 'EV-DS-CELL-07', 'EV-SIL-0098', 'EV-REV-BAL-02']);
    expect(r.skipped).toEqual([]);
    expect(REGISTER.note).toMatch(/Invented sample data/);
  });
  test('malformed records are skipped and reported, never half-ingested', () => {
    const r = parseRegister({ records: [{ id: 'ok-1', title: 'T', date: '2026-01-01' }, { id: 'bad id!', title: 'T', date: '2026-01-01' },
      { id: 'x', date: '2026-01-01' }, { id: 'y', title: 'T', date: 'yesterday' }, { id: 'ok-1', title: 'dup', date: '2026-01-01' }, null] });
    expect(r.records.map((x) => x.id)).toEqual(['ok-1']);
    expect(r.skipped).toHaveLength(5);
    expect(() => parseRegister({ items: [] })).toThrow(/Not a Redline evidence register/);
    expect(() => parseRegister({ records: Array(1001).fill({}) })).toThrow(/limit is 1000/);
  });
  test('only public raw GitHub URLs are accepted (matches egress and the EVERYONE permission)', () => {
    expect(checkRegisterUrl(` ${URL_} `)).toBe(URL_);
    for (const bad of ['http://raw.githubusercontent.com/a/b/main/r.json', 'https://evil.example/r.json', 'https://raw.githubusercontent.com/a/b/main/r.txt', 42]) {
      expect(() => checkRegisterUrl(bad)).toThrow(/raw URL of a public register/);
    }
  });
  test('object: document with Jira associations, link to the record on GitHub', () => {
    const rec = parseRegister(REGISTER).records[0];
    const o = toObject(URL_, rec, ['BMS-9', 'BMS-14'], 1_766_000_000_000);
    expect(o.url).toBe('https://github.com/Madhavan20906/Redline/blob/main/sample-repo/evidence/EV-HIL-0412.md');
    expect(o.associations?.set).toEqual([{ associationType: 'issueIdOrKeys', values: ['BMS-9', 'BMS-14'] }]);
    expect(o['atlassian:document'].content.text).toContain('Result: passed');
    expect(toObject(URL_, rec, [], 1).associations).toBeUndefined();
    expect(recordUrl(URL_, { ...rec, doc: undefined })).toMatch(/register\.json$/);
    expect(removedIds(['a', 'b', 'c'], ['b'])).toEqual(['a', 'c']);
  });
});

describe('connector handlers (Forge SDKs mocked, fake Jira)', () => {
  beforeEach(() => { kv.clear(); setCalls.length = 0; deleted.length = 0; registerBody = REGISTER; });

  test('validate: reports the record count; rejects bad URLs and empty registers', async () => {
    expect(await validateConnection({ connectionId: 'c', configProperties: { registerUrl: URL_ } })).toEqual({ success: true, message: 'Found 4 evidence records.' });
    expect((await validateConnection({ connectionId: 'c', configProperties: { registerUrl: 'https://x.test/r.json' } })).success).toBe(false);
    registerBody = { records: [] };
    expect((await validateConnection({ connectionId: 'c', configProperties: { registerUrl: URL_ } })).success).toBe(false);
  });

  test('connect: the engine links each record to the requirement and tests behind its code', async () => {
    expect(await onConnectionChange({ action: 'CREATED', connectionId: 'c1', configProperties: { registerUrl: URL_ } })).toEqual({ success: true });
    const byId = Object.fromEntries(setCalls[0].objects.map((o) => [o.id, o.associations?.set[0].values ?? []]));
    expect(byId['EV-HIL-0412']).toEqual([site.key('SW-1'), site.key('T-1'), site.key('T-2')].sort());
    expect(byId['EV-SIL-0098']).toEqual([site.key('SW-2'), site.key('T-3')].sort());
    expect(byId['EV-REV-BAL-02']).toEqual([site.key('SW-3')]);           // untraced on purpose: no test to link
    const st = kv.get('twg:c1') as { ids: string[]; last: { accepted: number; unlinked: string[] } };
    expect(st.ids).toHaveLength(4);
    expect(st.last).toMatchObject({ accepted: 4, unlinked: [] });
  });

  test('mirror: a record removed from the register is deleted; re-sync is idempotent; disconnect cleans up', async () => {
    await onConnectionChange({ action: 'CREATED', connectionId: 'c2', configProperties: { registerUrl: URL_ } });
    registerBody = { ...REGISTER, records: REGISTER.records.slice(1) };
    await onConnectionChange({ action: 'UPDATED', connectionId: 'c2', configProperties: { registerUrl: URL_ } });
    expect(deleted).toEqual([['EV-HIL-0412']]);
    await onConnectionChange({ action: 'UPDATED', connectionId: 'c2', configProperties: { registerUrl: URL_ } });
    expect(deleted).toHaveLength(1);
    await onConnectionChange({ action: 'DELETED', connectionId: 'c2' });
    expect(kv.has('twg:c2')).toBe(false);
  });

  test('scheduled task: runs once per scan, reports unknown connections', async () => {
    await onConnectionChange({ action: 'CREATED', connectionId: 'c3', configProperties: { registerUrl: URL_ } });
    const t = { taskId: 't', scanId: 's1', taskExecutionId: 'e1', connectionId: 'c3' };
    setCalls.length = 0;
    await taskRunner(t);
    await taskRunner({ ...t, taskExecutionId: 'e2' });                    // duplicate delivery of the same scan
    expect(setCalls).toHaveLength(1);
    await taskRunner({ ...t, connectionId: 'gone' });
    expect(graph.updateTaskStatus).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'failure', failureReason: 'ENTITY_NOT_FOUND' }));
  });

  test('a rejected record or a failed delete is a failure people see, and is tried again', async () => {
    reject.add('EV-HIL-0412');
    const r = await onConnectionChange({ action: 'CREATED', connectionId: 'c5', configProperties: { registerUrl: URL_ } });
    expect(r).toEqual({ success: false, message: expect.stringContaining('rejected 1 of 4 records') });
    await taskRunner({ taskId: 't', scanId: 's9', taskExecutionId: 'e', connectionId: 'c5' });
    expect(graph.updateTaskStatus).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'failure' }));
    expect(kv.get('twg:c5')).not.toHaveProperty('lastScanId');
    reject.clear();
    registerBody = { ...REGISTER, records: REGISTER.records.slice(1) };
    failDelete = true;
    expect(await onConnectionChange({ action: 'UPDATED', connectionId: 'c5', configProperties: { registerUrl: URL_ } })).toMatchObject({ success: false });
    expect((kv.get('twg:c5') as { ids: string[] }).ids).toContain('EV-HIL-0412');       // not forgotten
    failDelete = false; deleted.length = 0;
    expect(await onConnectionChange({ action: 'UPDATED', connectionId: 'c5', configProperties: { registerUrl: URL_ } })).toEqual({ success: true });
    expect(deleted).toEqual([['EV-HIL-0412']]);
    expect((kv.get('twg:c5') as { links: Record<string, string[]> }).links['EV-REV-BAL-02']).toEqual([site.key('SW-3')]);
  });

  test('a failed register fetch fails the connection with a message, nothing ingested', async () => {
    registerBody = { nope: true };
    const r = await onConnectionChange({ action: 'CREATED', connectionId: 'c4', configProperties: { registerUrl: URL_ } });
    expect(r).toEqual({ success: false, message: expect.stringMatching(/Not a Redline evidence register/) });
    expect(setCalls).toHaveLength(0);
  });
});
