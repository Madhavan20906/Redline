// Redline settings (Jira admin page): which Jira groups may sign each role, per project.
import { useCallback, useEffect, useState } from 'react';
import type { RoleMap } from '../../../src/engine/policy';
import { Alert, Check, Lock, Mark } from './icons';

type Role = 'owner' | 'safety-engineer' | 'safety-manager';
const ROLES: { role: Role; label: string; hint: string }[] = [
  { role: 'owner', label: 'Owner', hint: 'Owns the affected requirement. Signs every safety-relevant change.' },
  { role: 'safety-engineer', label: 'Safety engineer', hint: 'Functional-safety engineer. From ASIL A. Independent of the change author and assignee.' },
  { role: 'safety-manager', label: 'Safety manager', hint: 'From ASIL C, or whenever the result is incomplete. Independent of the change author and assignee.' },
];
interface Loaded { projects: { key: string; name: string }[]; groups: string[]; projectKey?: string; map: RoleMap | null }
export interface AdminApi { load(projectKey?: string): Promise<Loaded>; save(projectKey: string, roles: Record<Role, string[]>, version: number): Promise<RoleMap>; upgradeSample(): Promise<{ upgraded: boolean; message: string }>; migrate(projectKey: string, dryRun: boolean): Promise<Migration> }
interface Migration { written: number; pending: number; already: number; conflicts: string[]; message: string }

async function forgeAdmin(): Promise<AdminApi> {
  const { invoke } = await import('@forge/bridge');
  const call = async <T,>(key: string, payload: Record<string, unknown>) => {
    const res = (await invoke(key, payload)) as T | { error: string };
    if (res && typeof res === 'object' && 'error' in res) throw new Error((res as { error: string }).error);
    return res as T;
  };
  return {
    load: (projectKey) => call<Loaded>('adminLoad', { projectKey }),
    save: (projectKey, roles, version) => call<RoleMap>('adminSave', { projectKey, roles, version }),
    upgradeSample: () => call<{ upgraded: boolean; message: string }>('adminUpgradeSample', {}),
    migrate: (projectKey, dryRun) => call<Migration>('adminMigrate', { projectKey, dryRun }),
  };
}

function devAdmin(): AdminApi {
  let map: RoleMap | null = null;
  const groups = ['bms-owners', 'fusa-engineers', 'jira-admins', 'jira-users', 'safety-managers'];
  return {
    load: async (k) => ({ projects: [{ key: 'BS', name: 'Battery systems' }, { key: 'KAN', name: 'Team board' }], groups, projectKey: k ?? 'BS', map }),
    save: async (_k, roles, version) => (map = { version: version + 1, by: 'Ada Admin', at: new Date().toISOString(),
      roles: Object.fromEntries(Object.entries(roles).map(([r, g]) => [r, { groups: g, users: [] }])) as unknown as RoleMap['roles'] }),
    upgradeSample: async () => ({ upgraded: false, message: 'No sample project is loaded on this site.' }),
    migrate: async (k, dryRun) => ({ written: dryRun ? 0 : 12, pending: dryRun ? 12 : 0, already: 3, conflicts: ['BS-9: property says fsr, labels say tsr. Fix one; the property was used.'],
      message: `${dryRun ? 'Would write' : 'Wrote'} the typed property on 12 item(s) in ${k}; 3 already had it; 1 disagree with their labels (left alone, shown as UNRESOLVED in reviews).` }),
  };
}

