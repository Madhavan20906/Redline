import { validPair } from './schema';
import {
  ASIL_ORDER, Asil, ApprovalMatrix, Gap, GraphSource, ImpactResult, LEVEL, SafetyNode,
} from './model';
import { DEFAULT_MATRIX, requiredSignoffs } from './signoffs';
import { triage } from './conflicts';

export const NODE_CAP = 500;

const isReq = (n: SafetyNode) => LEVEL[n.kind] >= 2 && LEVEL[n.kind] <= 4;
const inCase = (n: SafetyNode) => n.kind !== 'change';
const noGoal = (key: string): Gap => ({ type: 'no-goal', key, message: `${key} has no path to any safety goal — manual review required.` });
const unverified = (key: string): Gap => ({ type: 'unverified', key, message: `${key} has no test — it is unverified.` });
const byKey = (a: SafetyNode, b: SafetyNode) => a.key.localeCompare(b.key, 'en', { numeric: true });

export function maxAsil(asils: (Asil | undefined)[]): Asil | undefined {
  let best = -1;
  for (const a of asils) if (a) best = Math.max(best, ASIL_ORDER.indexOf(a));
  return best < 0 ? undefined : ASIL_ORDER[best];
}

/** Caches neighbour lookups and enforces the node cap across the whole analysis. */
class Explorer {
  private adj = new Map<string, SafetyNode[]>();
  readonly seen = new Map<string, SafetyNode>();
  truncated = false;
  constructor(private src: GraphSource, private cap: number) {}

  remember(n: SafetyNode) {
    if (!this.seen.has(n.key)) this.seen.set(n.key, n);
  }

  async neighbours(n: SafetyNode): Promise<SafetyNode[]> {
    const cached = this.adj.get(n.key);
    if (cached) return cached;
    if (this.seen.size >= this.cap) { this.truncated = true; return []; }
    const ns = (await this.src.neighbours(n.key)).filter(inCase);
    this.adj.set(n.key, ns);
    for (const m of ns) this.remember(m);
    return ns;
  }

  /** Every retrieved link between two of these keys, as [upper, lower] by level: what the walk actually saw. */
  links(keys: Set<string>): [string, string][] {
    const out = new Map<string, [string, string]>();
    for (const [k, ns] of this.adj) {
      const a = this.seen.get(k);
      if (!a || !keys.has(k)) continue;
      for (const b of ns) {
        if (!keys.has(b.key) || LEVEL[a.kind] === LEVEL[b.kind]) continue;
        const pair: [string, string] = LEVEL[a.kind] < LEVEL[b.kind] ? [a.key, b.key] : [b.key, a.key];
        out.set(pair.join('>'), pair);
      }
    }
    return [...out.values()].sort((x, y) => x.join().localeCompare(y.join()));
  }

  /** BFS following only edges that go strictly up (lower level) or strictly down. */
  async closure(start: SafetyNode[], dir: 'up' | 'down'): Promise<Map<string, SafetyNode>> {
    const out = new Map<string, SafetyNode>();
    const queue = [...start];
    while (queue.length) {
      const n = queue.shift()!;
      for (const m of await this.neighbours(n)) {
        const ok = dir === 'up' ? LEVEL[m.kind] < LEVEL[n.kind] : LEVEL[m.kind] > LEVEL[n.kind];
        if (ok && !out.has(m.key)) { out.set(m.key, m); queue.push(m); }  // visited set = cycle guard
      }
    }
    return out;
  }
}

export interface AnalyzeOptions { matrix?: ApprovalMatrix; cap?: number; now?: () => Date }

