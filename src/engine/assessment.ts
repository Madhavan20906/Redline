// Versioned assessments: a snapshot of what an impact result decided, a stable id for it, and a diff between two.
// Signatures and approvals record the id they were given against; a different id means the evidence changed.
import { Decision, ImpactResult, Role, SafetyNode } from './model';

export const ENGINE_VERSION = 'redline-engine/3';

export interface Snapshot {
  id: string;                 // content hash: same safety case + same rules → same id, on any machine
  engine: string;
  at: string;
  asil: string;
  relevance: ImpactResult['relevance'];
  hazards: string[]; goals: string[]; affected: string[]; tests: string[];
  decisions: string[]; roles: Role[]; gaps: string[]; truncated: boolean;
  content?: Record<string, string>;  // item or decision → hash of what it says; absent before engine/3
  inputs: Record<string, string>;   // policy, role mapping (and later trace map, evidence) versions: part of the id
}

/** FNV-1a, two lanes → 16 hex chars. Change detection, not security: tampering is prevented by server-side storage. */
export function hash(s: string): string {
  let a = 0x811c9dc5, b = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x5bd1e995) ^ (b >>> 15);
  }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}

const itemHash = (n: SafetyNode) => hash(JSON.stringify([n.kind, n.summary, n.asil ?? '', n.files ?? [], n.proposals ?? [], n.decomposedFrom ?? '', n.partner ?? '', n.rev ?? '']));
/** What a person judged when they marked a decision: the page, its record, and how the change compares with it. */
export const decisionHash = (d: Decision) => hash(JSON.stringify([d.title, d.excerpt ?? '', d.record ?? {}, d.recordError ?? '', d.reason ?? '', d.rev ?? '']));
const refOf = (d: Decision) => d.title.split(' ')[0];
const decisionLabel = (d: Decision) => (refOf(d) === d.id ? d.id : `${refOf(d)} (page ${d.id})`);

const keys = (xs: { key: string }[]) => xs.map((x) => x.key).sort();

export function snapshot(r: ImpactResult, roles: Role[], inputs: Record<string, string> = {}): Snapshot {
  const body = {
    inputs: Object.fromEntries(Object.entries(inputs).sort(([a], [b]) => a.localeCompare(b))),
    engine: ENGINE_VERSION, asil: r.highestAsil ?? 'unknown', relevance: r.relevance,
    hazards: keys(r.hazards), goals: keys(r.goals), affected: keys(r.affected), tests: keys(r.reverify),
    decisions: r.decisions.map(decisionLabel).sort(), roles: [...roles].sort(),
    gaps: r.gaps.map((g) => `${g.type} ${g.key ?? g.file ?? ''}`.trim()).sort(), truncated: r.truncated,
    content: Object.fromEntries([
      ...[...(r.change ? [r.change] : []), ...r.start, ...r.hazards, ...r.goals, ...r.affected, ...r.reverify].map((n) => [n.key, itemHash(n)]),
      ...r.decisions.map((d) => [`decision ${decisionLabel(d)}`, decisionHash(d)]),
    ].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))),
  };
  return { id: hash(JSON.stringify(body)), at: r.computedAt, ...body };
}

export interface Comparison {
  same: boolean;
  asil?: { from: string; to: string };
  relevance?: { from: string; to: string };
  inputs?: string[];
  edited: string[];           // same item, different content
  added: Record<'hazards' | 'goals' | 'affected' | 'tests' | 'decisions' | 'roles' | 'gaps', string[]>;
  removed: Record<'hazards' | 'goals' | 'affected' | 'tests' | 'decisions' | 'roles' | 'gaps', string[]>;
}

const LISTS = ['hazards', 'goals', 'affected', 'tests', 'decisions', 'roles', 'gaps'] as const;

/** What changed between a baseline and now. Reproducible: depends only on the two snapshots. */
export function compare(base: Snapshot, now: Snapshot): Comparison {
  const inputs = Object.keys({ ...base.inputs, ...now.inputs }).filter((k) => base.inputs?.[k] !== now.inputs?.[k]);
  const added = {} as Comparison['added'], removed = {} as Comparison['removed'];
  for (const k of LISTS) {
    const a = new Set<string>(base[k]), b = new Set<string>(now[k]);
    added[k] = [...b].filter((x) => !a.has(x));
    removed[k] = [...a].filter((x) => !b.has(x));
  }
  return {
    same: base.id === now.id,
    ...(base.asil !== now.asil ? { asil: { from: base.asil, to: now.asil } } : {}),
    ...(base.relevance !== now.relevance ? { relevance: { from: base.relevance, to: now.relevance } } : {}),
    ...(inputs.length ? { inputs: inputs.map((k) => `${k} ${base.inputs?.[k] ?? 'none'} → ${now.inputs?.[k] ?? 'none'}`) } : {}),
    edited: Object.keys(now.content ?? {}).filter((k) => base.content?.[k] !== undefined && base.content[k] !== now.content![k]),
    added, removed,
  };
}

/** One line per difference, for comments, reports and agents. Empty when nothing material changed. */
export function describe(c: Comparison): string[] {
  const out: string[] = [];
  if (c.asil) out.push(`ASIL changed from ${c.asil.from} to ${c.asil.to}.`);
  if (c.relevance) out.push(`Safety relevance changed from ${c.relevance.from} to ${c.relevance.to}.`);
  for (const i of c.inputs ?? []) out.push(`Changed ${i}.`);
  if (c.edited.length) out.push(`Edited: ${c.edited.join(', ')}.`);
  const name: Record<(typeof LISTS)[number], string> = { hazards: 'hazards', goals: 'safety goals', affected: 'affected requirements',
    tests: 'tests to re-run', decisions: 'decisions', roles: 'required sign-offs', gaps: 'gaps' };
  for (const k of LISTS) {
    if (c.added[k].length) out.push(`New ${name[k]}: ${c.added[k].join(', ')}.`);
    if (c.removed[k].length) out.push(`No longer in ${name[k]}: ${c.removed[k].join(', ')}.`);
  }
  if (!c.same && !out.length) out.push('The assessment changed (policy, role mapping, engine version or truncation).');
  return out;
}
