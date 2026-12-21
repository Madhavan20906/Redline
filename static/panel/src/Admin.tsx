// Redline settings (Jira admin page): which Jira groups may sign each role, per project.
import { useCallback, useEffect, useState } from 'react';
import type { RoleMap, SafetyPolicy } from '../../../src/engine/policy';
import { Alert, Check, Lock, Mark } from './icons';
import { Runner, RunResult } from './Runner';

type Role = 'owner' | 'safety-engineer' | 'safety-manager';
const ROLES: { role: Role; label: string; hint: string }[] = [
  { role: 'owner', label: 'Owner', hint: 'Owns the affected requirement. Signs every safety-relevant change.' },
  { role: 'safety-engineer', label: 'Safety engineer', hint: 'Functional-safety engineer. From ASIL A. Independent of the change author and assignee.' },
  { role: 'safety-manager', label: 'Safety manager', hint: 'From ASIL C, or whenever the result is incomplete. Independent of the change author and assignee.' },
];
interface Setup { roles: boolean; rolesFromSample: boolean; sample: boolean; sampleProject?: string; sampleChange?: string; agentRequests: number; lastAgentRequest?: string; connector: boolean }
type Evidence = NonNullable<SafetyPolicy['evidence']>;
interface PolicyInfo { version: number; name: string; evidence: Evidence | null }
interface Loaded { projects: { key: string; name: string }[]; groups: string[]; groupTotal?: number; policy?: PolicyInfo | null; projectKey?: string; map: RoleMap | null; setup?: Setup | null }
export interface AdminApi { load(projectKey?: string, groupQuery?: string): Promise<Loaded>; saveEvidence(projectKey: string, evidence: Evidence, version: number): Promise<PolicyInfo>; save(projectKey: string, roles: Record<Role, string[]>, version: number): Promise<RoleMap>; upgradeSample(): Promise<{ upgraded: boolean; message: string }>; migrate(projectKey: string, dryRun: boolean): Promise<Migration>; run(tool: string, input: Record<string, unknown>): Promise<RunResult>; open(key: string): void }
interface Migration { written: number; pending: number; already: number; conflicts: string[]; message: string }

async function forgeAdmin(): Promise<AdminApi> {
  const { invoke, router } = await import('@forge/bridge');
  const call = async <T,>(key: string, payload: Record<string, unknown>) => {
    const res = (await invoke(key, payload)) as T | { error: string };
    if (res && typeof res === 'object' && 'error' in res) throw new Error((res as { error: string }).error);
    return res as T;
  };
  return {
    load: (projectKey, groupQuery) => call<Loaded>('adminLoad', { projectKey, groupQuery }),
    saveEvidence: (projectKey, evidence, version) => call<PolicyInfo>('adminSaveEvidence', { projectKey, evidence, version }),
    save: (projectKey, roles, version) => call<RoleMap>('adminSave', { projectKey, roles, version }),
    upgradeSample: () => call<{ upgraded: boolean; message: string }>('adminUpgradeSample', {}),
    migrate: (projectKey, dryRun) => call<Migration>('adminMigrate', { projectKey, dryRun }),
    run: (tool, input) => call<RunResult>('adminRun', { tool, input }),
    open: (key) => void router.open(`/browse/${encodeURIComponent(key)}`),
  };
}

function devAdmin(): AdminApi {
  let map: RoleMap | null = null;
  let policy: PolicyInfo = { version: 3, name: 'Redline default (example)', evidence: { maxAgeDays: 365, sources: [{ name: 'CI (JUnit)', kind: 'junit', url: 'https://raw.githubusercontent.com/acme/bms/main/ci/junit.xml' }] } };
  const groups = ['bms-owners', 'fusa-engineers', 'jira-admins', 'jira-users', 'safety-managers'];
  return {
    saveEvidence: async (_k, evidence, version) => (policy = { ...policy, version: version + 1, evidence: evidence.sources.length ? evidence : null }),
    load: async (k, q) => ({ groupTotal: q ? 1 : 140, policy, projects: [{ key: 'BS', name: 'Battery systems' }, { key: 'KAN', name: 'Team board' }], groups: q ? groups.filter((g) => g.includes(q)) : groups, projectKey: k ?? 'BS', map,
      setup: { roles: true, rolesFromSample: !map, sample: true, sampleProject: 'BS', sampleChange: 'BS-17', agentRequests: 3, lastAgentRequest: '2026-12-20T08:12:00Z', connector: true } }),
    run: async (tool) => { await new Promise((r) => setTimeout(r, 300)); return { tool, ms: 1840, text: DEV_OUTPUT[tool] ?? `${tool}: (dev preview has no canned output for this tool)` }; },
    open: (key) => console.info('open', key),
    save: async (_k, roles, version) => (map = { version: version + 1, by: 'Ada Admin', at: new Date().toISOString(),
      roles: Object.fromEntries(Object.entries(roles).map(([r, g]) => [r, { groups: g, users: [] }])) as unknown as RoleMap['roles'] }),
    upgradeSample: async () => ({ upgraded: false, message: 'No sample project is loaded on this site.' }),
    migrate: async (k, dryRun) => ({ written: dryRun ? 0 : 12, pending: dryRun ? 12 : 0, already: 3, conflicts: ['BS-9: property says fsr, labels say tsr. Fix one; the property was used.'],
      message: `${dryRun ? 'Would write' : 'Wrote'} the typed property on 12 item(s) in ${k}; 3 already had it; 1 disagree with their labels (left alone, shown as UNRESOLVED in reviews).` }),
  };
}

