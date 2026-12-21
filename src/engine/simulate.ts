// What-if simulation: apply proposed edits to an overlay of the real safety case (nothing is written), run the
// same deterministic walk on both graphs and compare. The original graph is never changed.
import { analyze, AnalyzeOptions, findGaps, RedlineError } from './walk';
import { Asil, ASIL_ORDER, Decision, GraphSource, ImpactResult, SafetyNode } from './model';
import type { Proposal } from './conflicts';

export type Edit =
  | { op: 'set'; parameter: string; value: number; unit: string }   // a proposed value on the change
  | { op: 'remove'; key: string }                                   // delete a requirement, test, goal…
  | { op: 'asil'; key: string; asil: Asil | null }                  // reclassify (null: unknown)
  | { op: 'unlink'; a: string; b: string }                          // drop a trace link / dependency
  | { op: 'link'; a: string; b: string };                           // add a trace link / dependency

const KEY = /^[A-Z][A-Z0-9_]*-\d+$/;
export const EDIT_CAP = 20;

/** One edit per line: "set charge_cutoff_voltage = 4.25 V", "remove BS-9", "asil BS-5 D", "unlink BS-7 BS-9", "link BS-7 BS-11". */
export function parseEdits(text: unknown): Edit[] {
  if (typeof text !== 'string' || !text.trim()) throw new RedlineError('bad-input', 'Describe at least one edit, for example "set charge_cutoff_voltage = 4.25 V" or "remove BS-15".');
  const out: Edit[] = [];
  for (const raw of text.split(/\r?\n|;/)) {
    const line = raw.trim();
    if (!line) continue;
    const words = line.split(/\s+/);
    const op = words[0].toLowerCase();
    const key = (i: number) => { const k = (words[i] ?? '').toUpperCase(); if (!KEY.test(k)) throw new RedlineError('bad-input', `"${line}": ${words[i] ?? 'a key'} is not a work item key like BS-9.`); return k; };
    let m: RegExpExecArray | null;
    if (op === 'set' && (m = /^set\s+([a-z][a-z0-9_.]{0,63})\s*(?:=|to)\s*(-?\d+(?:\.\d+)?)\s*([a-zA-Z%°µ]+)$/i.exec(line))) out.push({ op: 'set', parameter: m[1].toLowerCase(), value: +m[2], unit: m[3] });
    else if (op === 'remove' && words.length === 2) out.push({ op: 'remove', key: key(1) });
    else if (op === 'asil' && words.length === 3) {
      const a = words[2].toUpperCase();
      if (a !== 'UNKNOWN' && !ASIL_ORDER.includes(a as Asil)) throw new RedlineError('bad-input', `"${line}": ASIL must be QM, A, B, C, D or unknown.`);
      out.push({ op: 'asil', key: key(1), asil: a === 'UNKNOWN' ? null : a as Asil });
    } else if ((op === 'unlink' || op === 'link') && words.length === 3) out.push({ op, a: key(1), b: key(2) });
    else throw new RedlineError('bad-input', `Can't read "${line}". Use: set <parameter> = <value> <unit> | remove <KEY> | asil <KEY> <QM|A|B|C|D|unknown> | unlink <KEY> <KEY> | link <KEY> <KEY>.`);
    if (out.length > EDIT_CAP) throw new RedlineError('bad-input', `At most ${EDIT_CAP} edits per simulation.`);
  }
  if (!out.length) throw new RedlineError('bad-input', 'No edits found.');
  return out;
}

