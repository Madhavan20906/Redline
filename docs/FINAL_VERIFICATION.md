# Final verification

What was actually run, where, and what it returned. Nothing here is inferred from a manifest entry.
Site: the Forge demo site `one-atlas-v1t1p.atlassian.net` (production installs of Redline in Jira and
Confluence). Sample project `BS`, invented data. Latest update: 20 Dec 2026.

## Local checks (20 Dec 2026)

| Check | Command | Result |
| --- | --- | --- |
| Unit, integration, invariant and case-study tests | `npx jest --ci --runInBand --coverage` | 22 suites, 300 passed; 95.55% statements, 84.41% branches, 95.09% functions (re-run 20 Dec, after the Reviewer wording fix) |
| Type check (backend) | `npx tsc --noEmit -p .` | clean |
| Type check (panel) | `npx tsc --noEmit -p static/panel` | clean |
| Panel build | `npm --prefix static/panel run build` | built |
| Oracle evidence | `npm run evidence` | 450 of 450 reviews match the independent oracle; 14 of 14 single-link breaks (EVIDENCE.md) |
| Mutation testing | `node scripts/mutate.mjs` | first run 22 of 24 killed (patch fingerprint ignoring removed lines; invalid ASIL decomposition D → B+A); tests added; second run **24 of 24** (MUTATION.md) |
| Claude Code guard hook | piped six PreToolUse events into `sample-repo/.claude/hooks/redline-guard.mjs` | Edit `src/charge/cutoff.c` → deny; Write absolute `src/soc/supervisor.c` → deny; `sed -i … cutoff.c` → deny; `git apply` → ask; Edit `src/ui/theme.c` and `cat cutoff.c` → no decision (allowed) |
| Recall data | `GET https://api.nhtsa.gov/recalls/campaignNumber?campaignNumber=23V040000` | 2021 VW ID.4, 20,904 units, BMS/BECM software, loss of drive power, dealer software update (CASE_STUDY_23V040.md) |
| Panel UI | Playwright, 1440×900 light and 390×844 dark | What if result (unlink, remove), admin checklist and Run as agent; no horizontal overflow at 390; console: favicon 404 and an Atlaskit feature-gate warning, both dev server only |

## Deployed

| What | Version | How |
| --- | --- | --- |
| Forge app, production | 4.13.0 (20 Dec); earlier 4.8.0 (19 Dec) | `forge deploy -e production` |
| Redline Reviewer Worker (Cloudflare) | git c59a9cf | `wrangler deploy`; `GET /health` returns the deployed commit |

`forge eligibility -e production` reports 4.11.0 is not eligible for the Runs on Atlassian program: "App is using
remote services" and "App is egressing data" (the Redline Reviewer Worker, and fetching CI/ALM and evidence files).

## Verified on the live site

