// File path <-> software requirement matching. Requirements carry a "Files:" list in their description.

export function normalizePath(p: string): string {
  return p.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '').replace(/\/+/g, '/');
}

/** Same file if equal after normalising, or one is a path suffix of the other (repo-root vs subfolder). */
export function samePath(a: string, b: string): boolean {
  const x = normalizePath(a);
  const y = normalizePath(b);
  if (!x || !y) return false;
  return x === y || x.endsWith('/' + y) || y.endsWith('/' + x);
}

/**
 * Parses a "Files:" section from plain-text description. Accepts
 *   Files: src/a.c, src/b.c
 * or a "Files:" line followed by "- path" bullet lines.
 */
export function parseFiles(description: string | undefined | null): string[] {
  if (!description) return [];
  const lines = description.split(/\r?\n/);
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^\s*files\s*:\s*(.*)$/i.exec(lines[i]);
    if (!m) continue;
    out.push(...m[1].split(/[,\s]+/));
    for (let j = i + 1; j < lines.length; j++) {
      const b = /^\s*[-*•]\s+(\S+)/.exec(lines[j]);
      if (!b) break;
      out.push(b[1]);
    }
  }
  return [...new Set(out.map((s) => s.replace(/[`'"]/g, '')).map(normalizePath).filter(Boolean))];
}
