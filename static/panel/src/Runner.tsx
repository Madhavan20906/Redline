// "Run as agent": the same MCP tools a coding agent calls, run from the settings page with your own
// permissions. The text is exactly what the agent receives; the Data line is shown as JSON.
import { useState } from 'react';
import diffRaise from '../../../sample-repo/changes/cutoff-raise.diff?raw';
import traceMap from '../../../sample-repo/redline.trace.json?raw';
import { Alert, Check, Lock, Warning } from './icons';

export interface RunResult { tool: string; text: string; ms: number }
type Field = { name: string; label: string; area?: boolean; value: string; hint?: string };

export function toolSpecs(issueKey: string, projectKey: string): { tool: string; label: string; what: string; fields: Field[] }[] {
  return [
    { tool: 'check_patch', label: 'check_patch', what: 'What a coding agent sends before applying a diff. Firewall decision, per-hunk mapping, ASIL, decisions, sign-offs.',
      fields: [{ name: 'diff', label: 'Diff', area: true, value: diffRaise }, { name: 'traceMap', label: 'Trace map (redline.trace.json)', area: true, value: traceMap },
        { name: 'description', label: 'Description', value: 'Raise the charge cutoff to 4.25 V. Changes: charge_cutoff_voltage = 4.25 V' },
        { name: 'changeKey', label: 'Approved change request (optional)', value: '', hint: 'With a key, Redline checks this diff against the patch people approved.' }] },
    { tool: 'check_change', label: 'check_change', what: 'Quick look before editing one file.',
      fields: [{ name: 'filePath', label: 'File path', value: 'src/charge/cutoff.c' }, { name: 'description', label: 'Description', value: 'Raise the charge cutoff to 4.25 V' }] },
    { tool: 'simulate_change', label: 'simulate_change', what: 'What-if on the live safety case. Nothing is written.',
      fields: [{ name: 'issueKey', label: 'Work item', value: issueKey }, { name: 'edits', label: 'Edits (one per line)', area: true, value: 'set charge_cutoff_voltage = 4.20 V',
        hint: 'set <parameter> = <value> <unit> · remove <KEY> · asil <KEY> <QM|A|B|C|D|unknown> · unlink <KEY> <KEY> · link <KEY> <KEY>' }] },
    { tool: 'safety_case_metrics', label: 'safety_case_metrics', what: 'Measured coverage of the project, each number with its work items.', fields: [{ name: 'projectKey', label: 'Project', value: projectKey }] },
    { tool: 'validate_release_readiness', label: 'validate_release_readiness', what: 'The server-side gate for a change.', fields: [{ name: 'issueKey', label: 'Work item', value: issueKey }] },
    { tool: 'explain_approval', label: 'explain_approval', what: 'Why it was approved, and what changed since.', fields: [{ name: 'issueKey', label: 'Work item', value: issueKey }] },
    { tool: 'get_traceability_chain', label: 'get_traceability_chain', what: 'Every retrieved link from hazard to test.', fields: [{ name: 'issueKey', label: 'Work item', value: issueKey }] },
    { tool: 'agent_firewall_log', label: 'agent_firewall_log', what: 'The last coding-agent requests and their decisions.', fields: [{ name: 'projectKey', label: 'Project', value: projectKey }] },
    { tool: 'export_evidence', label: 'export_evidence', what: 'Sealed JSON evidence package with SHA-256 digest.', fields: [{ name: 'issueKey', label: 'Work item', value: issueKey }] },
    { tool: 'verify_evidence', label: 'verify_evidence', what: 'Integrity, origin and audit-chain check of an exported package.', fields: [{ name: 'evidence', label: 'Evidence package JSON', area: true, value: '' }] },
  ];
}

const DECISION = /^Firewall: (ALLOW|BLOCK|REQUIRE_HUMAN_REVIEW|NOT_JUDGED)\b/;
const VERDICT: Record<string, { tone: string; word: string; icon: React.ReactNode }> = {
  ALLOW: { tone: 'ok', word: 'Allow', icon: <Check size={18} /> }, BLOCK: { tone: 'block', word: 'Block', icon: <Lock size={18} /> },
  REQUIRE_HUMAN_REVIEW: { tone: 'review', word: 'Human review', icon: <Warning size={18} /> }, NOT_JUDGED: { tone: 'none', word: 'Not judged', icon: <Alert size={18} /> },
};

