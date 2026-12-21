#!/usr/bin/env node
// Redline guard for Claude Code (PreToolUse hook). The enforcement half of the agent firewall in this repo:
//  - Editing a file listed in redline.trace.json → denied. The agent must send the diff to Redline (check_patch),
//    get the change request approved by people in Jira, then apply that exact diff.
//  - A shell command that writes to a traced file (sed -i, >, tee, mv, cp onto it, rm, Set-Content, …) → denied.
//  - git apply, checkout, restore, … and any command that touches traced files in a way this script can't read
//    → asks the person at the keyboard. Reading traced files is always allowed.
//  - Changing the trace map, this hook or the Claude settings → asks, because that would switch the guard off.
// Boundary: this guards Claude Code sessions that load this repo's settings, against an agent taking the easy way,
// not a determined one: a script file that writes to traced code when run is not seen. It does not stop a person or
// another tool either. Protect the branch (required review, CODEOWNERS) or run check_patch in CI.
import { readFileSync, realpathSync } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';

const HOW = 'Send the diff to Redline with check_patch; if it says CHANGE_REQUEST_REQUIRED, call open_change_request with the diff and wait for people to approve it in Jira; then call check_patch with changeKey and apply the diff only on APPROVED_PATCH, with git apply.';
const READS = /^(cat|head|tail|less|more|bat|grep|egrep|fgrep|rg|ls|dir|tree|wc|diff|cmp|stat|file|sort|uniq|cut|tr|nl|od|xxd|hexdump|echo|printf|popd|pwd|test|\[|true|jq|sed|awk|gawk|md5sum|sha\d+sum|gcc|cc|clang|cppcheck|get-content|gc|type|select-string|sls|get-childitem|gci|get-item|test-path|get-filehash|compare-object|measure-object|write-output|write-host)$/;
const WRITES = /^(tee|truncate|rm|rmdir|unlink|shred|mv|ln|touch|dd|set-content|sc|add-content|ac|out-file|clear-content|clc|remove-item|ri|del|erase|rd|move-item|mi|move|rename-item|rni|ren|new-item|ni|tee-object)$/;
const COPIES = /^(cp|install|rsync|scp|copy|copy-item|cpi|xcopy)$/;
const RUNS = /^(python[\d.]*|py|node|deno|bun|ruby|perl|php|lua|bash|sh|zsh|dash|pwsh|powershell|cmd|eval|xargs|tclsh)$/;
const GIT_READS = /^(diff|log|show|blame|status|grep|ls-files|ls-tree|cat-file|rev-parse|branch|add|commit|push|fetch|remote|config|tag|describe|shortlog|help|version)$/;
const WRITE_HINT = />|\bwrite|\bopen\s*\([^)]*['"][wax+]|unlink|rename|remove|replace\(|copy|move|truncate|\brm\b|set-content|out-file|\s-i\b/i;

const real = (p) => { try { return realpathSync.native(p); } catch { return p; } };
const root = real(resolve(process.env.CLAUDE_PROJECT_DIR || process.cwd()));
const toRe = (g) => new RegExp(`^${g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*\/?/g, '\u0000').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]').replace(/\u0000/g, '.*')}$`, 'i');
const fixed = (g) => g.toLowerCase().split(/[*?[{]/)[0];
const name = (w = '') => basename(w.replace(/\\/g, '/')).toLowerCase().replace(/\.exe$/, '');
const unquote = (w) => w.replace(/["']/g, '');
/** Path from the repo root with / separators; null when it is outside. Git Bash writes D:\x as /d/x. */
function rel(p, base) {
  const native = process.platform === 'win32' ? p.replace(/^\/([a-z])(?=\/|$)/i, '$1:/') : p.replace(/\\/g, '/');
  const r = relative(root, real(resolve(base, native))).replace(/\\/g, '/');
  return r === '..' || r.startsWith('../') || /^([a-z]:|\/)/i.test(r) ? null : r;
}

let input = '';
process.stdin.on('data', (c) => { input += c; });
process.stdin.on('end', () => {
  let ev, globs;
  try { ev = JSON.parse(input); } catch { return decide('ask', 'Redline could not read this tool call. Confirm it yourself.'); }
  try { globs = JSON.parse(readFileSync(join(root, 'redline.trace.json'), 'utf8')).mappings.flatMap((m) => m.files ?? []); }
  catch { return decide('ask', 'redline.trace.json could not be read, so Redline cannot tell which files are safety-relevant. Confirm this yourself.'); }
  const tool = ev.tool_name, i = ev.tool_input ?? {}, cwd = resolve(ev.cwd || root);
  const traced = (r) => r !== null && globs.some((g) => toRe(g).test(r));
  const guards = (r) => r !== null && /^(redline\.trace\.json|\.claude(\/hooks(\/.*)?|\/settings[^/]*\.json)?)$/i.test(r);
  const GUARD = 'This changes what the Redline guard protects (the trace map, the hook or the Claude settings). Confirm that you want it.';

  if (['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(tool)) {
    const r = rel(i.file_path ?? i.notebook_path ?? '', cwd);
    if (traced(r)) return decide('deny', `${r} implements safety requirements (redline.trace.json). Do not edit it directly. ${HOW}`);
    return guards(r) ? decide('ask', GUARD) : pass();
  }
  if (tool !== 'Bash' && tool !== 'PowerShell') return pass();

  /** Does a word name a traced file, or a folder or pattern that can contain one? */
  const covers = (w, base) => {
    const r = rel(w, base);
    if (r === null) return false;
    if (traced(r)) return true;
    const wild = /[*?[{]/.test(r), at = wild ? fixed(r) : r ? `${r.toLowerCase()}/` : '';
    return globs.some((g) => fixed(g).startsWith(at) || ((wild || g.includes('**')) && fixed(g) !== g.toLowerCase() && at.startsWith(fixed(g))));
  };
  const paths = (text) => (text.match(/[\w@~.:/\\*?-]+/g) ?? []).filter((w) => /[./\\]/.test(w) && w.length > 2);
  const command = String(i.command ?? '');
  const mentioned = paths(command).some((w) => covers(w, cwd));
  let base = cwd, ask;
  for (const seg of split(command)) {
    const text = seg.replace(/(?:\d|&|\*)?>>?\s*(?:\/dev\/null|\$null|NUL\b|&\d)/gi, ' ');
    const words = [...text.replace(/[<>]+/g, ' $& ').matchAll(/(?:[^\s"']|"[^"]*"|'[^']*')+/g)].map((m) => unquote(m[0]));
    while (words.length && /^(\w+=.*|sudo|command|env|time|nohup|&|\(|\{|then|do|else|if|while|!)$/.test(words[0])) words.shift();
    if (!words.length) continue;
    const cmd = name(words[0].replace(/^\(/, ''));
    let args = words.slice(1);
    if (/^(cd|pushd|chdir|set-location|sl)$/.test(cmd)) {
      const to = args.find((a) => !a.startsWith('-')), r = to && rel(to, base);
      if (to) base = r === null ? resolve(base, to) : join(root, r);
      continue;
    }
    const flag = (re) => args.some((a) => re.test(a));
    const operands = args.filter((a) => !/^[-<>]/.test(a)).map((a) => a.replace(/^\w+=/, ''));
    // What the command writes to: redirects, -o, and whatever this kind of command changes.
    const targets = [...text.matchAll(/(?:>>?|\s-o)\s*((?:[^\s"'<>|]|"[^"]*"|'[^']*')+)/g)].map((m) => unquote(m[1]));
    let known = READS.test(cmd), whole = false;         // whole: acts on everything in a folder or pattern
    if (WRITES.test(cmd)) { targets.push(...operands); known = whole = true; }
    if (/^(sed|awk|gawk|perl|ruby)$/.test(cmd) && flag(/^-(\w*i.*|-in-place.*)$/)) { targets.push(...operands); known = whole = true; }
    if (COPIES.test(cmd)) {
      const dest = /-(?:t|Destination)\s+(\S+)/i.exec(text)?.[1] ?? operands.at(-1) ?? '';
      targets.push(dest, ...operands.filter((o) => o !== dest).map((o) => `${dest}/${name(o)}`));
      if (flag(/^-(\w*[ra]\w*|-recursive|-archive)$/i) && covers(dest, base)) ask ??= 'This copies a whole folder over one that contains safety code. Confirm that no traced file changes.';
      known = true;
    }
    if (cmd === 'find') known = !flag(/^-(delete|exec|execdir|ok|okdir|fprint.*)$/);
    if (cmd === 'git') {
      while (args[0]?.startsWith('-')) { if (args[0] === '-C') base = resolve(base, args[1] ?? '.'); args = args.slice(/^-c$/i.test(args[0]) ? 2 : 1); }
      const sub = args[0] ?? '';
      known = GIT_READS.test(sub) || (/^(checkout|switch)$/.test(sub) && /^-[bc]$/i.test(args[1] ?? ''));
      if (/^(rm|mv)$/.test(sub)) { targets.push(...args.slice(1).filter((a) => !a.startsWith('-'))); known = whole = true; }
      if (!known) ask ??= `git ${sub} can change safety code. If it applies a patch, confirm Redline returned APPROVED_PATCH for this exact diff (check_patch with changeKey).`;
    }
    if (cmd === 'patch') ask ??= 'Applying a patch. If it touches safety code, confirm Redline returned APPROVED_PATCH for this exact diff (check_patch with changeKey).';

    const hit = targets.find((w) => traced(rel(w, base)) || ((whole || /[*?[{]/.test(w)) && covers(w, base)));
    if (hit !== undefined) return decide('deny', `This command writes to ${hit}, which implements safety requirements (redline.trace.json). ${HOW}`);
    if (targets.some((w) => guards(rel(w, base)))) ask ??= GUARD;
    if (known) continue;
    const near = paths(text).some((w) => covers(w, base) || guards(rel(w, base)));
    if (near && RUNS.test(cmd) && WRITE_HINT.test(text)) return decide('deny', `This ${cmd} command writes something and names safety code from redline.trace.json. ${HOW}`);
    if (near || (mentioned && (/[$`]/.test(text) || cmd === 'xargs'))) ask ??= `Redline can't tell whether "${cmd}" changes the safety code this command names. Confirm that it only reads it.`;
  }
  return ask ? decide('ask', ask) : pass();
});

/** Splits a command line at ; | & and newlines outside quotes. Here-doc text is dropped unless an interpreter runs it. */
function split(command) {
  const line = command.replace(/^(.*)<<-?\s*(['"]?)(\w+)\2(.*)\n([\s\S]*?)\n\s*\3\b/gm, (_, before, _q, _tag, after, body) =>
    RUNS.test(name((before.split(/[;&|]/).pop() ?? '').trim().split(/\s/)[0])) ? `${before} "${body.replace(/"/g, "'").replace(/\n/g, ' ')}" ${after}` : before + after);
  const inner = [...line.matchAll(/\$\(([^()]*)\)|`([^`]*)`/g)].flatMap((m) => split(m[1] ?? m[2]));     // $(…) runs too, even inside quotes
  return [...inner, ...[...line.replace(/\\\r?\n/g, ' ').matchAll(/(?:"(?:\\.|[^"\\])*"|'[^']*'|>&\d?|&>|>\||[^;|&\n"']|["'])+/g)].map((m) => m[0].trim()).filter(Boolean)];
}

function pass() { process.exit(0); }
function decide(permissionDecision, permissionDecisionReason) {
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision, permissionDecisionReason } }));
  process.exit(0);
}
