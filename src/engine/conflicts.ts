// Structured safety decisions and layered conflict detection. Deterministic: no LLM decides, and every
// candidate still needs a person to confirm or dismiss it.
//
// A decision page carries a record table (rows of <th>field</th><td>value</td>):
//   Decision id | Scope | Parameter | Limit | Status | Supersedes | Approver | Date | Rationale
// A change states what it changes in its description:  Changes: charge_cutoff_voltage = 4.25 V
import type { Decision } from './model';

export interface Constraint { parameter: string; min?: number; max?: number; unit: string }
export interface DecisionRecord {
  id?: string; scope: string[]; constraint?: Constraint;
  status: 'proposed' | 'accepted' | 'superseded'; supersedes?: string; approver?: string; date?: string; rationale?: string;
}
export interface Proposal { parameter: string; value: number; unit: string }
export type Priority = 'high' | 'medium' | 'low';

const NUM = '(-?\\d+(?:\\.\\d+)?)';
const UNIT = '([a-zA-Z°%µ]+)?';
const PARAM = /^[a-z][a-z0-9_.]{0,63}$/;

// Same-dimension units only; anything else is a mismatch and never silently compared.
const SCALE: Record<string, [string, number]> = {
  v: ['V', 1], mv: ['V', 1e-3], µv: ['V', 1e-6], uv: ['V', 1e-6],
  a: ['A', 1], ma: ['A', 1e-3],
  s: ['s', 1], ms: ['s', 1e-3], us: ['s', 1e-6], µs: ['s', 1e-6],
  '°c': ['°C', 1], c: ['°C', 1], degc: ['°C', 1], '%': ['%', 1],
};
/** Value in base units, or undefined when the unit is unknown. */
export function toBase(value: number, unit: string): { value: number; dim: string } | undefined {
  const s = SCALE[unit.trim().toLowerCase()];
  return s ? { value: value * s[1], dim: s[0] } : undefined;
}

const decode = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&le;/g, '≤').replace(/&ge;/g, '≥')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

/** Parses "≤ 4.20 V", ">= 10 mV", "max 4.2 V", "4.10 – 4.20 V". */
export function parseLimit(text: string, unitRow?: string): Omit<Constraint, 'parameter'> | undefined {
  const t = text.trim();
  let m = new RegExp(`^(?:≤|<=|max(?:imum)?)\\s*${NUM}\\s*${UNIT}$`, 'i').exec(t);
  if (m) return withUnit({ max: +m[1] }, m[2] ?? unitRow);
  m = new RegExp(`^(?:≥|>=|min(?:imum)?)\\s*${NUM}\\s*${UNIT}$`, 'i').exec(t);
  if (m) return withUnit({ min: +m[1] }, m[2] ?? unitRow);
  m = new RegExp(`^${NUM}\\s*${UNIT}\\s*(?:–|-|to|\\.\\.)\\s*${NUM}\\s*${UNIT}$`, 'i').exec(t);
  if (m && (!m[2] || !m[4] || m[2] === m[4]) && +m[1] <= +m[3]) return withUnit({ min: +m[1], max: +m[3] }, m[4] ?? m[2] ?? unitRow);
  return undefined;
}
function withUnit(c: { min?: number; max?: number }, unit?: string) {
  return unit && toBase(1, unit) ? { ...c, unit } : undefined;
}

/**
 * The record table on a decision page. undefined: the page has no record (a plain-text decision).
 * { error }: it has one that can't be trusted, which is reported rather than ignored.
 */
export function parseRecord(storage: string): DecisionRecord | { error: string } | undefined {
  const rows = new Map<string, string>();
  for (const m of storage.matchAll(/<tr[^>]*>\s*<th[^>]*>([\s\S]*?)<\/th>\s*<td[^>]*>([\s\S]*?)<\/td>\s*<\/tr>/gi)) {
    rows.set(decode(m[1]).toLowerCase().replace(/:$/, ''), decode(m[2]));
  }
  if (!rows.has('status') && !rows.has('parameter')) return undefined;
  const status = rows.get('status')?.toLowerCase();
  if (status !== 'proposed' && status !== 'accepted' && status !== 'superseded') return { error: `status "${rows.get('status') ?? ''}" is not proposed, accepted or superseded` };
  const scope = [...new Set((rows.get('scope') ?? '').match(/\b[A-Z][A-Z0-9]{1,9}-\d+\b/g) ?? [])];
  const rec: DecisionRecord = { status, scope, id: rows.get('decision id') || undefined, supersedes: rows.get('supersedes') || undefined,
    approver: rows.get('approver') || undefined, date: rows.get('date') || undefined, rationale: rows.get('rationale') || undefined };
  if (rec.supersedes && /^(none|-|—)$/i.test(rec.supersedes)) rec.supersedes = undefined;
  const parameter = rows.get('parameter');
  if (parameter) {
    if (!PARAM.test(parameter)) return { error: `parameter "${parameter}" is not a parameter name like charge_cutoff_voltage` };
    const limit = parseLimit(rows.get('limit') ?? '', rows.get('unit'));
    if (!limit) return { error: `limit "${rows.get('limit') ?? ''}" is not like "≤ 4.20 V" or "4.10 – 4.20 V"` };
    rec.constraint = { parameter, ...limit };
  }
  return rec;
}

