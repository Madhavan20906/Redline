// Approval bound to a patch: people sign a change request that carries the exact diff a coding agent proposed,
// and the agent may later apply only a diff with the same fingerprint. Context lines and hunk positions are left
// out, so a rebase that only shifts line numbers still matches; any added or removed line that differs does not.
import { createHash } from 'node:crypto';
import { FilePatch } from './patch';

export interface PatchFingerprint { hash: string; files: string[]; changed: string[] }

const LINES_KEPT = 400;   // lines stored for showing a mismatch; the hash always covers the whole diff

export function fingerprint(files: FilePatch[]): PatchFingerprint {
  const sorted = [...files].sort((a, b) => a.path.localeCompare(b.path));
  const changed: string[] = [];
  for (const f of sorted) {
    changed.push(`${f.deleted ? 'deleted' : f.created ? 'created' : 'file'} ${f.path}`);
    for (const h of f.hunks) for (const l of h.lines) if (l[0] === '+' || l[0] === '-') changed.push(`${l[0]} ${l.slice(1).trimEnd()}`);
  }
  return { hash: createHash('sha256').update(changed.join('\n')).digest('hex'), files: sorted.map((f) => f.path), changed: changed.slice(0, LINES_KEPT) };
}

/** Lines that keep a diff from matching the approved one, worded for an agent and a person. */
export function mismatch(approved: PatchFingerprint, incoming: PatchFingerprint): string[] {
  const out: string[] = [];
  const extraFiles = incoming.files.filter((f) => !approved.files.includes(f)), missingFiles = approved.files.filter((f) => !incoming.files.includes(f));
  if (extraFiles.length) out.push(`Touches files the approval does not cover: ${extraFiles.join(', ')}.`);
  if (missingFiles.length) out.push(`Leaves out approved files: ${missingFiles.join(', ')}.`);
  const left = [...approved.changed];
  const added: string[] = [];
  for (const l of incoming.changed) { const i = left.indexOf(l); if (i >= 0) left.splice(i, 1); else if (!l.startsWith('file ') && !l.startsWith('created ') && !l.startsWith('deleted ')) added.push(l); }
  const removed = left.filter((l) => !/^(file|created|deleted) /.test(l));
  for (const l of added.slice(0, 5)) out.push(`Not approved: ${l}`);
  for (const l of removed.slice(0, 5)) out.push(`Approved but missing: ${l}`);
  if (!out.length) out.push('The changed lines differ from the approved diff (order or content).');
  return out;
}