export async function analyze(
  src: GraphSource,
  input: { changeKey?: string; filePath?: string },
  opts: AnalyzeOptions = {},
): Promise<ImpactResult> {
  const ex = new Explorer(src, opts.cap ?? NODE_CAP);
  const gaps: Gap[] = [];
  let start: SafetyNode[] = [], item: SafetyNode | undefined;

  if (input.changeKey) {
    const change = await src.node(input.changeKey);
    if (!change) throw new RedlineError('not-found', `Issue ${input.changeKey} was not found or Redline cannot read it.`);
    ex.remember(change);
    item = change;
    start = change.kind === 'change' ? await ex.neighbours(change) : [change];
  } else if (input.filePath) {
    start = (await src.requirementsForFile(input.filePath)).filter(inCase);
    if (!start.length) {
      gaps.push({ type: 'not-in-safety-case', file: input.filePath, message: `${input.filePath} is not in the safety case: no requirement lists it.` });
    }
  } else {
    throw new RedlineError('bad-input', 'Give a change issue key or a file path.');
  }
  start.forEach((n) => ex.remember(n));
  start.sort(byKey);

  // Down first, then up from everything reached: a requirement below the change may also serve another, higher
  // safety goal, and changing it affects that goal too. Tests are not a way up: re-running one changes nothing else.
  const down = await ex.closure(start, 'down');
  const up = await ex.closure([...start, ...[...down.values()].filter(isReq)], 'up');
  const all = new Map<string, SafetyNode>([...start.map((n) => [n.key, n] as const), ...up, ...down]);
  const goals = [...all.values()].filter((n) => n.kind === 'goal').sort(byKey);
  const hazards = [...all.values()].filter((n) => n.kind === 'hazard').sort(byKey);
  const reverify = [...start, ...down.values()].filter((n) => n.kind === 'test')
    .filter((n, i, a) => a.findIndex((m) => m.key === n.key) === i).sort(byKey);

  // Gap: a start item with no path to any safety goal.
  for (const s of start) {
    if (s.kind === 'goal' || s.kind === 'hazard') continue;
    const reach = await ex.closure([s], 'up');
    if (![...reach.values()].some((n) => n.kind === 'goal')) {
      gaps.push(noGoal(s.key));
    }
  }
  // Gap: a requirement below the start set (or in it) with no test beneath it.
  for (const r of [...start, ...down.values()].filter(isReq)) {
    const below = await ex.closure([r], 'down');
    if (![...below.values()].some((n) => n.kind === 'test')) {
      if (!gaps.some((g) => g.type === 'unverified' && g.key === r.key)) {
        gaps.push(unverified(r.key));
      }
    }
  }

  // Typed schema: unreadable or contradictory data, and goals without an ASIL, are UNRESOLVED (never guessed).
  for (const n of new Map([...(item ? [[item.key, item] as const] : []), ...all]).values()) for (const message of n.findings ?? []) gaps.push({ type: 'unresolved', key: n.key, message });
  for (const g of goals) if (!g.asil) gaps.push({ type: 'unresolved', key: g.key, message: `${g.key} is a safety goal with no ASIL, so the required sign-offs can't be worked out.` });
  for (const key of src.unreadable ?? []) gaps.push({ type: 'unresolved', key, message: `${key} is linked to this safety case, but Redline can't read it with your permissions. It may carry a higher ASIL.` });
  // Structure: an ASIL decomposition must name a partner that decomposes the same ASIL into a valid pair.
  for (const n of [...all.values()].filter((x) => x.decomposedFrom)) {
    const p = all.get(n.partner!) ?? await src.node(n.partner!);
    const from = n.decomposedFrom!;
    if (!p || !p.decomposedFrom) gaps.push({ type: 'structure', key: n.key, message: `${n.key} is decomposed from ASIL ${from} but its partner ${n.partner} ${p ? 'is not marked as decomposed' : 'was not found'}.` });
    else if (p.decomposedFrom !== from || p.partner !== n.key) gaps.push({ type: 'structure', key: n.key, message: `${n.key} and ${p.key} don't point at each other as partners from the same ASIL (${from} vs ${p.decomposedFrom}).` });
    else if (!n.asil || !p.asil || !validPair(from, n.asil, p.asil)) gaps.push({ type: 'structure', key: n.key, message: `${n.key} (${n.asil ?? '?'}) + ${p.key} (${p.asil ?? '?'}) is not a valid decomposition of ASIL ${from}.` });
  }

  const highestAsil = maxAsil(goals.map((g) => g.asil));
  const relevance: ImpactResult['relevance'] = !start.length
    ? 'not-in-safety-case'
    : goals.length ? 'safety-relevant' : 'unknown';

  const visitedKeys = [...all.keys()];
  const found = visitedKeys.length ? await src.decisionsFor(visitedKeys) : [];
  const { decisions, history } = triage(found, item?.proposals ?? []);

  // Any item with no path to a goal has an unknown level, whatever the others reach: it needs those sign-offs too.
  const matrix = opts.matrix ?? DEFAULT_MATRIX;
  const roles = new Set([...requiredSignoffs(highestAsil, matrix), ...(gaps.some((g) => g.type === 'no-goal') ? requiredSignoffs(undefined, matrix) : [])]);

  return {
    input,
    relevance,
    highestAsil,
    ...(item ? { change: item } : {}),
    start,
    goals,
    hazards,
    affected: [...all.values()].filter(isReq).sort(byKey),
    reverify,
    decisions,
    history,
    links: ex.links(new Set(all.keys())),
    signoffs: relevance === 'not-in-safety-case' ? [] : (['owner', 'safety-engineer', 'safety-manager'] as const).filter((r) => roles.has(r)),
    owners: [...new Set(start.map((n) => n.owner).filter((o): o is string => !!o))],
    gaps,
    truncated: ex.truncated,
    visitedCount: ex.seen.size,
    computedAt: (opts.now ?? (() => new Date()))().toISOString(),
  };
}

/** Project-wide check: every requirement with no path up to a safety goal, or no test beneath it. */
export async function findGaps(src: GraphSource, nodes: SafetyNode[], opts: { cap?: number } = {}) {
  const ex = new Explorer(src, opts.cap ?? NODE_CAP);
  const reqs = nodes.filter(isReq).sort(byKey);
  reqs.forEach((n) => ex.remember(n));
  const gaps: Gap[] = [];
  for (const r of reqs) {
    if (![...(await ex.closure([r], 'up')).values()].some((n) => n.kind === 'goal')) gaps.push(noGoal(r.key));
    if (![...(await ex.closure([r], 'down')).values()].some((n) => n.kind === 'test')) gaps.push(unverified(r.key));
  }
  return { gaps, checked: reqs.length, truncated: ex.truncated };
}

export class RedlineError extends Error {
  constructor(public code: 'not-found' | 'bad-input' | 'forbidden' | 'source-down', message: string) {
    super(message);
  }
}