/** The real graph with the edits applied in memory. Reads pass through; nothing is written anywhere. */
export class OverlayGraph implements GraphSource {
  readonly removed = new Set<string>();
  private asil = new Map<string, Asil | null>();
  private cut = new Set<string>();
  private added = new Map<string, Set<string>>();
  private proposals: Proposal[] = [];
  constructor(private base: GraphSource, private changeKey: string, edits: Edit[]) {
    const pair = (a: string, b: string) => [a, b].sort().join('|');
    for (const e of edits) {
      if (e.op === 'remove') this.removed.add(e.key);
      else if (e.op === 'asil') this.asil.set(e.key, e.asil);
      else if (e.op === 'unlink') { this.cut.add(pair(e.a, e.b)); this.added.get(e.a)?.delete(e.b); this.added.get(e.b)?.delete(e.a); }
      else if (e.op === 'link') { this.cut.delete(pair(e.a, e.b)); for (const [x, y] of [[e.a, e.b], [e.b, e.a]]) { if (!this.added.has(x)) this.added.set(x, new Set()); this.added.get(x)!.add(y); } }
      else this.proposals = [...this.proposals.filter((p) => p.parameter !== e.parameter), { parameter: e.parameter, value: e.value, unit: e.unit }];
    }
    this.isCut = (a, b) => this.cut.has(pair(a, b));
  }
  private isCut: (a: string, b: string) => boolean;
  get unreadable() { return this.base.unreadable; }
  private shape(n: SafetyNode | null): SafetyNode | null {
    if (!n || this.removed.has(n.key)) return null;
    let out = n;
    if (this.asil.has(n.key)) { const a = this.asil.get(n.key); out = { ...out, asil: a ?? undefined }; }
    if (n.key === this.changeKey && this.proposals.length) {
      const keep = (n.proposals ?? []).filter((p) => !this.proposals.some((q) => q.parameter === p.parameter));
      out = { ...out, proposals: [...keep, ...this.proposals] };
    }
    return out;
  }
  async node(key: string) { return this.shape(await this.base.node(key)); }
  async neighbours(key: string) {
    if (this.removed.has(key)) return [];
    const base = (await this.base.neighbours(key)).filter((n) => !this.isCut(key, n.key));
    const extra = await Promise.all([...(this.added.get(key) ?? [])].filter((k) => !base.some((n) => n.key === k)).map((k) => this.base.node(k)));
    return [...base, ...extra].map((n) => this.shape(n)).filter((n): n is SafetyNode => !!n);
  }
  async requirementsForFile(path: string) { return (await this.base.requirementsForFile(path)).map((n) => this.shape(n)).filter((n): n is SafetyNode => !!n); }
  async decisionsFor(keys: string[]): Promise<Decision[]> { return this.base.decisionsFor(keys.filter((k) => !this.removed.has(k))); }
}

export interface Delta<T = string> { added: T[]; removed: T[] }
export interface SimulationResult {
  schema: 'redline-simulation/1';
  key: string;
  edits: Edit[];
  before: ImpactResult;
  after: ImpactResult;
  asil: { before: Asil | 'unknown' | 'none'; after: Asil | 'unknown' | 'none'; direction: 'up' | 'down' | 'same' };
  goals: Delta; hazards: Delta; requirements: Delta; tests: Delta; signoffs: Delta;
  gaps: Delta;                                   // "type KEY: message" for new and resolved gaps
  lostTraceability: string[];                    // requirements that had a path to a goal / a test before, and lose it
  invalidTests: string[];                        // tests that verified a safety goal before, and no longer do
  conflicts: { ref: string; before?: string; after?: string }[];   // decision priority changes
  risk: string[];                                // plain-language summary of what got worse or better
  missing: string[];                             // edits naming items Redline can't read (simulated anyway)
}

const keysOf = (ns: SafetyNode[]) => ns.map((n) => n.key);
const delta = (a: string[], b: string[]): Delta => ({ added: b.filter((x) => !a.includes(x)).sort(), removed: a.filter((x) => !b.includes(x)).sort() });
const gapId = (g: { type: string; key?: string; file?: string; message: string }) => `${g.type} ${g.key ?? g.file ?? ''}: ${g.message}`;
const asilOf = (r: ImpactResult) => r.relevance === 'not-in-safety-case' ? 'none' as const : r.highestAsil ?? 'unknown' as const;
/** unknown ranks above D: it needs every sign-off. Losing the last link to the safety case ranks above that. */
const rank = (a: Asil | 'unknown' | 'none') => a === 'none' ? 6 : a === 'unknown' ? 5 : ASIL_ORDER.indexOf(a);

