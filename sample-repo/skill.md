# Redline: check the safety case before applying a change

This repository is safety-relevant firmware (invented sample for the Redline demo). Its ISO 26262 safety
case lives in Jira and is served by the Redline MCP server. `redline.trace.json` maps requirements to the
functions and macros that implement them (schema: `redline.trace.schema.json`).

## Protocol

Follow it for every change under `src/`, in this order:

1. **Propose.** Write the change as a diff, but do not apply it yet (`git diff --relative` of a scratch edit
   you then revert, run in the folder that holds `redline.trace.json`). Make every diff the same way: the paths and the
   lines around the change are part of what people approve.
2. **Assess.** Call `check_patch` with:
   - `diff`: the unified diff,
   - `traceMap`: the contents of `redline.trace.json`,
   - `baseRevision`: `git rev-parse HEAD`,
   - `commitsBehind`: `git rev-list --count <map revision>..HEAD` when the map's revision is a commit,
   - `description`: one sentence, plus `Changes: parameter = value unit` for any tuned value
     (for example `Changes: charge_cutoff_voltage = 4.25 V`).
3. **Read the verdict** (first line, and the JSON `Data:` line):
   - `NOT_IN_SAFETY_CASE`: Redline can't judge it. Apply it with your normal review. Do not describe it
     as safe.
   - `CHANGE_REQUEST_REQUIRED`: do not apply it. Go to step 4.
   - `REQUIRES_REVIEW`: do not apply it. Some of it could not be mapped with confidence, or the map is
     stale, or the requirement has no safety goal. Go to step 4 and quote the findings.
4. **Open a review.** Call `open_change_request` with the main file path, the same description and
   `diff`: the exact diff from step 1, plus `traceMap`: the contents of `redline.trace.json`. People then sign that patch, not a summary of it. Tell the user the
   change request key, the decisions (with priority) and who must sign off.
5. **Wait for people.** Redline never signs or approves, and neither do you. Sign-offs happen in the Redline
   panel on the work item, by people mapped to each role.
6. **Verify before applying.** Call `check_patch` again with the same diff and `changeKey`: the change
   request key. Apply the diff only when the verdict is `APPROVED_PATCH`, and apply it unchanged.
   `PATCH_MISMATCH` means the diff is not the one people approved: do not apply it; apply the approved
   diff exactly or open a new change request. If the approval no longer counts (the assessment changed),
   the change needs signing again.

## What this does and does not enforce

Three layers, each with a stated limit:

- **The Redline MCP tools** give the agent the facts, record every check of code in the safety case in the agent firewall
  log (`agent_firewall_log`: ALLOW, BLOCK, REQUIRE_HUMAN_REVIEW, NOT_JUDGED) and refuse to sign or approve.
- **`.claude/settings.json`** loads a PreToolUse hook (`.claude/hooks/redline-guard.mjs`) for Claude Code
  sessions in this repo. It denies Edit/Write on any file listed in `redline.trace.json`, denies shell commands
  that write to those files (`sed -i`, redirects, `tee`, `mv`, `cp`, `rm`…), and asks the person at the keyboard
  before `git apply`, `git checkout`, `git restore` or `patch`, before edits to the trace map or the hook itself, and
  whenever it can't tell what a command writes. If the trace map can't be read, it asks instead of allowing.
- **This file** is the protocol the agent follows.

None of this stops a person, another tool, or an agent run with hooks disabled. For that, protect the branch
(required review, CODEOWNERS) or add a CI step that runs `check_patch` and fails when a safety-relevant diff has no
approved change request.

## Sample changes

`changes/` holds diffs to try (all apply to this repo):

| Diff | Expected verdict |
|---|---|
| `cutoff-raise.diff` (with `Changes: charge_cutoff_voltage = 4.25 V`) | CHANGE_REQUEST_REQUIRED, ASIL C, D-1 HIGH conflict |
| `cutoff-logging.diff` | maps through the hunk header to `charge_cutoff_required`; without that header it is an UNMAPPED hunk in a mapped file, REQUIRES_REVIEW |
| `threshold-lower.diff` | REQUIRES_REVIEW: SW-3 has no safety goal |
| `supervisor-fallback.diff` | CHANGE_REQUEST_REQUIRED, ASIL B, re-run T-3 |
| `theme-colour.diff` | NOT_IN_SAFETY_CASE |

`check_change` and `get_safety_context` (file path only) still work for a quick look at one file.
