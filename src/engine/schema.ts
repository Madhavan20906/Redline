// Typed safety-case schema: a Jira issue property "redline.safety" read first, labels as the fallback adapter.
// Anything ambiguous becomes an UNRESOLVED finding (it blocks approval) instead of a silent guess.
import { Asil, ASIL_ORDER, Kind, LABEL_TO_KIND } from './model';

export const SAFETY_PROPERTY = 'redline.safety';
export const SCHEMA = 'redline-safety/1';
export interface SafetyProperty { schema: typeof SCHEMA; kind: Kind; asil?: Asil; decomposedFrom?: Asil; partner?: string }
export interface Typed { kind?: Kind; asil?: Asil; decomposedFrom?: Asil; partner?: string; source: 'property' | 'labels'; findings: string[] }

const KINDS = Object.values(LABEL_TO_KIND);
const isAsil = (v: unknown): v is Asil => ASIL_ORDER.includes(v as Asil);

const kindsOf = (labels: string[]) => [...new Set(labels.map((l) => LABEL_TO_KIND[l.toLowerCase()]).filter((k): k is Kind => !!k))];
const asilsOf = (labels: string[]) => [...new Set(labels.map((l) => /^asil-(qm|a|b|c|d)$/i.exec(l)?.[1].toUpperCase() as Asil).filter(Boolean))]
  .sort((a, b) => ASIL_ORDER.indexOf(b) - ASIL_ORDER.indexOf(a));

export const kindOfLabels = (labels: string[] = []): Kind | undefined => kindsOf(labels)[0];
/** The highest, when someone left two on: see labelFindings, which blocks approval until one is removed. */
export const asilOfLabels = (labels: string[] = []): Asil | undefined => asilsOf(labels)[0];

/** Two kinds or two ASILs on one item: Redline can't know which is meant. */
export function labelFindings(labels: string[] = [], key = ''): string[] {
  const kinds = kindsOf(labels), asils = asilsOf(labels), out: string[] = [];
  if (kinds.length > 1) out.push(`${key} has labels for more than one kind of item (${kinds.map((k) => `safety-${k}`).join(', ')}). Keep one.`);
  if (asils.length > 1) out.push(`${key} has more than one ASIL label (${asils.map((a) => `asil-${a.toLowerCase()}`).join(', ')}). Keep one; the highest was used.`);
  return out;
}

/** Property first; labels only when there is no property. A property that is malformed or disagrees is a finding. */
export function readTyped(property: unknown, labels: string[] = [], key = ''): Typed {
  const lk = kindOfLabels(labels), la = asilOfLabels(labels);
  if (property === undefined || property === null) return { kind: lk, asil: la, source: 'labels', findings: labelFindings(labels, key) };
  const p = property as Partial<SafetyProperty>;
  const findings: string[] = labelFindings(labels, key);
  if (p.schema !== SCHEMA || !KINDS.includes(p.kind as Kind)) {
    findings.push(`${key} has a ${SAFETY_PROPERTY} property Redline can't read (needs schema "${SCHEMA}" and a known kind); its labels were used.`);
    return { kind: lk, asil: la, source: 'labels', findings };
  }
  for (const f of ['asil', 'decomposedFrom'] as const) {
    if (p[f] !== undefined && !isAsil(p[f])) findings.push(`${key}: ${f} "${String(p[f])}" is not QM, A, B, C or D.`);
  }
  if (lk && lk !== p.kind) findings.push(`${key}: property says ${p.kind}, labels say ${lk}. Fix one; the property was used.`);
  if (la && isAsil(p.asil) && la !== p.asil) findings.push(`${key}: property says ASIL ${p.asil}, label says ${la}. Fix one; the property was used.`);
  if ((p.decomposedFrom === undefined) !== (p.partner === undefined)) findings.push(`${key}: a decomposed requirement needs both decomposedFrom and partner.`);
  return {
    kind: p.kind, asil: isAsil(p.asil) ? p.asil : undefined, source: 'property', findings,
    ...(isAsil(p.decomposedFrom) && typeof p.partner === 'string' ? { decomposedFrom: p.decomposedFrom, partner: p.partner } : {}),
  };
}

/** ASIL decomposition pairs (ISO 26262-9 clause 5 schemes), as a check, not a qualification claim. */
const PAIRS: Record<Asil, [Asil, Asil][]> = {
  D: [['C', 'A'], ['B', 'B'], ['D', 'QM']], C: [['B', 'A'], ['C', 'QM']], B: [['A', 'A'], ['B', 'QM']], A: [['A', 'QM']], QM: [],
};
export function validPair(from: Asil, a: Asil, b: Asil): boolean {
  return PAIRS[from].some(([x, y]) => (x === a && y === b) || (x === b && y === a));
}

/** The property to write for an item that only has labels (the migration). */
export function propertyFromLabels(labels: string[] = []): SafetyProperty | undefined {
  const kind = kindOfLabels(labels);
  if (!kind || labelFindings(labels).length) return undefined;   // ambiguous labels are for a person to fix, not to copy
  const asil = asilOfLabels(labels);
  return { schema: SCHEMA, kind, ...(asil ? { asil } : {}) };
}