export async function simulate(src: GraphSource, key: string, edits: Edit[], opts: AnalyzeOptions = {}): Promise<SimulationResult> {
  const overlay = new OverlayGraph(src, key, edits);
  if (edits.some((e) => e.op === 'remove' && e.key === key)) throw new RedlineError('bad-input', `You can't remove ${key} itself; simulate from another item.`);
  const before = await analyze(src, { changeKey: key }, opts);
  const after = await analyze(overlay, { changeKey: key }, opts);

  // Project-wide effects inside the area the change touches: requirements and tests that lose their trace.
  const area = [...new Map([...before.start, ...before.goals, ...before.hazards, ...before.affected, ...before.reverify].map((n) => [n.key, n])).values()];
  const touched = new Set(edits.flatMap((e) => e.op === 'set' ? [] : e.op === 'remove' || e.op === 'asil' ? [e.key] : [e.a, e.b]));
  for (const k of touched) if (!area.some((n) => n.key === k)) { const n = await src.node(k); if (n) area.push(n); }
  const live = area.filter((n) => !overlay.removed.has(n.key));
  const gb = await findGaps(src, area, opts), ga = await findGaps(overlay, live, opts);
  const had = new Set(gb.gaps.map((g) => `${g.type} ${g.key}`));
  const lostTraceability = ga.gaps.filter((g) => !had.has(`${g.type} ${g.key}`)).map((g) => g.message);
  const invalidTests: string[] = [];
  for (const t of before.reverify.slice(0, 30)) {
    if (overlay.removed.has(t.key)) { invalidTests.push(`${t.key} is removed.`); continue; }
    const r = await analyze(overlay, { changeKey: t.key }, opts).catch(() => null);
    if (!r || r.relevance !== 'safety-relevant') invalidTests.push(`${t.key} no longer traces to a safety goal, so its result verifies nothing.`);
  }

  const conflicts: SimulationResult['conflicts'] = [];
  const pr = (r: ImpactResult) => new Map(r.decisions.map((x) => [x.title.split(' ')[0], x.priority ?? 'low']));
  const pb = pr(before), pa = pr(after);
  for (const ref of new Set([...pb.keys(), ...pa.keys()])) if (pb.get(ref) !== pa.get(ref)) conflicts.push({ ref, before: pb.get(ref), after: pa.get(ref) });

  const ab = asilOf(before), aa = asilOf(after);
  const res: SimulationResult = {
    schema: 'redline-simulation/1', key, edits, before, after,
    asil: { before: ab, after: aa, direction: rank(aa) > rank(ab) ? 'up' : rank(aa) < rank(ab) ? 'down' : 'same' },
    goals: delta(keysOf(before.goals), keysOf(after.goals)),
    hazards: delta(keysOf(before.hazards), keysOf(after.hazards)),
    requirements: delta(keysOf(before.affected), keysOf(after.affected)),
    tests: delta(keysOf(before.reverify), keysOf(after.reverify)),
    signoffs: delta(before.signoffs, after.signoffs),
    gaps: delta(before.gaps.map(gapId), after.gaps.map(gapId)),
    lostTraceability, invalidTests: [...new Set(invalidTests)], conflicts, risk: [],
    missing: [],
  };
  for (const k of touched) if (!(await src.node(k))) res.missing.push(k);

  const r = res.risk;
  const lvl = (x: string) => x === 'none' ? 'not in the safety case' : x === 'unknown' ? 'unknown' : `ASIL ${x}`;
  if (aa === 'none' && ab !== 'none') r.push(`The change is no longer linked to anything in the safety case (was ${lvl(ab)}): Redline can't judge it any more. That is a traceability loss, not a lower level.`);
  else if (ab === 'none' && aa !== 'none') r.push(`The change is now part of the safety case, at ${lvl(aa)}.`);
  else if (aa === 'unknown' && ab !== 'unknown') r.push(`The integrity level becomes unknown (was ${lvl(ab)}): Redline treats that as needing manual review, never as lower.`);
  else if (res.asil.direction !== 'same') r.push(`Integrity level ${res.asil.direction === 'up' ? 'rises' : 'falls'} from ${lvl(ab)} to ${lvl(aa)}.`);
  for (const c of conflicts) r.push(`Decision ${c.ref}: ${c.before ?? 'not linked'} → ${c.after ?? 'not linked'} priority.`);
  if (res.goals.removed.length) r.push(`The change no longer reaches safety goal${res.goals.removed.length > 1 ? 's' : ''} ${res.goals.removed.join(', ')}: its safety relevance is no longer shown, which is a traceability loss, not a reduction in risk.`);
  if (res.goals.added.length) r.push(`Newly affected safety goal${res.goals.added.length > 1 ? 's' : ''}: ${res.goals.added.join(', ')}.`);
  if (res.hazards.added.length) r.push(`Newly affected hazard${res.hazards.added.length > 1 ? 's' : ''}: ${res.hazards.added.join(', ')}.`);
  if (res.signoffs.added.length) r.push(`Extra sign-off${res.signoffs.added.length > 1 ? 's' : ''} needed: ${res.signoffs.added.join(', ')}.`);
  if (lostTraceability.length) r.push(`${lostTraceability.length} item${lostTraceability.length > 1 ? 's lose' : ' loses'} traceability.`);
  if (res.invalidTests.length) r.push(`${res.invalidTests.length} test${res.invalidTests.length > 1 ? 's' : ''} would no longer verify a safety goal.`);
  if (res.gaps.added.length) {
    const blocking = res.gaps.added.some((g) => !g.startsWith('no-goal '));
    r.push(`${res.gaps.added.length} new gap${res.gaps.added.length > 1 ? 's' : ''} in the change's impact; ${blocking ? 'approval would stay blocked until resolved' : 'with no path to a safety goal, approval would need every sign-off'}.`);
  }
  if (res.missing.length) r.push(`Redline can't read ${res.missing.join(', ')}; edits on ${res.missing.length > 1 ? 'them' : 'it'} change nothing.`);
  if (!r.length) r.push('No difference in goals, hazards, requirements, tests, sign-offs, gaps or decisions.');
  return res;
}

/** The panel's copy: the comparison without the two full results (the panel already shows "before"). */
export type PanelSimulation = Omit<SimulationResult, 'before' | 'after'> & { afterRelevance: string };
