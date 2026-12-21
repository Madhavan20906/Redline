#!/usr/bin/env node
// Mutation testing without a dependency: inject one deliberate bug at a time into the safety logic, run the
// test suite, and count how many bugs the tests catch ("killed"). Survivors are listed: each is a test gap.
// Usage: node scripts/mutate.mjs   (writes docs/MUTATION.md; works on copies in .mutate/, never on the source)
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { join, resolve } from 'node:path';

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
  ['src/panel/view.ts', 'if (open.length)', 'if (false)', 'A stale or missing test result no longer blocks approval'],
  ['src/service.ts', 'if (hidden) throw', 'if (false) throw', 'Someone who cannot see the whole safety case can sign'],
  ['src/engine/conflicts.ts', "d.record?.status === 'accepted' && d.record.supersedes", 'd.record?.supersedes', 'A draft decision hides the accepted one'],
  ['src/panel/view.ts', 'if (d.roleMap === null)', 'if (false)', 'Missing role mapping no longer blocks approval'],
  ['src/engine/conflicts.ts', 'if ((hi && pv.value > hi.value + eps) || (lo && pv.value < lo.value - eps)) {', 'if ((hi && pv.value > hi.value + 1) || (lo && pv.value < lo.value - 1)) {', 'A value just outside a decision limit is not a conflict'],
  ['src/engine/binding.ts', "for (const l of h.lines) changed.push(", "for (const l of h.lines.filter((x) => x[0] !== '-')) changed.push(", 'Patch fingerprint ignores removed lines'],
  ['src/engine/binding.ts', "for (const l of h.lines) changed.push(", "for (const l of h.lines.filter((x) => x[0] !== ' ')) changed.push(", 'Patch fingerprint ignores the code around the change'],
  ['src/engine/patch.ts', "if (oldLeft < 0 || newLeft < 0) throw", "if (false) throw", 'A hunk that does not match its @@ line counts is accepted'],
  ['src/agent/patch.ts', "if (missed.length) return", "if (false) return", 'An approved diff that reaches an unreviewed requirement still passes'],
  ['src/agent/patch.ts', "if (s.proposal.v !== 2) {", "if (false) {", 'An approval bound to an older fingerprint format still counts'],
  ['src/agent/actions.ts', "if (unstated.length) throw", "if (false) throw", 'A description that misstates the value in the diff is accepted'],
  ['src/agent/patch.ts', 'if (incoming.hash !== s.proposal.hash) return', 'if (false) return', 'Any diff passes as the approved patch'],
  ['src/agent/patch.ts', 'if (!panel.approval) {', 'if (false) {', 'A stale or missing approval authorises a patch'],
  ['src/engine/assessment.ts', 'tests: keys(r.reverify),', 'tests: [],', 'A change in tests to re-run does not change the assessment id (signatures stay valid)'],
  ['src/service.ts', "if (!map || !requiredRoles(p).some((r) => mayHold(map, r, d.me.accountId, groups))) {", 'if (false) {', 'Anyone can approve'],
  ['src/service.ts', 'if (who.reporter === d.me.accountId || who.assignee === d.me.accountId) {', 'if (false) {', 'The change author can sign an independent role'],
  ['src/engine/evidence.ts', 'else if (age > maxAgeDays)', 'else if (false)', 'Stale external test results count as fresh'],
  ['src/engine/provenance.ts', 'if (prev !== want)', 'if (false)', 'A cut or reordered audit trail is not detected'],
  ['src/engine/simulate.ts', 'if (!n || this.removed.has(n.key)) return null;', 'if (!n) return null;', 'Simulated removals are ignored'],
  ['src/engine/schema.ts', "D: [['C', 'A'], ['B', 'B'], ['D', 'QM']]", "D: [['C', 'A'], ['B', 'B'], ['D', 'QM'], ['B', 'A']]", 'An invalid ASIL decomposition (D into B+A) is accepted'],
];