export function Admin() {
  const [api, setApi] = useState<AdminApi | null>(null);
  const [data, setData] = useState<Loaded | null>(null);
  const [pick, setPick] = useState<Record<Role, string[]>>({ owner: [], 'safety-engineer': [], 'safety-manager': [] });
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [migration, setMigration] = useState<Migration | null>(null);

  const load = useCallback(async (a: AdminApi, key?: string) => {
    setError(null); setSaved(null); setMigration(null);
    try {
      const d = await a.load(key);
      setData(d);
      setPick({ owner: d.map?.roles.owner.groups ?? [], 'safety-engineer': d.map?.roles['safety-engineer'].groups ?? [], 'safety-manager': d.map?.roles['safety-manager'].groups ?? [] });
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }, []);
  useEffect(() => { void (async () => { const a = import.meta.env.DEV ? devAdmin() : await forgeAdmin(); setApi(a); await load(a); })(); }, [load]);

  const toggle = (role: Role, g: string) => setPick((p) => ({ ...p, [role]: p[role].includes(g) ? p[role].filter((x) => x !== g) : [...p[role], g] }));
  const complete = ROLES.every((r) => pick[r.role].length > 0);
  const save = async () => {
    if (!api || !data?.projectKey) return;
    setBusy(true); setError(null); setSaved(null);
    try {
      const map = await api.save(data.projectKey, pick, data.map?.version ?? 0);
      setData({ ...data, map });
      setSaved(`Saved as version ${map.version}. Sign-offs given under the previous mapping no longer count.`);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };

  return (
    <main className="panel admin">
      <header className="bar"><Mark size={22} /><span className="brand">Redline settings</span><span className="bar-sub">Sign-off roles</span></header>
      <div className="admin-body">
        <p className="muted">
          Choose which Jira groups may sign each role. Redline checks membership on the server at every sign-off, and approval stays blocked
          for a project until all three roles are mapped. The role list and ASIL thresholds are an example policy, not an ISO 26262 requirement.
        </p>
        {error && <div className="flash" role="alert"><Alert size={16} /><span>{error}</span></div>}
        <div className="live" role="status" aria-live="polite">{saved ?? ''}</div>
        {!data ? (!error && <p className="muted" aria-busy="true">Loading…</p>) : (
          <>
            <label className="field">
              <span className="field-label">Project</span>
              <select value={data.projectKey ?? ''} onChange={(e) => api && void load(api, e.target.value)}>
                {data.projects.map((p) => <option key={p.key} value={p.key}>{p.key}: {p.name}</option>)}
              </select>
            </label>
            <p className="meta">{data.map ? `Version ${data.map.version}, set by ${data.map.by} on ${new Date(data.map.at).toLocaleString('en-GB')}.` : 'Not configured: nobody can sign in this project yet.'}</p>
            {ROLES.map((r) => (
              <fieldset key={r.role} className="role-set">
                <legend>{r.label}</legend>
                <p className="meta">{r.hint}</p>
                <div className="chips">
                  {data.groups.map((g) => (
                    <label key={g} className={`chip ${pick[r.role].includes(g) ? 'chip-on' : ''}`}>
                      <input type="checkbox" checked={pick[r.role].includes(g)} onChange={() => toggle(r.role, g)} />{g}
                    </label>
                  ))}
                </div>
              </fieldset>
            ))}
            <div className="admin-actions">
              <button type="button" className="btn btn-primary" disabled={!complete || busy} aria-busy={busy} onClick={() => void save()}>
                {!complete && <Lock size={14} />}{busy ? 'Saving…' : 'Save roles'}
              </button>
              {!complete && <span className="meta">Pick at least one group for every role.</span>}
              {saved && <span className="ok"><Check size={16} />{saved}</span>}
            </div>
            <fieldset className="role-set">
              <legend>Sample project</legend>
              <p className="meta">If the invented sample was loaded by an older Redline, this adds the decision record tables, the superseded D-0 page and the proposed values on the sample change requests. It changes only the sample's own items.</p>
              <div className="admin-actions">
                <button type="button" className="btn" disabled={busy} onClick={() => void (async () => {
                  if (!api) return;
                  setBusy(true); setError(null); setSaved(null);
                  try { setSaved((await api.upgradeSample()).message); } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
                })()}>Update the sample</button>
              </div>
            </fieldset>
            <fieldset className="role-set">
              <legend>Typed safety-case data</legend>
              <p className="meta">Redline reads a <code>redline.safety</code> issue property first (kind, ASIL, ASIL decomposition) and falls back to labels. This writes the property from the labels on every safety item in {data.projectKey} that has none. Existing properties are never overwritten; disagreements are listed and show as UNRESOLVED in reviews.</p>
              <div className="admin-actions">
                {(['check', 'write'] as const).map((mode) => (
                  <button key={mode} type="button" className={mode === 'write' ? 'btn btn-primary' : 'btn'} disabled={busy || !data.projectKey || (mode === 'write' && !migration?.pending)}
                    onClick={() => void (async () => {
                      if (!api || !data.projectKey) return;
                      setBusy(true); setError(null);
                      try { setMigration(await api.migrate(data.projectKey, mode === 'check')); } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
                    })()}>{mode === 'check' ? 'Check' : 'Write properties'}</button>
                ))}
              </div>
              {migration && <div role="status"><p className="ok"><Check size={16} />{migration.message}</p>
                {!!migration.conflicts.length && <ul className="meta">{migration.conflicts.map((c) => <li key={c}>{c}</li>)}</ul>}</div>}
            </fieldset>
          </>
        )}
      </div>
    </main>
  );
}