export function Runner({ run, open, issueKey, projectKey }: { run: (tool: string, input: Record<string, unknown>) => Promise<RunResult>; open: (key: string) => void; issueKey: string; projectKey: string }) {
  const specs = toolSpecs(issueKey, projectKey);
  const [tool, setTool] = useState(specs[0].tool);
  const [values, setValues] = useState<Record<string, Record<string, string>>>(() => Object.fromEntries(specs.map((s) => [s.tool, Object.fromEntries(s.fields.map((f) => [f.name, f.value]))])));
  const [out, setOut] = useState<RunResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const spec = specs.find((s) => s.tool === tool)!;

  const go = async (t = tool, vals = values[tool]) => {
    setBusy(true); setError(null); setOut(null);
    try {
      const input = Object.fromEntries(Object.entries(vals).filter(([, v]) => v.trim() !== ''));
      const r = await run(t, input);
      setOut(r);
      if (t === 'export_evidence') {   // hand the package straight to verify_evidence
        const json = r.text.split('\n').slice(2).join('\n');
        setValues((v) => ({ ...v, verify_evidence: { evidence: json } }));
      }
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };

  /** The preset: the sample coding agent's diff that raises the cutoff past decision D-1, sent to check_patch. */
  const preset = () => {
    const s = specs[0], vals = Object.fromEntries(s.fields.map((f) => [f.name, f.value]));
    setTool(s.tool); setValues((v) => ({ ...v, [s.tool]: vals })); void go(s.tool, vals);
  };
  const [text, data] = out ? splitData(out.text) : ['', null];
  const decision = DECISION.exec(text)?.[1];
  return (
    <fieldset className="role-set runner">
      <legend>Run as agent</legend>
      <p className="meta">The MCP tools a coding agent calls, run here with your permissions. Nothing to install: the output is exactly what Claude Code or another MCP client receives.</p>
      <div className="preset">
        <div><p className="strong">Preset: a coding agent raises the charge cutoff</p><p className="meta">Sends the sample diff (4.20 V → 4.25 V) to check_patch, as Claude Code would before applying it.</p></div>
        <button type="button" className="btn btn-primary" disabled={busy} aria-busy={busy} onClick={preset}>Run the preset</button>
      </div>
      <label className="field">
        <span className="field-label">Tool</span>
        <select value={tool} onChange={(e) => { setTool(e.target.value); setOut(null); setError(null); }}>
          {specs.map((s) => <option key={s.tool} value={s.tool}>{s.label}</option>)}
        </select>
      </label>
      <p className="meta">{spec.what}</p>
      {spec.fields.map((f) => (
        <label key={f.name} className="field">
          <span className="field-label">{f.label}</span>
          {f.area
            ? <textarea rows={f.name === 'diff' || f.name === 'traceMap' || f.name === 'evidence' ? 6 : 3} spellCheck={false} value={values[tool][f.name]} onChange={(e) => setValues((v) => ({ ...v, [tool]: { ...v[tool], [f.name]: e.target.value } }))} />
            : <input type="text" spellCheck={false} value={values[tool][f.name]} onChange={(e) => setValues((v) => ({ ...v, [tool]: { ...v[tool], [f.name]: e.target.value } }))} />}
          {f.hint && <span className="meta">{f.hint}</span>}
        </label>
      ))}
      <div className="admin-actions">
        <button type="button" className="btn" disabled={busy} aria-busy={busy} onClick={() => void go()}>{busy ? 'Running…' : `Run ${spec.label}`}</button>
      </div>
      {error && <div className="flash" role="alert"><Alert size={16} /><span>{error}</span></div>}
      {out && (
        <div className="runner-result" role="status">
          {decision && (
            <div className={`fw-verdict fw-${VERDICT[decision].tone}`}>
              {VERDICT[decision].icon}<span className="fw-word">{VERDICT[decision].word}</span><span className="fw-sub">Firewall decision for this diff</span>
            </div>
          )}
          {isMetrics(data) && <MetricsTable m={data} open={open} />}
          <div className="term">
            <div className="term-head"><code>{out.tool}</code><span>MCP response · {out.ms} ms</span></div>
            <pre className="runner-out">{text}</pre>
          </div>
          {data != null && <details><summary className="meta">Data (JSON)</summary><pre className="runner-out">{JSON.stringify(data, null, 2)}</pre></details>}
        </div>
      )}
    </fieldset>
  );
}

function splitData(t: string): [string, unknown] {
  const i = t.lastIndexOf('\nData: ');
  if (i < 0) return [t, null];
  try { return [t.slice(0, i), JSON.parse(t.slice(i + 7))]; } catch { return [t, null]; }
}

interface MetricsData { schema: 'redline-metrics/1'; metrics: { id: string; label: string; value: number; total?: number; percent?: number; keys: string[]; note?: string }[] }
const isMetrics = (x: unknown): x is MetricsData => !!x && (x as MetricsData).schema === 'redline-metrics/1';

function MetricsTable({ m, open }: { m: MetricsData; open: (key: string) => void }) {
  return (
    <table className="metrics">
      <thead><tr><th scope="col">Measure</th><th scope="col">Value</th><th scope="col">Work items</th></tr></thead>
      <tbody>
        {m.metrics.map((x) => (
          <tr key={x.id}>
            <th scope="row">{x.label}{x.note && <span className="meta"> {x.note}</span>}</th>
            <td className="num">{x.total !== undefined ? <>{x.percent}%<span className="meta"> ({x.value}/{x.total})</span></> : x.value}</td>
            <td>{x.keys.length ? x.keys.slice(0, 30).map((k) => <button key={k} type="button" className="keylink" onClick={() => open(k)}>{k}</button>) : <span className="meta">none</span>}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
