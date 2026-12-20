#!/usr/bin/env node
// Redline guard for Claude Code (PreToolUse hook). The enforcement half of the agent firewall in this repo:
//  - Edit / Write / MultiEdit on a file listed in redline.trace.json → denied. The agent must send the diff to
//    Redline (check_patch), get the change request approved by people in Jira, then apply that exact diff.
//  - Bash that writes to a traced file (sed -i, >, tee, mv, cp, rm, …) → denied, same reason.
//  - Bash `git apply` / `patch` → asks the person at the keyboard, who confirms Redline said APPROVED_PATCH.
// Boundary: this guards Claude Code sessions that load this repo's settings. It does not stop a person, another
// tool, or an agent with hooks disabled; protect the branch (required review, CODEOWNERS) or run check_patch in CI.
import { readFileSync } from 'node:fs';
import { join, relative, isAbsolute } from 'node:path';

const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
let input = '';
process.stdin.on('data', (c) => { input += c; });
process.stdin.on('end', () => {
  let ev;
  try { ev = JSON.parse(input); } catch { process.exit(0); }
  let globs = [];
  try { globs = JSON.parse(readFileSync(join(root, 'redline.trace.json'), 'utf8')).mappings.flatMap((m) => m.files ?? []); }
  catch { return decide('ask', 'redline.trace.json could not be read, so Redline cannot tell which files are safety-relevant. Confirm this edit yourself.'); }
  const toRe = (g) => new RegExp(`^${g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*/g, '\u0000').replace(/\*/g, '[^/]*').replace(/\u0000/g, '.*')}$`);
  const traced = (p) => { const rel = (isAbsolute(p) ? relative(root, p) : p).replace(/\\/g, '/').replace(/^\.\//, ''); return globs.some((g) => toRe(g).test(rel)) ? rel : null; };
  const t = ev.tool_name, i = ev.tool_input ?? {};
  if (['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(t)) {
    const hit = traced(i.file_path ?? i.notebook_path ?? '');
    if (hit) return decide('deny', `${hit} implements safety requirements (redline.trace.json). Do not edit it directly. Send the diff to Redline with check_patch; if it says CHANGE_REQUEST_REQUIRED, call open_change_request with the diff and wait for people to approve it in Jira; then call check_patch with changeKey and apply the diff only on APPROVED_PATCH, with git apply.`);
  }
  if (t === 'Bash') {
    const cmd = String(i.command ?? '');
    if (/\bgit\s+apply\b|(^|[;&|]\s*)patch\s/.test(cmd)) return decide('ask', 'Applying a patch. If it touches safety code, confirm Redline returned APPROVED_PATCH for this exact diff (check_patch with changeKey).');
    const files = globs.flatMap((g) => (cmd.match(/[\w./-]+\.[a-z]+/gi) ?? []).filter((w) => toRe(g).test(w.replace(/^\.\//, ''))));
    if (files.length && /(\bsed\b[^|]*\s-i|>\s*\S|\btee\b|\bmv\b|\bcp\b|\brm\b|\btruncate\b|\bdd\b|Set-Content|Out-File|\bperl\b[^|]*-i)/.test(cmd))
      return decide('deny', `This command writes to ${[...new Set(files)].join(', ')}, which implements safety requirements. Go through Redline: check_patch → open_change_request with the diff → approval in Jira → check_patch with changeKey → git apply.`);
  }
  process.exit(0);
});

function decide(permissionDecision, permissionDecisionReason) {
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision, permissionDecisionReason } }));
  process.exit(0);
}