const DEV_OUTPUT: Record<string, string> = {
  check_patch: 'Firewall: BLOCK. Verdict: CHANGE_REQUEST_REQUIRED. Highest ASIL C.\n- src/charge/cutoff.c @@ -2,7 +2,7 @@ [CUTOFF_MV]: MAPPED (symbol-level) → BS-11. CUTOFF_MV is mapped to BS-11 in the trace map.\nReaches safety goal BS-5, hazard BS-3.\nTests to re-run: BS-14 (last: passed), BS-15 (last: passed).\nDecision D-1: high priority. The change sets charge_cutoff_voltage to 4.25 V, outside the accepted limit ≤ 4.2 V. A person must confirm or dismiss it.\nSign-offs needed: owner, safety engineer and safety manager.\nDo not apply this change yet. Call open_change_request so it gets a Redline review and human sign-off, then wait for approval.\nData: {"schema":"redline-check-patch/1","verdict":"CHANGE_REQUEST_REQUIRED","asil":"C"}',
  safety_case_metrics: 'Safety-case health for BS: 13 items, measured from the graph (no estimates).\n- Requirements that trace to a safety goal: 6 of 7 (85.7%)\nData: {"schema":"redline-metrics/1","metrics":[{"id":"traced","label":"Requirements that trace to a safety goal","value":6,"total":7,"percent":85.7,"keys":["BS-7","BS-8","BS-9","BS-10","BS-11","BS-12"]},{"id":"no-goal","label":"Requirements with no path to a safety goal","value":1,"keys":["BS-13"]},{"id":"unknown-asil","label":"Safety goals with no ASIL","value":0,"keys":[]},{"id":"conflicts","label":"Change requests with a high-priority decision conflict","value":1,"total":2,"percent":50,"keys":["BS-17"]}]}',
};

