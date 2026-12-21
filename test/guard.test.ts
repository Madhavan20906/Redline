// The Claude Code hook in sample-repo, run the way Claude Code runs it: a node process with the tool call on stdin.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(__dirname, '../sample-repo');
const HOOK = join(ROOT, '.claude/hooks/redline-guard.mjs');
function ask(tool_name: string, tool_input: object, cwd = ROOT, root = ROOT, raw?: string): string {
  const r = spawnSync(process.execPath, [HOOK], { input: raw ?? JSON.stringify({ tool_name, tool_input, cwd }), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: root } });
  expect(r.stderr).toBe('');
  return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.permissionDecision : 'allow';
}
const bash = (command: string, cwd?: string) => ask('Bash', { command }, cwd);

test.each([
  ['relative', 'src/charge/cutoff.c', 'deny'], ['absolute', join(ROOT, 'src/charge/cutoff.c'), 'deny'], ['dot segments', 'src/ui/../charge/cutoff.c', 'deny'],
  ['glob entry', 'src/soc/supervisor.c', 'deny'], ['not traced', 'src/ui/theme.c', 'allow'], ['outside the repo', join(ROOT, '../src/charge/cutoff.c'), 'allow'],
  ['trace map', 'redline.trace.json', 'ask'], ['the hook', '.claude/hooks/redline-guard.mjs', 'ask'], ['settings', '.claude/settings.local.json', 'ask'],
])('edit: %s', (_n, file_path, want) => { expect(ask('Edit', { file_path })).toBe(want); });

test('edit: relative to a subfolder, and another letter case', () => {
  expect(ask('Write', { file_path: 'cutoff.c' }, join(ROOT, 'src/charge'))).toBe('deny');
  expect(ask('Edit', { file_path: 'SRC/Charge/Cutoff.c' })).toBe('deny');
});

test.each([
  "sed -i 's/4200/4250/' src/charge/cutoff.c", 'cd src/charge && sed -i s/4200/4250/ cutoff.c', 'echo x > src/charge/cutoff.c', 'echo x >> "src/charge/cutoff.c"',
  'printf x | tee src/charge/cutoff.c', 'cp /tmp/new.c src/charge/cutoff.c', 'cp /tmp/cutoff.c src/charge/', 'mv /tmp/x src/charge/cutoff.c', 'rm -rf src/charge', 'rm src/charge/*.c',
  'git rm src/charge/cutoff.c', 'git -C src rm charge/cutoff.c', `python -c "open('src/charge/cutoff.c','w').write('x')"`, "perl -pi -e s/4200/4250/ src/charge/cutoff.c",
  "python - <<'EOF'\np='src/charge/cutoff.c'\nopen(p,'w').write('x')\nEOF", "cat > src/charge/cutoff.c <<'EOF'\nint x;\nEOF", 'gcc x.c -o src/charge/cutoff.c', 'cat a.c 2>&1 > src/charge/cutoff.c', 'echo "$(rm src/charge/cutoff.c)"',
])('bash denied: %s', (c) => { expect(bash(c)).toBe('deny'); });

test.each([
  'cat src/charge/cutoff.c', 'grep -n CUTOFF src/charge/cutoff.c > /tmp/out.txt', 'grep -rn CUTOFF src 2>/dev/null', 'cat src/charge/cutoff.c 2>&1 | head', 'sed -n 1,20p src/charge/cutoff.c',
  'cp src/charge/cutoff.c /tmp/backup.c', 'git diff src/charge/cutoff.c', 'git add src/charge/cutoff.c && git commit -m "Apply approved patch to src/charge/cutoff.c"', 'npm test', 'echo hi > notes.txt',
  'gcc -c src/charge/cutoff.c -o build/cutoff.o', 'cp notes.txt src/charge/', 'git checkout -b fix', 'cat redline.trace.json', 'ls -la', "git commit -m \"$(cat <<'EOF'\nTouch src/charge/cutoff.c\nEOF\n)\"",
])('bash allowed: %s', (c) => { expect(bash(c)).toBe('allow'); });

test.each([
  'git apply fix.patch', 'patch -p1 < fix.patch', 'git checkout -- src/charge/cutoff.c', 'git restore .', 'git stash pop', 'clang-format -i src/charge/cutoff.c', 'python tools/check.py src/charge/cutoff.c',
  'F=src/charge/cutoff.c; mytool $F', 'ls src/charge/*.c | xargs mytool', 'find src -name "*.c" -exec mytool {} +', "echo '{}' > redline.trace.json", 'rm .claude/settings.json', 'rm -rf .claude',
])('bash asks: %s', (c) => { expect(bash(c)).toBe('ask'); });

test('PowerShell: writes denied, reads allowed; other tools untouched', () => {
  const ps = (command: string) => ask('PowerShell', { command });
  expect(ps("Set-Content -Path src\\charge\\cutoff.c -Value 'x'")).toBe('deny');
  expect(ps("(Get-Content src/charge/cutoff.c) -replace '4200','4250' | Set-Content src/charge/cutoff.c")).toBe('deny');
  expect(ps('Get-Content src/charge/cutoff.c')).toBe('allow');
  expect(ask('Read', { file_path: 'src/charge/cutoff.c' })).toBe('allow');
});

test('fails closed: no trace map or an unreadable call asks a person', () => {
  expect(ask('Edit', { file_path: 'a.c' }, ROOT, join(ROOT, 'src'))).toBe('ask');
  expect(ask('Edit', {}, ROOT, ROOT, '{nope')).toBe('ask');
  // Started without a shell, so Windows without Git Bash works, and a hook that fails to run blocks.
  const [{ hooks: [h] }] = JSON.parse(readFileSync(join(ROOT, '.claude/settings.json'), 'utf8')).hooks.PreToolUse;
  expect(h).toMatchObject({ command: 'node', onFailure: 'block' });
  expect(h.args.map((a: string) => resolve(a.replace('${CLAUDE_PROJECT_DIR}', ROOT)))).toEqual([HOOK]);
});
