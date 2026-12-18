// Helpers for decision pages (Confluence pages labelled safety-decision).

const KEY_RE = /\b[A-Z][A-Z0-9]{1,9}-\d+\b/g;

export function mentionedKeys(text: string): string[] {
  return [...new Set(text.match(KEY_RE) ?? [])];
}

/** The line to quote in the panel: the first sentence that states the decision, else the first non-empty line. */
export function excerptFor(text: string, max = 200): string {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const pick = lines.find((l) => /^decision\s*:/i.test(l))?.replace(/^decision\s*:\s*/i, '') ?? lines[0] ?? '';
  return pick.length > max ? pick.slice(0, max - 1) + '…' : pick;
}

/** Strip Confluence storage-format markup to plain text. */
export function storageToText(storage: string): string {
  return storage
    .replace(/<\/(p|h\d|li|tr|div)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"');
}