export function Admin() {
  const [api, setApi] = useState<AdminApi | null>(null);
  const [data, setData] = useState<Loaded | null>(null);
  const [pick, setPick] = useState<Record<Role, string[]>>({ owner: [], 'safety-engineer': [], 'safety-manager': [] });
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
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

  /** Searches Jira's groups without touching what is ticked. */
  const findGroups = async () => {
    if (!api || !data) return;
    setBusy(true); setError(null);
    try { const { groups, groupTotal } = await api.load(data.projectKey, query); setData({ ...data, groups, groupTotal }); } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };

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
            {data.setup && <Checklist s={data.setup} project={data.projectKey ?? ''} />}
            <label className="field">
              <span className="field-label">Project</span>
              <select value={data.projectKey ?? ''} onChange={(e) => api && void load(api, e.target.value)}>
                {data.projects.map((p) => <option key={p.key} value={p.key}>{p.key}: {p.name}</option>)}
              </select>
            </label>
            {api && data.projectKey && <Runner run={api.run} open={api.open} projectKey={data.projectKey}
              issueKey={data.setup?.sampleProject === data.projectKey && data.setup.sampleChange ? data.setup.sampleChange : `${data.projectKey}-1`} />}
            <p className="meta">{data.map ? `Version ${data.map.version}, set by ${data.map.by} on ${new Date(data.map.at).toLocaleString('en-GB')}.` : data.setup?.rolesFromSample ? 'No groups mapped yet: only the person who loaded the sample can sign here.' : 'Not configured: nobody can sign in this project yet.'}</p>
            {((data.groupTotal ?? 0) > data.groups.length || query) && (
              <form className="field" onSubmit={(e) => { e.preventDefault(); void findGroups(); }}>
                <label className="field-label" htmlFor="group-query">Find a group</label>
                <span className="find-row"><input id="group-query" type="text" value={query} onChange={(e) => setQuery(e.target.value)} /><button type="submit" className="btn" disabled={busy}>Search</button></span>
                <span className="meta" role="status">Showing {data.groups.length} of {data.groupTotal} groups. Groups you ticked stay ticked.</span>
              </form>
            )}
            {ROLES.map((r) => (
              <fieldset key={r.role} className="role-set">
                <legend>{r.label}</legend>
                <p className="meta">{r.hint}</p>
                <div className="chips">
                  {[...new Set([...pick[r.role], ...data.groups])].sort((a, b) => a.localeCompare(b)).map((g) => (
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
            {api && data.projectKey && data.policy && <EvidenceForm key={`${data.projectKey}-${data.policy.version}`} policy={data.policy} project={data.projectKey}
              save={async (ev) => { const policy = await api.saveEvidence(data.projectKey!, ev, data.policy!.version); setData({ ...data, policy }); }} />}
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

/** Where Redline reads test results for this project. Remounted with the saved version, so the form always starts from what is stored. */
function EvidenceForm({ policy, project, save }: { policy: PolicyInfo; project: string; save: (e: Evidence) => Promise<void> }) {
  const [sources, setSources] = useState<Evidence['sources']>(policy.evidence?.sources ?? []);
  const [age, setAge] = useState(String(policy.evidence?.maxAgeDays ?? 365));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const edit = (i: number, over: Partial<Evidence['sources'][number]>) => setSources(sources.map((s, j) => (j === i ? { ...s, ...over } : s)));
  const submit = async () => {
    setBusy(true); setError(null);
    try { await save({ maxAgeDays: Number(age), sources }); } catch (e) { setError(e instanceof Error ? e.message : String(e)); setBusy(false); }
  };
  return (
    <form className="role-set" aria-labelledby="ev-legend" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <h2 id="ev-legend" className="legend">Test results</h2>
      <p className="meta">Redline reads the latest result of each test in {project} from these files at every review: JUnit XML from CI, or an ALM export (<code>redline-alm/1</code> JSON). Both have to be public files on raw.githubusercontent.com. With no source, it reads the "Last result:" line on the test work item. Policy version {policy.version}.</p>
      {sources.map((s, i) => (
        <div key={i} className="source" role="group" aria-label={`Source ${i + 1}`}>
          <label className="field"><span className="field-label">Name</span><input type="text" value={s.name} maxLength={60} required onChange={(e) => edit(i, { name: e.target.value })} /></label>
          <label className="field"><span className="field-label">Format</span>
            <select value={s.kind} onChange={(e) => edit(i, { kind: e.target.value as 'junit' | 'alm' })}><option value="junit">JUnit XML</option><option value="alm">ALM export</option></select></label>
          <label className="field source-url"><span className="field-label">File URL</span><input type="text" inputMode="url" value={s.url} required placeholder="https://raw.githubusercontent.com/…" onChange={(e) => edit(i, { url: e.target.value })} /></label>
          <button type="button" className="btn btn-sm" aria-label={`Remove source ${i + 1}`} onClick={() => setSources(sources.filter((_, j) => j !== i))}>Remove</button>
        </div>
      ))}
      {sources.length > 0 && <label className="field"><span className="field-label">Oldest result that counts, in days</span><input type="text" inputMode="numeric" value={age} onChange={(e) => setAge(e.target.value)} /></label>}
      {error && <div className="flash" role="alert"><Alert size={16} /><span>{error}</span></div>}
      <div className="admin-actions">
        <button type="button" className="btn" disabled={sources.length >= 5} onClick={() => setSources([...sources, { name: '', kind: 'junit', url: '' }])}>Add a source</button>
        <button type="submit" className="btn btn-primary" disabled={busy} aria-busy={busy}>{busy ? 'Saving…' : 'Save test results'}</button>
        <span className="meta">Saving changes the policy version, so open reviews in {project} need new sign-offs.</span>
      </div>
    </form>
  );
}

/** "How would my team adopt this": four steps, each read from stored state. */
function Checklist({ s, project }: { s: Setup; project: string }) {
  const steps = [
    { done: s.roles, label: 'Sign-off roles mapped', detail: s.rolesFromSample ? `Sample project: every role goes to whoever loaded the sample. Map Jira groups below for real use.` : s.roles ? `Groups are mapped for ${project}.` : `Map a Jira group to each role below. Until then nobody can sign in ${project}.` },
    { done: s.sample, label: 'Safety case in Jira', detail: s.sample ? `Sample loaded in ${s.sampleProject}${s.sampleChange ? `; try it on ${s.sampleChange}` : ''}.` : 'Open any work item, open Redline and click Load sample, or label your own items (safety-goal, safety-tsr, …).' },
    { done: s.agentRequests > 0, label: 'Coding agents connected (MCP)', detail: s.agentRequests ? `${s.agentRequests} agent request${s.agentRequests > 1 ? 's' : ''} answered for ${project}${s.lastAgentRequest ? `, last ${new Date(s.lastAgentRequest).toLocaleString('en-GB')}` : ''}.` : 'An org admin turns on "Expose tools to MCP-compatible apps" for the Redline app in Atlassian Administration → Connected apps. Or try the tools right here with Run as agent.' },
    { done: s.connector, label: 'Evidence connector (Teamwork Graph)', detail: s.connector ? 'Connected: reviews read evidence back from the Teamwork Graph.' : 'Atlassian Administration → Connectors → Redline safety evidence → Connect, with your evidence register URL.' },
  ];
  const done = steps.filter((x) => x.done).length;
  return (
    <section className="checklist" aria-label="Setup">
      <p className="checklist-head"><strong>Setup: {done} of {steps.length} done</strong></p>
      <ol>
        {steps.map((x) => (
          <li key={x.label} className={x.done ? 'step-done' : ''}>
            <span className="step-mark" aria-hidden="true">{x.done ? <Check size={14} /> : null}</span>
            <span><span className="step-label">{x.label}</span><span className="sr-only">{x.done ? ' (done)' : ' (to do)'}</span><span className="meta step-detail">{x.detail}</span></span>
          </li>
        ))}
      </ol>
    </section>
  );
}
