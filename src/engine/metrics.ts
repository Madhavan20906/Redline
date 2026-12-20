// Safety-case health: measured from the graph, never estimated. Every number comes with the work items behind it.
import { analyze, AnalyzeOptions, findGaps } from './walk';
import { GraphSource, SafetyNode } from './model';

export interface Metric { id: string; label: string; value: number; total?: number; percent?: number; keys: string[]; note?: string }
export interface Metrics { schema: 'redline-metrics/1'; project: string; items: number; metrics: Metric[]; truncated: boolean; computedAt: string }

const REQ = new Set(['fsr', 'tsr', 'swreq', 'hwreq']);
const pct = (n: number, d: number) => d ? Math.round((n / d) * 1000) / 10 : 100;
export const CHANGE_CAP = 25;   // change requests analysed for conflicts and completeness

export async function safetyMetrics(src: GraphSource, project: string, nodes: SafetyNode[], changes: SafetyNode[], opts: AnalyzeOptions & { now?: () => Date } = {}): Promise<Metrics> {
  const reqs = nodes.filter((n) => REQ.has(n.kind));
  const { gaps, truncated } = await findGaps(src, nodes, opts);
  const noGoal = new Set(gaps.filter((g) => g.type === 'no-goal').map((g) => g.key!));
  const noTest = new Set(gaps.filter((g) => g.type === 'unverified').map((g) => g.key!));
  const traced = reqs.filter((r) => !noGoal.has(r.key)).map((r) => r.key);
  const tested = reqs.filter((r) => !noTest.has(r.key)).map((r) => r.key);
  const goals = nodes.filter((n) => n.kind === 'goal');
  const unknownAsil = goals.filter((g) => !g.asil).map((g) => g.key);
  const unresolved = nodes.filter((n) => n.findings?.length).map((n) => n.key);
  const failing = nodes.filter((n) => n.kind === 'test' && n.lastResult && !/pass/i.test(n.lastResult)).map((n) => n.key);

  const conflicts: string[] = [], incomplete: string[] = [], unreadable = new Set<string>();
  let analysed = 0;
  for (const c of changes.slice(0, CHANGE_CAP)) {
    const r = await analyze(src, { changeKey: c.key }, opts).catch(() => null);
    analysed++;
    if (!r) { incomplete.push(c.key); continue; }
    if (r.truncated) incomplete.push(c.key);
    if (r.decisions.some((d) => d.priority === 'high')) conflicts.push(c.key);
    r.decisions.filter((d) => d.recordError).forEach((d) => unreadable.add(d.title.split(' ')[0]));
  }

  const m = (id: string, label: string, keys: string[], total?: number, note?: string): Metric =>
    ({ id, label, value: keys.length, keys: keys.sort(), ...(total !== undefined ? { total, percent: pct(keys.length, total) } : {}), ...(note ? { note } : {}) });
  return {
    schema: 'redline-metrics/1', project, items: nodes.length, truncated,
    computedAt: (opts.now ?? (() => new Date()))().toISOString(),
    metrics: [
      m('traced', 'Requirements that trace to a safety goal', traced, reqs.length),
      m('tested', 'Requirements with a test beneath', tested, reqs.length),
      m('no-goal', 'Requirements with no path to a safety goal', [...noGoal]),
      m('untested', 'Requirements with no test', [...noTest]),
      m('unknown-asil', 'Safety goals with no ASIL', unknownAsil),
      m('unresolved', 'Items with unreadable or contradictory safety data', unresolved),
      m('failing', 'Tests whose last recorded result is not a pass', failing),
      m('conflicts', 'Change requests with a high-priority decision conflict', conflicts, analysed, changes.length > CHANGE_CAP ? `First ${CHANGE_CAP} of ${changes.length} change requests.` : undefined),
      m('incomplete', 'Change requests whose impact walk is incomplete', incomplete, analysed),
      m('unreadable-decisions', 'Decision records Redline cannot read', [...unreadable]),
    ],
  };
}
