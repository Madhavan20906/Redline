// Redline settings: admin-only, strict input, versioned, refuses concurrent overwrites.
jest.mock('@forge/api', () => ({ route: (s: TemplateStringsArray, ...v: unknown[]) => s.reduce((a, x, i) => a + x + (i < v.length ? String(v[i]) : ''), '') }));
jest.mock('@forge/kvs', () => ({ kvs: {} }));
import * as admin from '../src/admin';

function deps(isAdmin = true) {
  const db = new Map<string, unknown>();
  const res = (body: unknown) => ({ ok: true, status: 200, json: async () => body, text: async () => '' });
  const f = {
    requestJira: async (path: string) => {
      if (path.includes('mypermissions')) return res({ permissions: { ADMINISTER: { havePermission: isAdmin } } });
      if (path.includes('project/search')) return res({ values: [{ key: 'BS', name: 'Battery' }, { key: 'KAN', name: 'Board' }] });
      if (path.includes('groups/picker')) return res({ groups: [{ name: 'safety-managers' }, { name: 'fusa-engineers' }, { name: 'bms-owners' }] });
      throw new Error(path);
    },
    requestConfluence: async () => { throw new Error('unused'); },
  };
  const store = { roles: async (k: string) => db.get(k) as never, saveRoles: async (k: string, m: unknown) => { db.set(k, m); },
    policy: async (k: string) => db.get(`policy:${k}`) as never, savePolicy: async (k: string, p: unknown) => { db.set(`policy:${k}`, p); }, sample: async () => db.get('sample') as never };
  return { d: { f: f as never, store, me: { accountId: 'acc-admin', name: 'Ada Admin' } }, db };
}
const ROLES = { owner: ['bms-owners'], 'safety-engineer': ['fusa-engineers'], 'safety-manager': ['safety-managers', ' safety-managers '] };

test('non-admins can neither read nor save settings', async () => {
  const { d } = deps(false);
  await expect(admin.load(d)).rejects.toThrow('Only Jira admins');
  await expect(admin.save(d, 'BS', ROLES, 0)).rejects.toThrow('Only Jira admins');
});

test('load lists projects and groups; save versions the mapping and refuses a stale version', async () => {
  const { d, db } = deps();
  const l = await admin.load(d);
  expect(l).toMatchObject({ projectKey: 'BS', map: null, groups: ['bms-owners', 'fusa-engineers', 'safety-managers'] });
  const m = await admin.save(d, 'BS', ROLES, 0);
  expect(m).toMatchObject({ version: 1, by: 'Ada Admin' });
  expect(m.roles['safety-manager']).toEqual({ groups: ['safety-managers'], users: [] });
  await expect(admin.save(d, 'BS', ROLES, 0)).rejects.toThrow('Someone else changed these roles');
  expect((await admin.save(d, 'BS', ROLES, 1)).version).toBe(2);
  expect((db.get('BS') as { version: number }).version).toBe(2);
});

test('input is strict: every role needs 1-20 groups; project keys are validated', async () => {
  const { d } = deps();
  await expect(admin.save(d, 'bs) OR 1=1', ROLES, 0)).rejects.toThrow('Which project?');
  expect(() => admin.parseRoles({ ...ROLES, owner: [] })).toThrow('between 1 and 20 Jira groups for owner');
  expect(() => admin.parseRoles({ owner: ['a'], 'safety-engineer': ['b'] })).toThrow('safety-manager');
  expect(() => admin.parseRoles({ ...ROLES, owner: [42] })).toThrow();
  expect(() => admin.parseRoles(null)).toThrow();
});

test('settings open on the project with the sample, list every project, and pass the group search on', async () => {
  const { d, db } = deps();
  const paths: string[] = [];
  const page = Array.from({ length: 100 }, (_, i) => ({ key: `P${i}`, name: `P${i}` }));
  const f = d.f as unknown as { requestJira: (p: string) => Promise<unknown> }, orig = f.requestJira;
  f.requestJira = async (p) => { paths.push(p); return p.includes('project/search') ? { ok: true, status: 200, text: async () => '', json: async () => (p.includes('startAt=0') ? { values: page, isLast: false } : { values: [{ key: 'ZZ', name: 'Last' }], isLast: true }) } : orig(p); };
  db.set('sample', { projectKey: 'ZZ' });
  const l = await admin.load(d, undefined, ' safety ');
  expect(l.projects).toHaveLength(101);
  expect(l.projectKey).toBe('ZZ');
  expect(l).toMatchObject({ groupTotal: 3, policy: { version: 3, evidence: { maxAgeDays: 365 } } });
  expect(paths.find((p) => p.includes('groups/picker'))).toMatch(/query=safety$/);
});

test('evidence sources: strict input, versioned, removable, and the rest of the policy is kept', async () => {
  const { d } = deps();
  const url = 'https://raw.githubusercontent.com/o/r/main/junit.xml';
  const ok = { maxAgeDays: 90, sources: [{ name: ' CI ', kind: 'junit', url }] };
  expect(await admin.saveEvidence(d, 'BS', ok, 3)).toEqual({ version: 4, name: expect.any(String), evidence: { maxAgeDays: 90, sources: [{ name: 'CI', kind: 'junit', url }] } });
  await expect(admin.saveEvidence(d, 'BS', ok, 3)).rejects.toThrow('Someone else changed this policy');
  expect((await d.store.policy('BS') as unknown as { matrix: object }).matrix).toBeDefined();
  for (const bad of [null, { ...ok, maxAgeDays: 0 }, { ...ok, maxAgeDays: '90' }, { ...ok, sources: Array(6).fill(ok.sources[0]) }, { ...ok, sources: [ok.sources[0], ok.sources[0]] },
    { ...ok, sources: [{ ...ok.sources[0], url: 'https://evil.example/junit.xml' }] }, { ...ok, sources: [{ ...ok.sources[0], kind: 'alm' }] }, { ...ok, sources: [{ ...ok.sources[0], name: '' }] }]) {
    expect(() => admin.parseEvidence(bad)).toThrow();
  }
  expect((await admin.saveEvidence(d, 'BS', { sources: [] }, 4)).evidence).toBeNull();
  await expect(admin.saveEvidence(deps(false).d, 'BS', ok, 3)).rejects.toThrow('Only Jira admins');
});
