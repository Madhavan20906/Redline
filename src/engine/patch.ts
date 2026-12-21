// Patch-aware mapping: unified diff → hunks → C symbols → requirements, through a versioned trace map.
// Pure: no Forge imports. Symbol detection is a heuristic, not a C parser:
//   1. the function named in the hunk header (git prints the enclosing definition after the second @@),
//   2. function definitions and #define macros on changed or context lines of the hunk.
// When it finds nothing, the hunk is UNMAPPED and the result asks for review. Filenames alone never clear a change.
import { normalizePath, samePath } from './files';

export interface Hunk { oldStart: number; oldLines: number; newStart: number; newLines: number; header: string; lines: string[] }
/** meta: renames, copies and mode changes, as git prints them. */
export interface FilePatch { path: string; oldPath?: string; hunks: Hunk[]; deleted?: boolean; created?: boolean; meta?: string[] }

export const LIMITS = { bytes: 200_000, files: 50, hunks: 500 };

/**
 * Strict unified-diff parser. Hunk bodies are read by the line counts in their @@ header, so a removed line that
 * happens to look like a file header ("-- x" shows as "--- x") stays a removed line. Anything it can't account for
 * is an error, never skipped: a line Redline ignores is a line people would not have seen.
 */
export function parseDiff(input: unknown): FilePatch[] {
  if (typeof input !== 'string' || !input.trim()) throw new Error('Send a unified diff (git diff output).');
  if (input.length > LIMITS.bytes) throw new Error(`The diff is ${input.length} bytes; the limit is ${LIMITS.bytes}. Split it.`);
  // A diff sent with CRLF throughout is unwrapped; a \r on content lines only is part of the change and stays.
  const text = /^[^\n]*\r\n/.test(input) ? input.replace(/\r\n/g, '\n') : input;
  const files: FilePatch[] = [];
  let cur: FilePatch | undefined, hunk: Hunk | undefined, hunks = 0, oldLeft = 0, newLeft = 0, opened = false;
  const add = (f: FilePatch) => {
    if (!files.includes(f)) files.push(f);
    if (files.length > LIMITS.files) throw new Error(`The diff touches more than ${LIMITS.files} files. Split it.`);
  };
  const broken = (why: string) => new Error(`${cur?.path || 'The diff'}: ${why}. Send git diff output unedited.`);
  for (const line of text.split('\n')) {
    if (hunk && (oldLeft > 0 || newLeft > 0)) {
      const c = line[0] ?? ' ';                                        // some tools strip the space off an empty context line
      if (c === '\\') { hunk.lines.push(line); continue; }
      if (c === '-') oldLeft--; else if (c === '+') newLeft--; else if (c === ' ') { oldLeft--; newLeft--; } else throw broken(`the hunk at line ${hunk.oldStart} is shorter than its @@ header says`);
      if (oldLeft < 0 || newLeft < 0) throw broken(`the hunk at line ${hunk.oldStart} does not match the line counts in its @@ header`);
      hunk.lines.push(line || ' ');
      continue;
    }
    if (hunk && line[0] === '\\') { hunk.lines.push(line); continue; }   // "\ No newline at end of file"
    const git = /^diff --git (.+)$/.exec(line);
    if (git) {
      const same = /^a\/(.+) b\/\1$/.exec(git[1]);
      cur = { path: same ? stripPrefix(same[1]) : '', hunks: [] }; hunk = undefined; opened = true;
      continue;
    }
    if (line.startsWith('--- ')) {
      if (!cur || !opened) cur = { path: '', hunks: [] };
      opened = false;
      const from = cur.oldPath;
      cur.oldPath = stripPrefix(line.slice(4)); hunk = undefined;
      if (from && cur.oldPath !== from) throw broken('the rename header and the --- line name different files');
      continue;
    }
    if (line.startsWith('+++ ') && cur && cur.oldPath) {
      const p = stripPrefix(line.slice(4));
      cur.created = cur.oldPath === '/dev/null';
      cur.deleted = p === '/dev/null';
      if (!cur.deleted) cur.path = p; else cur.path = cur.oldPath;
      if (cur.created || cur.oldPath === cur.path) cur.oldPath = undefined;
      add(cur);
      continue;
    }
    const h = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/.exec(line);
    if (h) {
      if (!cur?.path) throw broken('a hunk has no ---/+++ file header above it');
      hunk = { oldStart: +h[1], oldLines: h[2] === undefined ? 1 : +h[2], newStart: +h[3], newLines: h[4] === undefined ? 1 : +h[4], header: h[5].trim(), lines: [] };
      oldLeft = hunk.oldLines; newLeft = hunk.newLines;
      cur.hunks.push(hunk);
      if (++hunks > LIMITS.hunks) throw new Error(`The diff has more than ${LIMITS.hunks} hunks. Split it.`);
      continue;
    }
    if (hunk && /^[ +-]/.test(line) && !/^-- ?$/.test(line)) throw broken(`the hunk at line ${hunk.oldStart} is longer than its @@ header says`);
    if (/^(Binary files .* differ|GIT binary patch)$/.test(line)) throw broken('a binary file changed, which nobody can review as text. Send the text changes separately');
    // Changes that carry no hunk of their own: renames, copies and file modes. Kept, shown and fingerprinted.
    const m = /^(rename from|rename to|copy from|copy to|old mode|new mode|new file mode|deleted file mode) (.+)$/.exec(line);
    if (!m || !cur) continue;
    if (m[1] === 'rename from' || m[1] === 'copy from') cur.oldPath = stripPrefix(m[2], false);
    if (m[1] === 'rename to' || m[1] === 'copy to') cur.path = stripPrefix(m[2], false);
    if (m[1] === 'new file mode') cur.created = true;
    if (m[1] === 'deleted file mode') cur.deleted = true;
    (cur.meta ??= []).push(`${m[1]} ${m[2].trim()}`);
    if (cur.path) add(cur);
  }
  if (hunk && (oldLeft > 0 || newLeft > 0)) throw broken(`the hunk at line ${hunk.oldStart} is shorter than its @@ header says`);
  if (!files.length) throw new Error('No file changes found. Send git diff output with ---/+++ headers and @@ hunks.');
  const empty = files.find((f) => !f.hunks.length && !f.deleted && !f.meta?.length);
  if (empty) throw new Error(`No hunks for ${empty.path}. Send a full unified diff.`);
  return files;
}
function stripPrefix(p: string, prefixed = true): string {
  const t = p.split('\t')[0].trim();
  if (t.startsWith('"')) throw new Error(`The file name ${t} is quoted by git. Send the diff with git -c core.quotePath=false diff.`);
  return t === '/dev/null' ? t : normalizePath(prefixed ? t.replace(/^[ab]\//, '') : t);
}

const KEYWORDS = new Set(['if', 'for', 'while', 'switch', 'return', 'sizeof', 'else', 'do', 'case']);
const FN = /^\s*(?:static\s+|inline\s+|extern\s+|const\s+)*[A-Za-z_][\w\s\*]*?[\s\*]([A-Za-z_]\w*)\s*\(([^;]*)$/;
const DEFINE = /^\s*#\s*define\s+([A-Za-z_]\w*)/;

/** Symbols a hunk touches, by the heuristic above. */
export function symbolsOf(h: Hunk): string[] {
  const out = new Set<string>();
  const fromHeader = FN.exec(h.header);
  if (fromHeader && !KEYWORDS.has(fromHeader[1])) out.add(fromHeader[1]);
  for (const raw of h.lines) {
    const l = raw.slice(1);
    const f = FN.exec(l);
    if (f && !KEYWORDS.has(f[1]) && !/^\s/.test(l)) out.add(f[1]);   // definitions start at column 0
    const d = DEFINE.exec(l);
    if (d && raw[0] !== ' ') out.add(d[1]);                          // a changed macro, not one in context
  }
  return [...out];
}

// ---- trace map: redline.trace.json ----

export interface TraceEntry { requirement: string; files: string[]; symbols?: string[]; lines?: [number, number][]; owner?: string; reviewedRevision?: string }
export interface TraceMap { schema: 'redline-trace/1'; revision: string; reviewedAt: string; owner: string; mappings: TraceEntry[] }

const KEY = /^[A-Z][A-Z0-9_]{0,19}-\d+$/;
const SYM = /^[A-Za-z_]\w{0,127}$/;

/** Validates against the schema in sample-repo/redline.trace.schema.json. Throws with the first problem found. */
export function parseTraceMap(input: unknown): TraceMap {
  let m: Record<string, unknown>;
  try { m = (typeof input === 'string' ? JSON.parse(input) : input) as Record<string, unknown>; } catch { throw new Error('The trace map is not valid JSON.'); }
  const bad = (why: string) => new Error(`Trace map: ${why}.`);
  if (!m || typeof m !== 'object') throw bad('expected an object');
  if (m.schema !== 'redline-trace/1') throw bad('schema must be "redline-trace/1"');
  for (const k of ['revision', 'reviewedAt', 'owner'] as const) if (typeof m[k] !== 'string' || !(m[k] as string).trim()) throw bad(`${k} is required`);
  if (Number.isNaN(Date.parse(m.reviewedAt as string))) throw bad('reviewedAt must be a date');
  if (!Array.isArray(m.mappings) || !m.mappings.length || m.mappings.length > 2000) throw bad('mappings must list 1 to 2000 entries');
  const mappings = m.mappings.map((e: Record<string, unknown>, i: number) => {
    const at = `mappings[${i}]`;
    if (typeof e?.requirement !== 'string' || !KEY.test(e.requirement)) throw bad(`${at}.requirement must be a work item key like SW-1`);
    if (!Array.isArray(e.files) || !e.files.length || e.files.some((f) => typeof f !== 'string' || !f.trim() || f.length > 300)) throw bad(`${at}.files must list paths or globs`);
    if (e.symbols !== undefined && (!Array.isArray(e.symbols) || e.symbols.some((s) => typeof s !== 'string' || !SYM.test(s)))) throw bad(`${at}.symbols must be C identifiers`);
    if (e.lines !== undefined && (!Array.isArray(e.lines) || e.lines.some((r) => !Array.isArray(r) || r.length !== 2 || !Number.isInteger(r[0]) || !Number.isInteger(r[1]) || r[0] < 1 || r[1] < r[0]))) throw bad(`${at}.lines must be [start, end] pairs`);
    return { requirement: e.requirement, files: (e.files as string[]).map(normalizePath), symbols: e.symbols as string[] | undefined,
      lines: e.lines as [number, number][] | undefined, owner: typeof e.owner === 'string' ? e.owner : undefined,
      reviewedRevision: typeof e.reviewedRevision === 'string' ? e.reviewedRevision : undefined };
  });
  return { schema: 'redline-trace/1', revision: m.revision as string, reviewedAt: m.reviewedAt as string, owner: m.owner as string, mappings };
}

/** "*" matches within a path segment, "**" across segments; otherwise the same suffix rule as Files: lines. */
export function globMatch(glob: string, path: string): boolean {
  if (!/[*?]/.test(glob)) return samePath(glob, path);
  const re = new RegExp(`^(?:.*/)?${glob.split('**').map((part) => part.split('*').map((s) => s.replace(/[.+^${}()|[\]\\?]/g, '\\$&')).join('[^/]*')).join('.*')}$`);
  return re.test(normalizePath(path));
}

export type Precision = 'symbol' | 'file' | 'fallback';
export interface HunkResult {
  file: string; hunk: string; symbols: string[];
  status: 'MAPPED' | 'UNMAPPED';
  precision?: Precision;           // symbol: map symbol or line range; file: map entry without symbols; fallback: Files: line
  requirements: string[];
  omitted?: string[];              // requirements Jira names for this file that the trace map leaves out
  why: string;
}

/**
 * Maps every hunk. fallback(path) returns requirement keys from "Files:" lines in Jira. The map comes from the
 * agent, so it can add precision but never take a requirement away: one Jira names and the map leaves out is added
 * and reported in "omitted". A file the map mentions with symbols is a mapped safety file: hunks outside them are UNMAPPED.
 */
export async function mapHunks(files: FilePatch[], map: TraceMap | undefined, fallback: (path: string) => Promise<string[]>): Promise<HunkResult[]> {
  const out: HunkResult[] = [];
  for (const f of files) {
    const entries = (map?.mappings ?? []).filter((e) => e.files.some((g) => globMatch(g, f.path) || (f.oldPath && globMatch(g, f.oldPath))));
    const fb = uniq([...await fallback(f.path), ...(f.oldPath ? await fallback(f.oldPath) : [])]);
    const omitted = entries.length ? fb.filter((k) => !entries.some((e) => e.requirement === k)) : [];
    const hunks = f.hunks.length ? f.hunks : [{ oldStart: 0, oldLines: 0, newStart: 0, newLines: 0, header: '', lines: [] }];
    for (const h of hunks) {
      const label = f.deleted ? 'file deleted' : !f.hunks.length ? f.meta!.join(', ') : `@@ -${h.oldStart},${h.oldLines} +${h.newStart},${h.newLines} @@`;
      const symbols = symbolsOf(h);
      const base = { file: f.path, hunk: label, symbols, ...(omitted.length ? { omitted } : {}) };
      if (!entries.length) {
        out.push(fb.length
          ? { ...base, status: 'MAPPED', precision: 'fallback', requirements: fb, why: `Not in the trace map; the "Files:" line of ${fb.join(', ')} lists ${f.path}. File-level only, lower precision.` }
          : { ...base, status: 'UNMAPPED', requirements: [], why: `Neither the trace map nor any "Files:" line mentions ${f.path}.` });
        continue;
      }
      const hit = entries.filter((e) => (e.symbols ?? []).some((s) => symbols.includes(s))
        || (e.lines ?? []).some(([a, b]) => h.newStart <= b && h.newStart + Math.max(h.newLines, 1) - 1 >= a));
      const fileLevel = entries.filter((e) => !e.symbols?.length && !e.lines?.length);
      if (hit.length) out.push({ ...base, status: 'MAPPED', precision: 'symbol', requirements: uniq([...hit.map((e) => e.requirement), ...omitted]), why: `Touches ${symbols.filter((s) => hit.some((e) => e.symbols?.includes(s))).join(', ') || 'a mapped line range'}, mapped in the trace map.` });
      else if (fileLevel.length) out.push({ ...base, status: 'MAPPED', precision: 'file', requirements: uniq([...fileLevel.map((e) => e.requirement), ...omitted]), why: `The trace map maps the whole of ${f.path}, without symbols.` });
      else out.push({ ...base, status: 'UNMAPPED', requirements: uniq([...entries.map((e) => e.requirement), ...omitted]),
        why: `${f.path} is a mapped safety file, but this hunk touches ${symbols.length ? symbols.join(', ') : 'no symbol Redline could identify'}, which the trace map does not list. A person must review it.` });
    }
  }
  return out;
}
const uniq = (xs: string[]) => [...new Set(xs)].sort();

/** Days between the map's last review and now, and whether policy calls it stale. */
export function mapAge(map: TraceMap, now: Date, maxDays: number, commitsBehind?: number, maxCommits?: number): { days: number; stale: boolean; why?: string } {
  const days = Math.floor((now.getTime() - Date.parse(map.reviewedAt)) / 86_400_000);
  if (days > maxDays) return { days, stale: true, why: `The trace map was last reviewed ${days} days ago (policy limit ${maxDays}).` };
  if (commitsBehind !== undefined && maxCommits !== undefined && commitsBehind > maxCommits) {
    return { days, stale: true, why: `The trace map was reviewed at ${map.revision}, ${commitsBehind} commits behind the base revision (policy limit ${maxCommits}).` };
  }
  return { days, stale: false };
}

/**
 * A stated value ("Changes: x = 4.10 V") that no added line contains, in that unit or a thousandfold smaller one.
 * The agent writes both the sentence and the diff, so the sentence is only believed when the diff agrees.
 */
export function unstatedValues(proposals: { parameter: string; value: number; unit: string }[], files: FilePatch[]): string[] {
  const nums = files.flatMap((f) => f.hunks).flatMap((h) => h.lines).filter((l) => l[0] === '+')
    .flatMap((l) => l.slice(1).replace(/\/\*.*?\*\/|\/\/.*$/g, ' ').match(/(?<![\w.])(?:0x[\da-f]+|\d+(?:\.\d+)?)/gi) ?? []).map(Number);
  return proposals.filter((p) => !nums.some((n) => [1e-3, 1, 1e3, 1e6].some((k) => Math.abs(n - Math.abs(p.value) * k) < 1e-9 * Math.max(1, n))))
    .map((p) => `The description says ${p.parameter} = ${p.value} ${p.unit}, but no added line in the diff contains that value${nums.length ? ` (numbers added: ${[...new Set(nums)].slice(0, 8).join(', ')})` : ''}. Correct the value, or leave the "Changes:" line out so people compare it themselves.`);
}