| Feature | What was done | What it showed |
| --- | --- | --- |
| What if (4.9+) | BS-17 panel → What if → `set charge_cutoff_voltage = 4.20 V` → Simulate (verified before the 20 Dec UI pass; What if is now a slider and chips over the same resolver) | "ASIL C → C (unchanged)", "Decision D-1: high → low priority". Nothing written to Jira |
| Setup checklist (4.10+) | Jira settings → Apps → Redline settings | "Setup: 3 of 4 done": roles (sample), safety case in BS, evidence connector done; "Coding agents connected (MCP)" not done, correctly, since no agent has called the tools yet |
| Run as agent: `check_patch` | sample diff and trace map, project BS | "Firewall: BLOCK. Verdict: CHANGE_REQUEST_REQUIRED. Highest ASIL C"; hunk mapped to BS-11 by symbol `CUTOFF_MV`; goal BS-5, hazard BS-3; tests BS-14, BS-15; D-1 high priority; Teamwork Graph evidence EV-DS-CELL-07 and EV-HIL-0412; 2148 ms |
| Run as agent: `safety_case_metrics` | project BS | requirements traced 85.7% (6/7), with a test 85.7% (6/7), untraced BS-13, unrated goals 0, high-priority conflicts 1 of 3 change requests (BS-17), incomplete walks 0 |
| Run as agent: `export_evidence` → `verify_evidence` | BS-17 | sealed package `sha256 81f98acb…`; verify: integrity intact, origin issued by Redline, audit chain intact, "Verdict: VERIFIED" |
| Teamwork Graph read-back (4.8) | BS-17 panel | "Evidence in Teamwork Graph": EV-DS-CELL-07, EV-HIL-0412 covering BS-11, BS-14, BS-15 |
| MCP enablement | Atlassian Administration → Connected apps → Redline (one installation for Jira + Confluence since 4.24.0) | "Expose tools to MCP-compatible apps": Enabled |
| Claude Code over MCP, live (20 Dec 2026, prod 4.24.0) | `sample-repo`, `/mcp` → redline authenticated; asked to raise the cutoff to 4.25 V | `check_patch` → BLOCK (CHANGE_REQUEST_REQUIRED); agent did not edit; `open_change_request` opened BS-22 with the diff (sha256 b3b27f9ec7d4) and impact report; BS-22 panel showed the proposed patch and the Block |
| Approve → APPROVED_PATCH, live | user marked D-1 and signed owner, safety engineer, safety manager on BS-22, then approved | panel: "Approved for exactly these lines"; agent `check_patch` with changeKey BS-22 → ALLOW · APPROVED_PATCH, applied unchanged; 4250u → 4251u copy → PATCH_MISMATCH, not applied; BS-22 firewall timeline: Block → Allow → Block |
| Rovo chat, live (single install) | Ask Rovo → Redline on BS-22: "why was it approved, what changed since", firewall log, export and verify | `explain_approval` named the assessment, patch hash and three sign-offs, and saw only assignee edits since; `agent_firewall_log` listed BLOCK, ALLOW (APPROVED_PATCH), BLOCK (PATCH_MISMATCH); `export_evidence` + `verify_evidence` → VERIFIED with the SHA-256 digest |
| Redline Reviewer, live (Worker 9818de4) | assigned BS-22 to Redline Reviewer | review comment posted within a minute: "approval needs 3 sign-offs in the Redline panel", the chain BS-11 → BS-3, D-1, tests BS-14/BS-15 |
| Evidence connector | Atlassian Administration → Connectors | "Redline safety evidence", 4 indexed objects; Rovo Search returns them |
| Structured decisions, policy line, traceability graph | BS-17 panel | D-1 high priority (verified before the 20 Dec UI pass, when the pill read "Conflict · high priority"), D-0 as history; "Sample project (demo) v2 · one person may hold several roles"; BS-3 → BS-5 → BS-7 → BS-9 → BS-11 → BS-14, BS-15 |
| Rovo `simulate_change` (4.12) | Rovo chat, Redline agent: "What if the charge cutoff on BS-17 stayed at 4.20 V?" | "This is a simulation for BS-17; no changes have been made in Jira." D-1 HIGH → LOW, ASIL C unchanged, sign-offs unchanged |
| Rovo `safety_case_metrics` (4.12) | "How healthy is the safety case in project BS?" | 85.7% goal traceability and testing, BS-13 orphan and unverified, 1 high-priority conflict (BS-17), demo policy noted. It also called the case "generally healthy"; the prompt now tells it not to grade (4.13) |
| Rovo skill + readiness | Rovo chat: "Is BS-17 ready for release?" | skill loaded, `validate_release_readiness` called; D-1, BS-14/BS-15 re-runs, missing sign-offs |

## Not verified yet

- **Separation of duties with three real people:** the demo site has one human account, so the strict default
  policy is verified by tests; the sample project runs the labelled demo policy.

Redline is a review aid. None of this is an ISO 26262 certification or tool qualification.