// Each worker mutates its own copy of the project (node_modules resolves from the parent folder), so the working
// tree is never touched and several mutants run at once.
const COPIES = Math.max(1, Math.min(4, availableParallelism() - 1));
const PARTS = ['src', 'test', 'scripts', 'sample-repo', 'static/panel/src', 'remote-agent/src', 'manifest.yml', 'package.json', 'tsconfig.json'];
rmSync('.mutate', { recursive: true, force: true });
const dirs = Array.from({ length: COPIES }, (_, i) => resolve('.mutate', String(i)));
for (const d of dirs) for (const p of PARTS) cpSync(p, join(d, p), { recursive: true });
process.on('exit', () => rmSync('.mutate', { recursive: true, force: true }));
process.on('SIGINT', () => process.exit(130));

// Types are not checked here: a mutant has to be caught by a test, not by the compiler.
const config = JSON.stringify({ testEnvironment: 'node', roots: ['<rootDir>/test'], transform: { '^.+\\.ts$': ['ts-jest', { diagnostics: false }] } });
// guard.test.ts is left out: it runs the hook in sample-repo as its own process and imports nothing from src.
const jest = (cwd) => new Promise((done) => {
  execFile(process.execPath, [resolve('node_modules/jest/bin/jest.js'), '--ci', '--runInBand', '--silent', '--coverage=false', '--bail', '--config', config, '--rootDir', cwd, '--testPathIgnorePatterns', 'guard.test.ts'],
    { cwd, maxBuffer: 1 << 28 }, (e, _o, stderr) => {
      const failed = /^Tests:\s+[1-9]\d* failed/m.test(stderr) && [...stderr.matchAll(/^\s*● (.+)$/gm)].map((m) => m[1].trim()).find((t) => t !== 'Test suite failed to run');
      done({ passed: !e, killedBy: failed || undefined, broken: e && !failed ? stderr.slice(-1500) || String(e) : undefined });
    });
});
const base = await jest(dirs[0]);
if (!base.passed) { console.error('The suite must pass before mutating.\n' + (base.killedBy ?? base.broken)); process.exit(1); }

const rows = new Array(M.length);
let next = 0;
await Promise.all(dirs.map(async (dir) => {
  while (next < M.length) {
    const n = next++, [file, from, to, what] = M[n], path = join(dir, file), src = readFileSync(path, 'utf8');
    if (src.split(from).length !== 2) { rows[n] = { what, file, status: 'NOT APPLIED (pattern missing or not unique)' }; console.log(`NOT APPLIED  ${what}`); continue; }
    writeFileSync(path, src.replace(from, () => to));
    const r = await jest(dir);
    writeFileSync(path, src);
    // A mutant that stops the tests from running proves nothing about them.
    rows[n] = { what, file, by: r.killedBy, status: r.killedBy ? 'killed' : r.broken ? 'NOT RUN (mutant broke the build)' : 'SURVIVED' };
    console.log(`${rows[n].status.padEnd(9)} ${what}${r.broken ? `\n${r.broken}` : ''}`);
  }
}));

const applied = rows;
const killed = applied.filter((r) => r.status === 'killed').length;
const md = [
  '# Mutation testing', '',
  `Generated by \`node scripts/mutate.mjs\` on ${new Date().toISOString().slice(0, 10)}. Each row is one deliberate bug injected into the safety logic; the full Jest suite then runs. **Killed** means a named test failed; a mutant that merely stops the tests from running does not count.`, '',
  `**Score: ${killed} of ${applied.length} mutants killed (${Math.round((killed / applied.length) * 100)}%).**`, '',
  '| # | Injected bug | File | Result | First failing test |', '|---|---|---|---|---|',
  ...rows.map((r, i) => `| ${i + 1} | ${r.what} | \`${r.file}\` | ${r.status} | ${r.by ? r.by.replace(/\|/g, '\\|').slice(0, 110) : ''} |`), '',
  'Mutants are hand-written against the rules that keep a change from being approved wrongly (traceability, gate, separation of duties, patch binding, evidence freshness, tamper detection). It is not an exhaustive operator-level mutation run; a survivor would mark a missing test.', '',
].join('\n');
writeFileSync('docs/MUTATION.md', md);
console.log(`\n${killed}/${applied.length} killed. Wrote docs/MUTATION.md`);
process.exit(killed === M.length ? 0 : 1);
