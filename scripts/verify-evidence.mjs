#!/usr/bin/env node
// Independent check of a Redline evidence package (schema redline-evidence/1). Written separately from the app
// code on purpose: it re-implements the digest, the assessment id and the audit hash chain from their definitions.
// Usage: node scripts/verify-evidence.mjs package.json      Exit code 0 = intact, 1 = altered, 2 = unreadable.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const sha256 = (s) => createHash('sha256').update(s).digest('hex');
const canonical = (v) => Array.isArray(v) ? `[${v.map(canonical).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`
  : JSON.stringify(v ?? null);
function fnv(s) {   // assessment ids: FNV-1a, two lanes (src/engine/assessment.ts)
  let a = 0x811c9dc5, b = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b ^ c, 0x5bd1e995) ^ (b >>> 15); }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}

export function verify(pkg) {
  const problems = [];
  if (pkg?.schema !== 'redline-evidence/1') return { ok: false, problems: ['Not a redline-evidence/1 package.'] };
  const { digest, ...body } = pkg;
  if (sha256(canonical(body)) !== digest) problems.push('Digest mismatch: the package was altered after Redline sealed it.');
  const s = pkg.assessment ?? {};
  const sb = { inputs: Object.fromEntries(Object.entries(s.inputs ?? {}).sort(([x], [y]) => x.localeCompare(y))), engine: s.engine, asil: s.asil, relevance: s.relevance,
    hazards: s.hazards, goals: s.goals, affected: s.affected, tests: s.tests, decisions: s.decisions, roles: s.roles, gaps: s.gaps, truncated: s.truncated,
    ...(s.content ? { content: Object.fromEntries(Object.entries(s.content).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0))) } : {}) };
  if (fnv(JSON.stringify(sb)) !== s.id) problems.push(`Assessment id ${s.id} does not match its content: the assessment was altered.`);
  (pkg.audit ?? []).forEach((e, i, all) => {
    if (!e.hash) return;
    const { prev, hash, ...rest } = e;
    const want = i === 0 ? '0'.repeat(64) : all[i - 1].hash ?? 'unchained';
    if (prev !== want) problems.push(`Audit entry ${i + 1} does not follow the one before it (edited, cut or reordered).`);
    if (sha256((prev ?? '') + canonical(rest)) !== hash) problems.push(`Audit entry ${i + 1} was altered.`);
  });
  for (const x of pkg.signoffs ?? []) if (x.signed && !(pkg.audit ?? []).some((e) => e.action === 'sign' && e.role === x.role && e.name === x.signed.by)) problems.push(`Sign-off ${x.label} by ${x.signed.by} has no matching audit entry.`);
  return { ok: !problems.length, problems, digest, assessment: s.id, change: pkg.change?.key, audit: (pkg.audit ?? []).length };
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) {
  let pkg;
  try { pkg = JSON.parse(readFileSync(process.argv[2], 'utf8')); } catch (e) { console.error(`Can't read ${process.argv[2] ?? '(no file)'}: ${e.message}`); process.exit(2); }
  const r = verify(pkg);
  console.log(r.ok ? `INTACT  ${r.change}  digest ${r.digest}  assessment ${r.assessment}  ${r.audit} audit entries` : `ALTERED ${r.change ?? ''}\n- ${r.problems.join('\n- ')}`);
  process.exit(r.ok ? 0 : 1);
}
