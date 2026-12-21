// Approval bound to a patch: people sign a change request that carries the exact diff a coding agent proposed,
// and the agent may later apply only a diff with the same fingerprint. The fingerprint covers every added, removed
// and context line, renames and file modes. Line numbers are left out, so a rebase that only shifts the code still
// matches; the same edit made next to different code does not.
import { createHash } from 'node:crypto';
import { FilePatch } from './patch';

/** v: what the hash covers. 2 added context, renames and modes; an approval bound to an older one can't be matched. */
export interface PatchFingerprint { v?: 2; hash: string; files: string[]; changed: string[]; lines?: number[] }   // lines: first line of each hunk, for information only

/** The diff, line by line: "file x", "created x", "deleted x" or a rename or mode line, "@@" per hunk, then "+ ", "- " or "  " lines. */
export function fingerprint(files: FilePatch[]): PatchFingerprint {
  const sorted = [...files].sort((a, b) => a.path.localeCompare(b.path));
  const changed: string[] = [];
  for (const f of sorted) {
    changed.push(`${f.deleted ? 'deleted' : f.created ? 'created' : 'file'} ${f.path}`, ...(f.meta ?? []));
    for (const h of f.hunks) {
      // With no context there is nothing to say where the edit goes, so the line numbers count.
      changed.push(h.lines.some((l) => l[0] === ' ') ? '@@' : `@@ -${h.oldStart} +${h.newStart} @@`);
      for (const l of h.lines) changed.push(l[0] === '\\' ? l : `${l[0]} ${l.slice(1)}`);
    }
  }
  return { v: 2, lines: sorted.flatMap((f) => f.hunks.map((h) => h.oldStart)), hash: createHash('sha256').update(changed.join('\n')).digest('hex'), files: sorted.map((f) => f.path), changed };
}

/** Lines that keep a diff from matching the approved one, worded for an agent and a person. */
export function mismatch(approved: PatchFingerprint, incoming: PatchFingerprint): string[] {
  const out: string[] = [];
  const extraFiles = incoming.files.filter((f) => !approved.files.includes(f)), missingFiles = approved.files.filter((f) => !incoming.files.includes(f));
  if (extraFiles.length) out.push(`Touches files the approval does not cover: ${extraFiles.join(', ')}.`);
  if (missingFiles.length) out.push(`Leaves out approved files: ${missingFiles.join(', ')}.`);
  if (extraFiles.length && extraFiles.some((f) => missingFiles.some((m) => f.endsWith(`/${m}`) || m.endsWith(`/${f}`)))) out.push('The paths differ only in their folder prefix: make the diff the same way as the approved one (git diff --relative in the same folder).');
  const left = [...approved.changed];
  const added: string[] = [];
  for (const l of incoming.changed) { const i = left.indexOf(l); if (i >= 0) left.splice(i, 1); else added.push(l); }
  const real = (l: string) => !/^(file|created|deleted) |^@@|^ {2}/.test(l);
  for (const l of added.filter(real).slice(0, 5)) out.push(`Not approved: ${l}`);
  for (const l of left.filter(real).slice(0, 5)) out.push(`Approved but missing: ${l}`);
  if (!out.length) out.push('The changed lines are the approved ones, but the code around them (or their order) is not: this edit is in a different place.');
  return out;
}
