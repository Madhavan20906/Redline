import { useCallback, useEffect, useRef, useState } from 'react';
import type { Asil, Role, SafetyNode } from '../../../src/engine/model';
import type { PanelData, Verdict } from '../../../src/panel/view';
import { gate, impactTree, openTests, signoffRows } from '../../../src/panel/view';
import { testState } from '../../../src/engine/evidence';
import { ROLE_LABEL } from '../../../src/engine/signoffs';
import type { Api } from './api';
import { getApi } from './api';
import { TraceGraph } from './TraceGraph';
import { WhatIf } from './WhatIf';
import { VerdictStrip } from './Verdict';
import { Gauge, fmt, limits } from './Gauge';
import type { PanelSimulation } from '../../../src/engine/simulate';

/** What the engine's priority means, in words a reviewer can act on. */
const PRIORITY = { high: 'High priority: outside the accepted limit', medium: 'Medium priority: needs a manual check', low: 'Low priority' } as const;
const EV_TONE = { PASSED: 'pill-success', FAILED: 'pill-danger', STALE: 'pill-warning', MISSING: 'pill-warning', UNAVAILABLE: 'pill-danger' } as const;
import { Alert, Check, Chevron, Close, External, Info, Lock, Mark, Refresh, Warning } from './icons';

// ---------- formatting ----------
const dt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const dShort = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const monthYear = new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric' });
const when = (iso: string) => dt.format(new Date(iso));
const whenShort = (iso: string) => dShort.format(new Date(iso));
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const list = (xs: string[]) => xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
const decisionRef = (title: string) => title.split(' ')[0];
/** Keeps issue keys like SG-1 from breaking at the hyphen. */
const keepKeys = (text: string) => text.split(/(\b[A-Z][A-Z0-9]*-\d+\b)/).map((part, i) => i % 2 ? <span key={i} className="nowrap">{part}</span> : part);

// ---------- small parts ----------
function AsilBadge({ asil, size = 'md' }: { asil?: Asil; size?: 'sm' | 'md' }) {
  const label = asil ? (size === 'sm' ? asil : asil === 'QM' ? 'QM' : `ASIL ${asil}`) : 'ASIL unknown';
  return <span className={`asil asil-${asil ?? 'unknown'} asil-${size}`} title={asil ? `ASIL ${asil}` : 'No path to a safety goal'}>{label}</span>;
}

type PillTone = 'success' | 'warning' | 'danger' | 'neutral';
const FW: Record<NonNullable<PanelData['firewall']>[number]['decision'], [PillTone, string]> = {
  ALLOW: ['success', 'Allow'], BLOCK: ['danger', 'Block'], REQUIRE_HUMAN_REVIEW: ['warning', 'Human review'], NOT_JUDGED: ['neutral', 'Not judged'] };
const Pill = ({ tone, children }: { tone: PillTone; children: React.ReactNode }) => <span className={`pill pill-${tone}`}>{children}</span>;

function Key({ node, onOpen }: { node: Pick<SafetyNode, 'key'>; onOpen: (k: string) => void }) {
  return <button type="button" className="key" onClick={() => onOpen(node.key)} title={`Open ${node.key}`}>{node.key}</button>;
}

function Notice({ tone, icon, title, children }: { tone: 'danger' | 'warning' | 'info'; icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <div className={`notice notice-${tone}`} role={tone === 'danger' ? 'alert' : undefined}>
      <span className="notice-icon">{icon}</span>
      <div><p className="notice-title">{title}</p><p className="notice-body">{children}</p></div>
    </div>
  );
}

function Section({ id, title, count, aside, summary, open = true, children }: {
  id?: string; title: string; count?: number; aside?: string; summary?: React.ReactNode; open?: boolean; children: React.ReactNode;
}) {
  return (
    <details id={id} className="section" open={open}>
      <summary>
        <Chevron size={14} className="section-chevron" />
        <h3>{title}{count !== undefined && <span className="count"> · {count}</span>}</h3>
        {summary && <span className="section-summary">{summary}</span>}
        {aside && <span className="section-aside">{aside}</span>}
      </summary>
      <div className="section-body">{children}</div>
    </details>
  );
}

