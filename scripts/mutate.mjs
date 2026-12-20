#!/usr/bin/env node
// Mutation testing without a dependency: inject one deliberate bug at a time into the safety logic, run the
// test suite, and count how many bugs the tests catch ("killed"). Survivors are listed: each is a test gap.
// Usage: node scripts/mutate.mjs   (writes docs/MUTATION.md; restores every file, even on Ctrl-C)
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const M = [
  ['src/engine/walk.ts', 'const ok = dir === \'up\' ? LEVEL[m.kind] < LEVEL[n.kind]', 'const ok = dir === \'up\' ? LEVEL[m.kind] <= LEVEL[n.kind]', 'Upward walk also follows same-level links'],
  ['src/engine/walk.ts', ': LEVEL[m.kind] > LEVEL[n.kind];', ': LEVEL[m.kind] >= LEVEL[n.kind];', 'Downward walk also follows same-level links'],
  ['src/engine/walk.ts', "if (![...reach.values()].some((n) => n.kind === 'goal')) {", 'if (false) {', 'Broken traceability (no path to a goal) is not reported'],
  ['src/engine/walk.ts', "if (![...below.values()].some((n) => n.kind === 'test')) {", 'if (false) {', 'A requirement with no test is not reported'],
  ['src/engine/walk.ts', 'if (this.seen.size >= this.cap) {', 'if (this.seen.size >= this.cap + 100000) {', 'The walk cap is ignored'],
  ['src/engine/walk.ts', 'for (const g of goals) if (!g.asil)', 'for (const g of [] as SafetyNode[]) if (!g.asil)', 'A goal without an ASIL is not flagged'],
  ['src/engine/walk.ts', ": goals.length ? 'safety-relevant' : 'unknown';", ": 'safety-relevant';", 'Unknown relevance is reported as safety-relevant'],
  ['src/engine/walk.ts', 'for (const message of n.findings ?? [])', 'for (const message of [] as string[])', 'Contradictory typed data is ignored'],
  ['src/panel/view.ts', 'if (!d.decisionsReadable)', 'if (false)', 'Unreadable Confluence no longer blocks approval'],
  ['src/panel/view.ts', 'if (untested.length)', 'if (false)', 'A requirement with no test no longer blocks approval'],
  ['src/panel/view.ts', 'if (unreviewed.length)', 'if (false)', 'Unreviewed decisions no longer block approval'],
  ['src/panel/view.ts', 'if (failed.length)', 'if (false)', 'A failed external test result no longer blocks approval'],
  ['src/panel/view.ts', 'if (d.roleMap === null)', 'if (false)', 'Missing role mapping no longer blocks approval'],
  ['src/engine/conflicts.ts', 'if ((hi && pv.value > hi.value + eps) || (lo && pv.value < lo.value - eps)) {', 'if ((hi && pv.value > hi.value + 1) || (lo && pv.value < lo.value - 1)) {', 'A value just outside a decision limit is not a conflict'],
  ['src/engine/binding.ts', "if (l[0] === '+' || l[0] === '-')", "if (l[0] === '+')", 'Patch fingerprint ignores removed lines'],
  ['src/agent/patch.ts', 'return incoming.hash === s.proposal.hash', 'return true', 'Any diff passes as the approved patch'],
  ['src/agent/patch.ts', 'if (!panel.approval) {', 'if (false) {', 'A stale or missing approval authorises a patch'],
  ['src/engine/assessment.ts', 'tests: keys(r.reverify),', 'tests: [],', 'A change in tests to re-run does not change the assessment id (signatures stay valid)'],
  ['src/service.ts', "if (!requiredRoles(p).some((r) => mayHold(map, r, d.me.accountId, groups))) {", 'if (false) {', 'Anyone can approve'],
  ['src/service.ts', 'if (who.reporter === d.me.accountId || who.assignee === d.me.accountId) {', 'if (false) {', 'The change author can sign an independent role'],
  ['src/engine/evidence.ts', 'else if (age > maxAgeDays)', 'else if (false)', 'Stale external test results count as fresh'],
  ['src/engine/provenance.ts', 'if (prev !== want)', 'if (false)', 'A cut or reordered audit trail is not detected'],
  ['src/engine/simulate.ts', 'if (!n || this.removed.has(n.key)) return null;', 'if (!n) return null;', 'Simulated removals are ignored'],
  ['src/engine/schema.ts', "D: [['C', 'A'], ['B', 'B'], ['D', 'QM']]", "D: [['C', 'A'], ['B', 'B'], ['D', 'QM'], ['B', 'A']]", 'An invalid ASIL decomposition (D into B+A) is accepted'],
];

const originals = new Map();
const restore = () => { for (const [f, s] of originals) writeFileSync(f, s); };
process.on('SIGINT', () => { restore(); process.exit(130); });

const jest = (extra = []) => spawnSync(process.execPath, ['node_modules/jest/bin/jest.js', '--ci', '--runInBand', '--silent', '--coverage=false', '--bail', ...extra], { encoding: 'utf8', env: process.env });
const base = jest();
if (base.status !== 0) { console.error('The suite must pass before mutating.\n' + base.stderr.slice(-2000)); process.exit(1); }

const rows = [];
try {
  for (const [file, from, to, what] of M) {
    const src = originals.get(file) ?? readFileSync(file, 'utf8');
    originals.set(file, src);
    if (!src.includes(from)) { rows.push({ what, file, status: 'NOT APPLIED (pattern missing)' }); continue; }
    writeFileSync(file, src.replace(from, to));
    const t0 = Date.now();
    const r = jest();
    writeFileSync(file, src);
    const killedBy = /●\s+(.+?)\s*›?\s*(.+?)\n/.exec(r.stderr)?.slice(1).join(' › ').trim();
    rows.push({ what, file, status: r.status === 0 ? 'SURVIVED' : 'killed', by: killedBy, s: ((Date.now() - t0) / 1000).toFixed(1) });
    console.log(`${r.status === 0 ? 'SURVIVED' : 'killed  '}  ${what}`);
  }
} finally { restore(); }

const applied = rows.filter((r) => !r.status.startsWith('NOT'));
const killed = applied.filter((r) => r.status === 'killed').length;
const md = [
  '# Mutation testing', '',
  `Generated by \`node scripts/mutate.mjs\` on ${new Date().toISOString().slice(0, 10)}. Each row is one deliberate bug injected into the safety logic; the full Jest suite then runs. **Killed** means at least one test failed, so the suite would have caught that bug.`, '',
  `**Score: ${killed} of ${applied.length} mutants killed (${Math.round((killed / applied.length) * 100)}%).**`, '',
  '| # | Injected bug | File | Result | First failing test |', '|---|---|---|---|---|',
  ...rows.map((r, i) => `| ${i + 1} | ${r.what} | \`${r.file}\` | ${r.status} | ${r.by ? r.by.replace(/\|/g, '\\|').slice(0, 110) : ''} |`), '',
  'Mutants are hand-written against the rules that keep a change from being approved wrongly (traceability, gate, separation of duties, patch binding, evidence freshness, tamper detection). It is not an exhaustive operator-level mutation run; a survivor would mark a missing test.', '',
].join('\n');
writeFileSync('docs/MUTATION.md', md);
console.log(`\n${killed}/${applied.length} killed. Wrote docs/MUTATION.md`);
process.exit(killed === applied.length ? 0 : 1);
