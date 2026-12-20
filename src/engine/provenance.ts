// Tamper evidence for what Redline records. Two layers:
//  1. The audit trail is a hash chain: each entry carries the SHA-256 of the previous entry and of itself,
//     so editing, deleting or reordering an entry breaks every hash after it.
//  2. An evidence package (one reviewed change, everything a reviewer needs) carries a SHA-256 digest of its
//     canonical JSON. Redline also keeps every digest it issued, so a copy can be checked two ways: offline
//     (is it self-consistent?) and against Redline (did Redline issue exactly this?).
// SHA-256 detects alteration; it is not a signature. Whoever can rewrite Redline's storage could re-issue.
import { createHash } from 'node:crypto';

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

/** JSON with sorted keys at every level: the same data always gives the same bytes. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).filter((k) => (v as Record<string, unknown>)[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`).join(',')}}`;
  return JSON.stringify(v ?? null);
}

export const GENESIS = '0'.repeat(64);

/** The entry as stored: its fields plus prev (hash of the entry before) and hash (of prev + its own fields). */
export function chain<T extends object>(prior: { hash?: string }[], entry: T): T & { prev: string; hash: string } {
  const prev = prior.length ? prior[prior.length - 1].hash ?? 'unchained' : GENESIS;
  return { ...entry, prev, hash: sha256(prev + canonical(entry)) };
}

/** Checks a whole trail. Entries written before chaining existed (no hash) are counted, not trusted. */
export function verifyChain(entries: ({ prev?: string; hash?: string } & object)[]): { ok: boolean; checked: number; unchained: number; problems: string[] } {
  const problems: string[] = [];
  let checked = 0, unchained = 0;
  entries.forEach((e, i) => {
    if (!e.hash) { unchained++; return; }
    checked++;
    const { prev, hash, ...body } = e;
    const before = entries[i - 1];
    const want = !before ? GENESIS : before.hash ?? 'unchained';
    if (prev !== want) problems.push(`Entry ${i + 1} does not follow entry ${i || 'start'}: the trail was edited, cut or reordered.`);
    if (sha256((prev ?? '') + canonical(body)) !== hash) problems.push(`Entry ${i + 1} was altered after it was written.`);
  });
  return { ok: !problems.length, checked, unchained, problems };
}

/** Seals a package: digest over everything except the digest itself. */
export function seal<T extends object>(pkg: T): T & { digest: string } {
  return { ...pkg, digest: sha256(canonical(pkg)) };
}

export function verifySeal(pkg: { digest?: string } & object): { ok: boolean; expected: string; found?: string } {
  const { digest, ...body } = pkg;
  const expected = sha256(canonical(body));
  return { ok: digest === expected, expected, found: digest };
}