/** With the graph on screen the list is the text fallback, folded; alone, it is the view. */
const Tree = ({ graphShown, children }: { graphShown: boolean; children: React.ReactNode }) => graphShown
  ? <details className="tree-fold"><summary>List view, with summaries and code files</summary>{children}</details> : <>{children}</>;

// ---------- the app ----------
type Busy = null | string;

export function App() {
  const api = useRef<Api | null>(null);
  const [data, setData] = useState<PanelData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [flash, setFlash] = useState<{ tone: 'danger' | 'success'; text: string } | null>(null);

  const load = useCallback(async () => {
    setError(null); setData(null);
    try {
      api.current ??= await getApi();
      setData(await api.current.load());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  /** Runs an action; on failure keeps the current data and says what failed. */
  const act = useCallback(async (id: string, run: (a: Api) => Promise<PanelData>, ok?: string, failed?: string) => {
    if (!api.current) return;
    setBusy(id); setFlash(null);
    try {
      setData(await run(api.current));
      if (ok) setFlash({ tone: 'success', text: ok });
    } catch (e) {
      setFlash({ tone: 'danger', text: `${failed ?? 'That didn\'t work.'} ${e instanceof Error ? e.message : ''}`.trim() });
    } finally {
      setBusy(null);
    }
  }, []);

  const open = (key: string) => api.current?.openIssue(key);
  const openUrl = (url: string) => api.current?.openUrl(url);
  const simulate = useCallback((edits: string) => api.current!.simulate(edits), []);   // stable: What if re-simulates when it changes

  return (
    <div className="panel">
      <header className="bar">
        <Mark size={22} />
        <span className="brand">Redline</span>
        <span className="bar-sub">Impact review</span>
        <button type="button" className="btn btn-quiet bar-rerun" onClick={load} disabled={!data && !error}>
          <Refresh size={14} />Re-run
        </button>
      </header>

      <div className="live" role="status" aria-live="polite">{flash?.tone === 'success' ? flash.text : ''}</div>
      {flash?.tone === 'danger' && (
        <div className="flash" role="alert">
          <Alert size={16} /><span>{flash.text}</span>
          <button type="button" className="icon-btn" aria-label="Dismiss message" onClick={() => setFlash(null)}><Close size={14} /></button>
        </div>
      )}

      {error ? <ErrorView message={error} onRetry={load} />
        : !data ? <Loading />
          : <Loaded d={data} busy={busy} act={act} open={open} openUrl={openUrl} simulate={simulate} />}
    </div>
  );
}

type ActFn = (id: string, run: (a: Api) => Promise<PanelData>, ok?: string, failed?: string) => Promise<void>;

type Simulate = (edits: string) => Promise<PanelSimulation>;
function Loaded({ d, busy, act, open, openUrl, simulate }: { d: PanelData; busy: Busy; act: ActFn; open: (k: string) => void; openUrl: (u: string) => void; simulate: Simulate }) {
  const r = d.result;
  return (
    <>
      {d.onboarding.show && <Onboarding d={d} busy={busy} act={act} open={open} />}
      {r.relevance === 'not-in-safety-case'
        ? <NotInCase d={d} busy={busy} act={act} />
        : <Impact d={d} busy={busy} act={act} open={open} openUrl={openUrl} simulate={simulate} />}
    </>
  );
}

// ---------- states ----------
function Loading() {
  return (
    <div className="loading" aria-busy="true">
      <p className="muted" role="status">Walking the safety graph…</p>
      <div className="sk-row"><span className="sk" style={{ width: 64, height: 24 }} /><span className="sk" style={{ width: 96, height: 24 }} /></div>
      <span className="sk" style={{ width: '90%', height: 20 }} />
      <span className="sk" style={{ width: '60%', height: 20 }} />
      <div className="sk-meter">{[0, 1, 2, 3].map((i) => <span key={i} className="sk" style={{ height: 40 }} />)}</div>
      {[0, 1, 2].map((i) => <span key={i} className="sk" style={{ height: 44 }} />)}
    </div>
  );
}

function ErrorView({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="state">
      <Notice tone="danger" icon={<Alert size={18} />} title="Redline couldn't analyse this work item">{message}</Notice>
      <p className="muted">Nothing was recorded. Approval for this change stays blocked until the analysis runs.</p>
      <button type="button" className="btn btn-primary" onClick={onRetry}>Try again</button>
    </div>
  );
}

function Onboarding({ d, busy, act, open }: { d: PanelData; busy: Busy; act: ActFn; open: (k: string) => void }) {
  const o = d.onboarding;
  const onSample = o.sampleChangeKey === d.issueKey;
  const steps = [
    { title: 'Load the sample safety project', note: '16 work items and 4 decision pages for a battery system, all invented.', done: o.sampleLoaded },
    { title: `Open ${o.sampleChangeKey ?? 'the sample change'}`, note: 'A change that raises the charge cutoff voltage.', done: o.sampleLoaded && onSample },
    { title: 'Send it to Redline review', note: 'Watch approval stay locked until every role signs.', done: o.reviewSent },
  ];
  const current = steps.findIndex((s) => !s.done);
  return (
    <section className="onboarding" aria-labelledby="ob-title">
      <div className="ob-head">
        <h2 id="ob-title">Welcome to Redline</h2>
        <button type="button" className="icon-btn" aria-label="Dismiss the welcome guide" onClick={() => act('dismiss', (a) => a.dismissOnboarding())}><Close size={16} /></button>
      </div>
      <p className="muted">See what a change breaks before anyone approves it. Three steps, about two minutes.</p>
      <ol className="steps">
        {steps.map((s, i) => (
          <li key={s.title} className={s.done ? 'done' : i === current ? 'current' : ''}>
            <span className="step-dot" aria-hidden="true">{s.done ? <Check size={13} /> : i + 1}</span>
            <div><p className="step-title">{s.title}{s.done && <span className="sr"> (done)</span>}</p><p className="step-note">{s.note}</p></div>
          </li>
        ))}
      </ol>
      {current === 0 && <button type="button" className="btn btn-primary btn-block" aria-busy={busy === 'sample'} disabled={!!busy} onClick={() => act('sample', (a) => a.loadSample(), 'Sample safety project loaded.', 'Couldn\'t load the sample project.')}>{busy === 'sample' ? 'Creating 16 work items…' : 'Load the sample safety project'}</button>}
      {current === 1 && o.sampleChangeKey && <button type="button" className="btn btn-primary btn-block" onClick={() => open(o.sampleChangeKey!)}>Open {o.sampleChangeKey}</button>}
      {current === 2 && <button type="button" className="btn btn-primary btn-block" aria-busy={busy === 'review'} disabled={!!busy} onClick={() => act('review', (a) => a.sendReview(), 'Review posted.', 'Couldn\'t post the review.')}>{busy === 'review' ? 'Posting the review…' : 'Send to Redline review'}</button>}
    </section>
  );
}

function NotInCase({ d, busy, act }: { d: PanelData; busy: Busy; act: ActFn }) {
  return (
    <div className="state">
      <span className="asil asil-unknown asil-md asil-none">No safety link</span>
      <h2 className="headline">{d.issueKey} isn't linked to anything in the safety case.</h2>
      <p className="muted">Redline can't see a path from this work item to a requirement, so it can't judge the change. If it touches safety-related behaviour, link it to the requirement it changes (<b>Link work item → relates to</b>), then re-run.</p>
      {!d.onboarding.sampleLoaded && (
        <button type="button" className="btn btn-link" aria-busy={busy === 'sample'} disabled={!!busy} onClick={() => act('sample', (a) => a.loadSample(), 'Sample safety project loaded.', 'Couldn\'t load the sample project.')}>Load the sample safety project</button>
      )}
    </div>
  );
}

function Impact({ d, busy, act, open, openUrl, simulate }: { d: PanelData; busy: Busy; act: ActFn; open: (k: string) => void; openUrl: (u: string) => void; simulate: Simulate }) {
  const r = d.result;
  const g = gate(d);
  const rows = signoffRows(d);
  const unknown = r.relevance === 'unknown';
  const noGoal = r.gaps.filter((x) => x.type === 'no-goal');
  const approved = !!d.approval;
  const ready = g.canApprove;
  const settled = approved || ready;     // fold the detail once nothing is left to do

  const tone: 'blocked' | 'ready' | 'approved' | 'unknown' = approved ? 'approved' : ready ? 'ready' : unknown ? 'unknown' : 'blocked';

  const goals = r.goals.map((x) => x.key);
  const confirmed = r.decisions.filter((x) => d.verdicts[x.id]?.verdict === 'conflict').map((x) => decisionRef(x.title));
  const headline = approved ? `Approved by ${d.approval!.by}, ${when(d.approval!.at)}.`
    : ready ? `Every required role has signed off${confirmed.length ? `, with ${list(confirmed)} accepted as ${confirmed.length === 1 ? 'a conflict' : 'conflicts'}` : ''}. You can approve this change.`
      : unknown ? `${list(noGoal.map((x) => x.key!))} ${noGoal.length === 1 ? 'has' : 'have'} no path to any safety goal.`
        : `This change reaches safety goal${goals.length === 1 ? '' : 's'} ${list(goals)}${r.decisions.length ? ` and may conflict with ${r.decisions.length === 1 ? 'a past decision' : `${r.decisions.length} past decisions`}` : ''}.`;

  const tree = impactTree(r);
  const lims = limits(r);
  const sign = (role: Role, label: string) => act(`sign-${role}`, (a) => a.sign(role), `Signed off as ${label.toLowerCase()}.`, 'Couldn\'t record your sign-off.');
  const setVerdict = (id: string, v: Verdict) => act(`verdict-${id}`, (a) => a.verdict(id, v), v === 'conflict' ? `${id} marked as a conflict.` : `${id} marked as not a conflict.`, 'Couldn\'t save your answer.');

  return (
    <>
      <VerdictStrip d={d} g={g} tone={tone} badge={<AsilBadge asil={r.highestAsil} />} headline={keepKeys(headline)}
        meta={`Analysed ${when(r.computedAt)} · deterministic graph walk · ${plural(r.visitedCount, 'item')} visited · ${d.source === 'teamwork-graph' ? 'Teamwork Graph' : 'Jira links'}`}>
        {unknown && !settled && <p className="verdict-note">Redline can't tell whether this matters for safety, so a safety engineer must decide.</p>}
      </VerdictStrip>

      {d.warning && <div className="notices"><Notice tone="warning" icon={<Warning size={18} />} title="Approved, with something left to do">{d.warning}</Notice></div>}
      {!d.decisionsReadable && (
        <div className="notices"><Notice tone="danger" icon={<Alert size={18} />} title="Decisions couldn't be checked">
          Redline can't read the Confluence pages labelled safety-decision. Affected items, tests and sign-offs are complete, but approval stays blocked: a missed conflict is the costly mistake.
        </Notice></div>
      )}
      {(d.roleMap === null || d.invalidated) && (
        <div className="notices">
          {d.roleMap === null && <Notice tone="warning" icon={<Lock size={18} />} title="Nobody can sign yet">
            No sign-off roles are mapped to Jira groups for this project. A Jira admin sets them in Apps → Redline settings. Redline never lets just anyone sign.
          </Notice>}
          {d.invalidated && <Notice tone="warning" icon={<Warning size={18} />} title="The safety case changed after people signed">
            {d.invalidated.signatures ? `${plural(d.invalidated.signatures, 'sign-off')} no longer count${d.invalidated.signatures === 1 ? 's' : ''}` : 'Sign-offs still count'}
            {d.invalidated.approval ? ' and the approval was withdrawn' : ''}. {d.invalidated.changes.join(' ')}
          </Notice>}
        </div>
      )}
      {(r.truncated || d.sourceNote) && (
        <div className="notices">
          {r.truncated && <Notice tone="warning" icon={<Warning size={18} />} title="500-item limit reached">The walk stopped early, so results may be incomplete. A safety manager must sign off whatever the ASIL.</Notice>}
          {d.sourceNote && <Notice tone="info" icon={<Info size={18} />} title="Read from Jira links">{d.sourceNote}</Notice>}
        </div>
      )}

      <Section title="Affected" open={!settled}
        summary={settled ? tree.map((t) => t.node.key).join(' · ') : undefined}>
        {tree.length > 0 && <TraceGraph r={r} onOpen={open} />}
        {tree.length === 0 ? <p className="muted">Nothing above or below the changed items.</p> : (
          <Tree graphShown={tree.length > 1}>
          <ul className="tree">
            {tree.map(({ node, depth, changed }) => (
              <li key={node.key} className={changed ? 'tree-row changed' : 'tree-row'} style={{ '--depth': depth } as React.CSSProperties}>
                <Key node={node} onOpen={open} />
                <div className="tree-text">
                  <span className="tree-summary">{node.summary}</span>
                  {node.files?.map((f) => <code key={f} className="path">{f}</code>)}
                </div>
                {node.kind === 'goal' && <AsilBadge asil={node.asil} size="sm" />}
                {changed && <span className="tag">changed</span>}
              </li>
            ))}
          </ul>
          </Tree>
        )}
      </Section>

      <Section id="sec-decisions" title="Decisions" count={r.decisions.length} open={!settled}
        summary={settled ? r.decisions.map((x) => `${decisionRef(x.title)} · ${d.verdicts[x.id]?.verdict === 'conflict' ? 'conflict confirmed' : 'not a conflict'}`).join(', ') || 'none' : undefined}>
        {r.decisions.length === 0 ? <p className="muted">No decision page is linked to the affected items.</p> : r.decisions.map((x) => {
          const v = d.verdicts[x.id];
          return (
            <article key={x.id} className={`decision${v ? '' : ' decision-open'}`}>
              <div className="decision-head">
                <span className="mono-sm">{decisionRef(x.title)}{x.date && ` · ${monthYear.format(new Date(x.date))}`}</span>
                {v ? <Pill tone={v.verdict === 'conflict' ? 'warning' : 'neutral'}>{v.verdict === 'conflict' ? 'Conflict confirmed' : 'Not a conflict'}</Pill>
                  : <Pill tone={x.priority === 'low' || !x.priority ? 'neutral' : 'warning'}>{PRIORITY[x.priority ?? 'low']}</Pill>}
              </div>
              <p className="decision-title">{x.title.replace(/^\S+\s/, '')}</p>
              {x.excerpt && <blockquote>{x.excerpt}</blockquote>}
              {x.reason && <p className={x.priority === 'high' ? 'decision-reason decision-reason-high' : 'decision-reason'}>{x.reason}</p>}
              {(() => { const l = lims.find((m) => m.title === x.title); return l && l.proposed !== undefined && <Gauge l={l} value={l.proposed} label={`change: ${fmt(l.proposed, l)}`} />; })()}
              {v && <p className="meta">Marked by {v.by}, {whenShort(v.at)}.{approved ? '' : ' You can change the answer until the change is approved.'}</p>}
              <div className="decision-actions">
                {!approved && (
                  <div className="seg-ctl" role="group" aria-label={`Your answer for ${decisionRef(x.title)}`}>
                    {(['conflict', 'no-conflict'] as Verdict[]).map((opt) => (
                      <button key={opt} type="button" className="btn btn-sm" aria-pressed={v?.verdict === opt}
                        disabled={!!busy} aria-busy={busy === `verdict-${x.id}`} onClick={() => setVerdict(x.id, opt)}>
                        {v?.verdict === opt && <Check size={13} />}{opt === 'conflict' ? 'Confirm conflict' : 'Not a conflict'}
                      </button>
                    ))}
                  </div>
                )}
                {x.url && <button type="button" className="btn btn-link btn-sm push" onClick={() => openUrl(x.url!)}>Open page<External size={13} /></button>}
              </div>
            </article>
          );
        })}
        {!!r.history?.length && <p className="meta">History, not conflicts: {r.history.map((x) => `${decisionRef(x.title)} (superseded)`).join(', ')}</p>}
      </Section>

      {d.proposal && <Patch d={d} />}

      {d.graphEvidence && (
        <Section title="Evidence in Teamwork Graph" count={d.graphEvidence.records.length} open={!settled} aside="read back during this review">
          {!d.graphEvidence.connections ? <p className="muted">No Redline evidence connector is connected on this site. An admin connects it in Atlassian Administration → Connectors.</p>
            : d.graphEvidence.records.length === 0 ? <p className="muted">None of the {d.graphEvidence.checked} evidence records in the graph is linked to these items.</p> : (
            <ul className="rows">
              {d.graphEvidence.records.map((e) => (
                <li key={`${e.connectionId}-${e.id}`} className="row ev-row">
                  <code className="path">{e.id}</code>
                  <div className="grow">
                    <span>{e.url ? <a href={e.url} target="_blank" rel="noreferrer">{e.title}</a> : e.title}</span>
                    <span className="meta ev-detail">Covers {e.covers.join(', ')}{e.labels.length ? ` · ${e.labels.join(' · ')}` : ''}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {d.graphEvidence.error && <p className="meta">{d.graphEvidence.error}</p>}
        </Section>
      )}

      <Section id="sec-tests" title="Tests to re-run" count={r.reverify.length} open={!settled}
        summary={settled ? r.reverify.map((t) => t.key).join(', ') || 'none' : undefined}>
        {r.reverify.length === 0 ? <p className="muted">No test sits below the changed items.</p> : (
          <ul className="rows">
            {r.reverify.map((t) => {
              const s = testState(t, r.evidence), taken = d.accepted?.[t.key];
              return (
                <li key={t.key} className="row ev-row"><Key node={t} onOpen={open} />
                  <div className="grow">
                    <span>{t.summary}</span>
                    <span className="meta ev-detail">{s.detail}</span>
                    {taken && <span className="meta ev-detail">{taken.by} accepted on {whenShort(taken.at)} that it is re-run before release.</span>}
                    {!approved && openTests(d).includes(t) && (
                      <button type="button" className="btn btn-sm ev-accept" disabled={!!busy} aria-busy={busy === `accept-${t.key}`} aria-label={`Accept that ${t.key} is re-run before release`}
                        onClick={() => act(`accept-${t.key}`, (a) => a.acceptTest(t.key), `Recorded: ${t.key} is re-run before release.`, 'Couldn\'t record that.')}>Accept: re-run before release</button>
                    )}
                  </div>
                  <span className={`pill ${EV_TONE[s.state]}`}>{s.state.toLowerCase()}</span>
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      <Section id="sec-signoffs" title="Sign-offs" aside={unknown ? 'manual review' : r.highestAsil ? `required for ${r.highestAsil === 'QM' ? 'QM' : `ASIL ${r.highestAsil}`}` : undefined}>
        {!!d.invalidated?.signatures && (
          <p className="voided"><Warning size={16} /><span><strong>{plural(d.invalidated.signatures, 'sign-off')} voided.</strong> The safety case changed after {d.invalidated.signatures === 1 ? 'it was' : 'they were'} given, so {d.invalidated.signatures === 1 ? 'that role signs' : 'those roles sign'} again.
            {!!d.invalidated.voided?.length && <> Voided: {d.invalidated.voided.map((v) => `${ROLE_LABEL[v.role]} (${v.by}, ${when(v.at)})`).join(', ')}.</>}</span></p>
        )}
        <ul className="cards">
          {rows.map((row) => {
            const independent = d.policy?.independent?.includes(row.role);
            return (
              <li key={row.role} className={`card${row.signed ? ' card-signed' : ''}`}>
                <div className="card-head">
                  <span className="avatar" aria-hidden="true">{row.signed ? initials(row.signed.by) : <Lock size={14} />}</span>
                  <p className="strong">{row.label}</p>
                </div>
                {row.signed ? (
                  <>
                    <p>{row.signed.by}</p>
                    <span className="pop"><Pill tone="success"><Check size={12} />Signed {whenShort(row.signed.at)}</Pill></span>
                    {d.assessment && <p className="meta">Bound to assessment <code>{d.assessment.id.slice(0, 8)}</code></p>}
                  </>
                ) : (
                  <>
                    <p className="meta">{row.assignee ? `${row.assignee} · ` : ''}{row.detail}{independent ? '. Independent of the change author and assignee' : ''}.</p>
                    {!approved && <button type="button" className="btn btn-sm card-btn" disabled={!!busy || d.roleMap === null} aria-busy={busy === `sign-${row.role}`}
                      aria-label={`Sign off as ${row.label.toLowerCase()}`} onClick={() => sign(row.role, row.label)}>
                      {busy === `sign-${row.role}` ? 'Signing…' : 'Sign off'}
                    </button>}
                  </>
                )}
              </li>
            );
          })}
        </ul>
        {!approved && <p className="meta">Each person signs here themselves. Redline, Rovo and coding agents can't sign for anyone.</p>}
        {d.policy && <p className="meta">
          Policy: {d.policy.name} v{d.policy.version}{d.policy.separateRoles ? ' · one person per role' : ' · one person may hold several roles'}
          {d.policy.independent?.length ? ` · ${list(d.policy.independent.map((x) => x.replace('-', ' ')))} independent of the change author and assignee` : ''}
          {d.roleMap ? ` · roles v${d.roleMap.version} set by ${d.roleMap.by}` : ''}
          {d.assessment ? <> · assessment <code>{d.assessment.id}</code></> : null}
        </p>}
      </Section>

      <Section id="sec-gaps" title="Gaps" count={r.gaps.length}>
        {r.gaps.length === 0 ? <p className="ok"><Check size={16} />Every affected item traces to a safety goal and has a test.</p> : (
          <ul className="gaps">
            {r.gaps.map((gp, i) => {
              const node = [...r.start, ...r.affected].find((n) => n.key === gp.key);
              return (
                <li key={`${gp.type}-${gp.key}-${i}`} className={`gap gap-${gp.type}`}>
                  <Warning size={16} className="gap-icon" />
                  <div className="grow">
                    <p>{(gp.type === 'unresolved' || gp.type === 'structure') && <span className="pill pill-danger gap-pill">{gp.type === 'unresolved' ? 'unresolved' : 'structure'}</span>}{gp.message}</p>
                    {node?.files?.map((f) => <code key={f} className="path">{f}</code>)}
                  </div>
                  {gp.key && <button type="button" className="btn btn-sm" onClick={() => open(gp.key!)}>Open {gp.key}</button>}
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      {r.relevance !== 'not-in-safety-case' && (
        <Section title="What if" open={false}>
          <WhatIf r={r} simulate={simulate} open={open} />
        </Section>
      )}

      <footer className="gatebar">
        {approved ? (
          <p className="approved-note"><Check size={16} />Approved by {d.approval!.by}, {when(d.approval!.at)}.{d.review?.reportUrl ? ' Recorded in the impact report.' : ''}{d.approval!.patch ? ` Bound to patch sha256 ${d.approval!.patch.slice(0, 12)}.` : ''}</p>
        ) : (
          <>
            <button type="button" className="btn btn-primary btn-block btn-lg btn-approve" disabled={!g.canApprove || !!busy} aria-busy={busy === 'approve'}
              aria-describedby="gate-why" onClick={() => act('approve', (a) => a.approve(), 'Change approved.', 'Couldn\'t record the approval.')}>
              <Lock size={16} open={g.canApprove} />{busy === 'approve' ? 'Approving…' : 'Approve change'}
            </button>
            <p id="gate-why" className="gate-why">{g.canApprove ? `Approving records your name and the time${d.review?.reportUrl ? ' here and in the impact report' : ''}.` : g.reasons.join(' ')}</p>
          </>
        )}
        {d.review ? (
          d.review.reportUrl && <button type="button" className="btn btn-link" onClick={() => openUrl(d.review!.reportUrl!)}>Open the impact report in Confluence<External size={13} /></button>
        ) : (
          <button type="button" className="btn btn-block" disabled={!!busy} aria-busy={busy === 'review'}
            onClick={() => act('review', (a) => a.sendReview(), 'Review posted: comment, report and impact-review label.', 'Couldn\'t post the review.')}>
            {busy === 'review' ? 'Posting the review…' : 'Send to Redline review'}
          </button>
        )}
      </footer>
    </>
  );
}

/** The exact diff people sign: per-file blocks tagged with the requirements whose "Files:" line names that file. */
function Patch({ d }: { d: PanelData }) {
  const p = d.proposal!, r = d.result;
  const blocks: { file: string; note?: string; lines: string[] }[] = [];
  for (const l of p.changed) {
    const head = /^(file|created|deleted) (.+)$/.exec(l);
    if (head) blocks.push({ file: head[2], note: head[1] === 'file' ? undefined : head[1], lines: [] });
    else (blocks[blocks.length - 1] ?? (blocks[0] = { file: '', lines: [] })).lines.push(l);
  }
  const nodes = [...r.start, ...r.affected].filter((n, i, a) => a.findIndex((m) => m.key === n.key) === i);
  const bound = d.approval?.patch === p.hash;
  return (
    <Section title="Proposed patch" count={p.files.length} aside={`sha256 ${p.hash.slice(0, 12)}`}>
      <div className={`binding${bound ? ' binding-bound' : ''}`}>
        {bound ? <Check size={16} /> : <Lock size={16} />}
        <div>
          <p>{bound ? 'Approved for exactly these lines' : 'Sign-offs and approval cover exactly these lines'} (<code title={`sha256:${p.hash}`}>sha256:{p.hash.slice(0, 12)}…</code>). {bound ? 'A coding agent may apply this diff and nothing else.' : 'Any other diff needs a new review.'}</p>
          <details className="hash-full"><summary>Full hash</summary><code>sha256:{p.hash}</code></details>
        </div>
      </div>
      <p className="meta">Proposed by {p.by}, {when(p.at)}.</p>
      {!!d.firewall?.length && (
        <div className="fw-log">
          <p className="field-label">Firewall answers for this diff</p>
          <ol>{d.firewall.map((e, i) => (
            <li key={i}><Pill tone={FW[e.decision][0]}>{FW[e.decision][1]}</Pill>
              <span><code>{e.tool}</code> · {e.verdict} · {e.by}{e.via === 'runner' ? ' (run from Redline settings)' : ''} · {when(e.at)}</span></li>
          ))}</ol>
        </div>
      )}
      {blocks.map((b) => {
        const tags = nodes.filter((n) => n.files?.includes(b.file));
        return (
          <figure key={b.file} className="hunk">
            <figcaption className="hunk-head">
              <code>{b.file || 'diff'}</code>
              {b.note && <span className="tag">{b.note}</span>}
              <span className="hunk-tags">
                {tags.map((n) => <span key={n.key} className="tag-req">{n.key}</span>)}
                {tags.length > 0 && r.highestAsil && <AsilBadge asil={r.highestAsil} size="sm" />}
                {!tags.length && <span className="meta">no requirement names this file</span>}
              </span>
            </figcaption>
            <pre className="patch" aria-label={`Diff of ${b.file}`}>{b.lines.map((l, i) => (
              <span key={i} className={l.startsWith('+ ') ? 'add' : l.startsWith('- ') ? 'del' : /^( {2}|\\)/.test(l) ? 'ctx' : 'file'}>{marked(l, b.lines[l.startsWith('- ') ? i + 1 : i - 1])}{'\n'}</span>
            ))}</pre>
          </figure>
        );
      })}
      <p className="meta">Requirement tags are file-level, from each requirement's "Files:" line. The ASIL is the change's highest, through its safety goals.</p>
    </Section>
  );
}

/** Highlights what differs between a removed line and the added line next to it (common prefix and suffix left plain). */
function marked(line: string, pair?: string) {
  if (!pair || !/^[-+] /.test(line) || !/^[-+] /.test(pair) || line[0] === pair[0]) return line;
  let a = 0;
  while (a < line.length && a < pair.length && line[a + 2] === pair[a + 2]) a++;
  let z = 0;
  while (z < line.length - a - 2 && z < pair.length - a - 2 && line[line.length - 1 - z] === pair[pair.length - 1 - z]) z++;
  while (a > 0 && /\w/.test(line[a + 1])) a--;              // widen to the whole token: 4200u, not just the 0
  while (z > 0 && /\w/.test(line[line.length - z])) z--;
  const mid = line.slice(a + 2, line.length - z);
  return mid ? <>{line.slice(0, a + 2)}<mark>{mid}</mark>{line.slice(line.length - z)}</> : line;
}

function initials(name: string) {
  return name.split(/\s+/).map((p) => p[0]).filter(Boolean).slice(0, 2).join('').toUpperCase();
}