/** "Changes: charge_cutoff_voltage = 4.25 V; balancing_threshold = 15 mV" lines in a change description. */
export function parseProposals(text: string | undefined | null): Proposal[] {
  const out: Proposal[] = [];
  for (const line of (text ?? '').split(/\r?\n/)) {
    const m = /(?:^|[.;!?]\s)\s*changes\s*:\s*(.+)$/i.exec(line);   // own line, or after a sentence
    if (!m) continue;
    for (const part of m[1].split(/[;,]/)) {
      const p = new RegExp(`^\\s*([a-z][a-z0-9_.]{0,63})\\s*(?:=|→|->|to)\\s*${NUM}\\s*${UNIT}\\s*$`, 'i').exec(part);
      if (p && p[3]) out.push({ parameter: p[1].toLowerCase(), value: +p[2], unit: p[3] });
    }
  }
  return out;
}

const fmt = (c: Constraint) => c.min !== undefined && c.max !== undefined ? `${c.min}–${c.max} ${c.unit}`
  : c.max !== undefined ? `≤ ${c.max} ${c.unit}` : `≥ ${c.min} ${c.unit}`;

/** Priority and reason for one decision against the change's proposed values. Superseded ones go to history. */
export function classify(d: Decision, proposals: Proposal[]): { priority: Priority; reason: string } {
  if (d.recordError) return { priority: 'medium', reason: `The decision record can't be read (${d.recordError}), so Redline can't compare values.` };
  const r = d.record;
  if (!r) return { priority: 'low', reason: 'The decision page mentions an affected item. It has no record table, so Redline can only flag it.' };
  if (r.status === 'proposed') return { priority: 'low', reason: 'A proposed decision, not yet accepted, covers an affected item.' };
  const c = r.constraint;
  const p = c && proposals.find((x) => x.parameter === c.parameter);
  if (!c || !p) return { priority: 'medium', reason: c
    ? `The decision constrains ${c.parameter} (${fmt(c)}) for an affected item. The change doesn't state a value for it.`
    : 'An accepted decision covers an affected item. It names no parameter, so Redline can\'t compare values.' };
  const pv = toBase(p.value, p.unit), lo = c.min !== undefined ? toBase(c.min, c.unit) : undefined, hi = c.max !== undefined ? toBase(c.max, c.unit) : undefined;
  if (!pv || (lo && lo.dim !== pv.dim) || (hi && hi.dim !== pv.dim)) {
    return { priority: 'medium', reason: `The change sets ${c.parameter} in ${p.unit}, which can't be compared with the decision's ${c.unit}.` };
  }
  const eps = 1e-9;
  if ((hi && pv.value > hi.value + eps) || (lo && pv.value < lo.value - eps)) {
    return { priority: 'high', reason: `The change sets ${c.parameter} to ${p.value} ${p.unit}, outside the accepted limit ${fmt(c)}.` };
  }
  return { priority: 'low', reason: `The change sets ${c.parameter} to ${p.value} ${p.unit}, within the accepted limit ${fmt(c)}.` };
}

const RANK: Record<Priority, number> = { high: 0, medium: 1, low: 2 };

/** Splits decisions into ones to review (high first) and history (superseded, or replaced by another decision). */
export function triage(found: Decision[], proposals: Proposal[]): { decisions: Decision[]; history: Decision[] } {
  // Only an accepted decision replaces another: a draft that says "Supersedes: D-1" changes nothing until it is
  // accepted, and two decisions that claim to replace each other both stay in view.
  const live = found.flatMap((d) => d.record?.status === 'accepted' && d.record.supersedes ? [d.record] : []);
  const isReplaced = (r?: DecisionRecord) => !!r?.id && live.some((x) => x.supersedes === r.id && x.id !== r.id && !live.some((y) => y.id === r.id && y.supersedes === x.id));
  const history: Decision[] = [], decisions: Decision[] = [];
  for (const d of found) {
    if (d.record?.status === 'superseded' || isReplaced(d.record)) history.push(d);
    else decisions.push({ ...d, ...classify(d, proposals) });
  }
  decisions.sort((a, b) => RANK[a.priority!] - RANK[b.priority!] || a.title.localeCompare(b.title));
  return { decisions, history: history.sort((a, b) => a.title.localeCompare(b.title)) };
}
