# Final verification

What was actually run, where, and what it returned. Nothing here is inferred from a manifest entry.
Site: the Forge demo site `one-atlas-v1t1p.atlassian.net` (one production install of Redline, connected to
Jira and Confluence). Sample project `BS`, invented data. Latest update: 22 Dec 2026.

## Local checks (21 Dec 2026)

| Check | Command | Result |
| --- | --- | --- |
| Unit, integration, invariant and case-study tests | `npx jest --ci --runInBand --coverage` | 24 suites, 399 passed; 93.17% statements, 82.11% branches over every `src` file the tests load. `src/index.ts` and `src/atlassian.ts` (Forge wiring) are not loaded by the tests |
| Type check (backend) | `npx tsc --noEmit -p .` | clean |
| Type check (panel) | `npx tsc --noEmit -p static/panel` | clean |
| Panel build | `npm --prefix static/panel run build` | built |
| Oracle evidence | `npm run evidence` | 450 of 450 reviews match the independent oracle; 14 of 14 single-link breaks (EVIDENCE.md) |
| Mutation testing | `node scripts/mutate.mjs` | **32 of 32** killed, each by a named failing test (MUTATION.md). Earlier runs found real gaps: removed lines and an invalid ASIL decomposition (20 Dec), and wrong hunk line counts (21 Dec); each got a test |
| Claude Code guard hook | `test/guard.test.ts` runs the hook as Claude Code would | 59 cases pass: writes to traced files denied, reads allowed, unclear commands and edits to the hook or trace map ask a person |
| Recall data | `GET https://api.nhtsa.gov/recalls/campaignNumber?campaignNumber=23V040000` | 2021 VW ID.4, 20,904 units, BMS/BECM software, loss of drive power, dealer software update (CASE_STUDY_23V040.md) |
| Panel UI | Playwright on the dev server: 17 states at 1440×900 and 390×844 light, 3 states dark | no horizontal overflow, no page errors; accepting a re-run, saving test sources and group search work against mock data |

## Deployed

| What | Version | How |
| --- | --- | --- |
| Forge app, production | **4.30.0** (22 Dec), which says how to fix it when Confluence isn't connected; before it 4.29.0 (21 Dec, one sentence on the settings page), 4.28.0 (21 Dec, faster sample load), 4.27.0 (21 Dec, wording of one Rovo skill), 4.26.0 (21 Dec), 4.25.0 (21 Dec) and 4.24.0 (20 Dec) | `forge deploy -e production` |
| Redline Reviewer Worker (Cloudflare) | git cfd34ff (21 Dec) | `wrangler deploy`; `GET /health` returns the deployed commit |

`forge eligibility -e production` reports the app is not eligible for the Runs on Atlassian program: "App is using
remote services" and "App is egressing data" (the Redline Reviewer Worker, and fetching CI/ALM and evidence files).

## Verified live, version 4.30.0 (22 Dec 2026), on a new site

A new Jira + Confluence site, Redline installed from the INSTALL.md link.

| Feature | What it showed |
| --- | --- |
| Install with Jira only (Confluence left unticked) | Load the sample stopped with: "Redline can't reach Confluence (403). If Confluence isn't connected to Redline, open the install link again, tick Confluence and install." No work items were created |
| Following that message | Install link opened again, Confluence ticked: it joined the same installation; the sample then loaded 16 work items and the decision pages |
| Review on KAN-18 | ASIL C, Blocked, D-1 high priority, 2 tests (KAN-17 stale), 0 of 3 sign-offs, Approve locked |
| What if | cutoff dragged to 4.195 V: "Decision D-1: high → low priority", ASIL C unchanged |
| Send to Redline review | comment, `impact-review` label and Confluence impact report |
| Run as agent, preset | Block, CHANGE_REQUEST_REQUIRED, highest ASIL C, 2289 ms |
| Sign-off and approval, by the site owner in the panel | "Approved by Madhavan in Redline after 3 sign-offs."; report updated to version 2, Approved |
| Redline Rovo agent, on the demo site (Rovo is not active on the new site) | "Is BS-17 ready for release?": BLOCKED, with the missing sign-offs, D-1 and the stale test |
| Production logs, last hour | one error: the intended Jira-only test above |

## Verified live, version 4.28.0 (21 Dec 2026), on a second site

| Feature | What it showed |
| --- | --- |
| First-time install | Redline was uninstalled from the site, then installed again from the INSTALL.md link with Confluence ticked: a new installation for Jira and Confluence. Confluence is unticked by default; the install guide now says so |
| Welcome panel on the new installation | "Load the sample safety project" worked; Send to Redline review posted its comment and report link; Approve stayed locked |
| What if on RS-16 | cutoff dragged to 4.165 V: "Decision D-1: high → low priority", ASIL C unchanged |
| Run as agent, preset | REQUIRE_HUMAN_REVIEW, not BLOCK, because this site also holds an older sample in project KAN that names the same file. See the known limit below |
| Settings page | said "nobody can sign" for a sample project where the loader can; the sentence is corrected in 4.29.0 and checked live |
| Sample load in a new, empty project | 16 work items, 13 links and the decision pages in under 11 s (about 21 s on 4.27.0, close to Forge's 25 s limit) |
| Sample change RS-16 | ASIL C, Blocked, D-1 high priority, one test out of date, demo policy |
| Loading again after the sample project was deleted | the panel offers the load again, and it works |

## Agent loop on 4.27.0, demo site (21 Dec 2026)

A real Claude Code session asked for the 4.25 V edit. `check_patch` returned BLOCK, CHANGE_REQUEST_REQUIRED; it opened
**BS-23** with the diff (`sha256 e59ab850…`) and did not edit the file. BS-23's panel shows the diff, the Block entries and
every blocker. The user then marked D-1, accepted the re-run of BS-15, signed all three roles and approved.

**On 4.28.0, after that approval:** Claude Code called `check_patch` with changeKey BS-23. The exact diff returned ALLOW,
APPROVED_PATCH; the same diff with 4250u changed to 4251u returned BLOCK, PATCH_MISMATCH. Rovo, asked before the approval
whether BS-23 was ready, gave the panel's assessment (06bc0f830d52e583) and the same blockers. Redline Reviewer, assigned
BS-17, posted its review and its session ended "Finished".

**Found and fixed here:** in that session the guard hook could not start, because Claude Code found no Git Bash and the
hook relied on a shell to expand its path. It failed safe (every shell command was blocked). It now starts without a shell;
a second real session could read the traced file and was refused the edit, with the instructions.

## Verified on the live site, version 4.27.0 (21 Dec 2026)

| Feature | What it showed |
| --- | --- |
| BS-17 panel | ASIL C, Blocked, "1 not current"; BS-14 "Passed", BS-15 "Out of date" |
| Redline settings, test results | on a second site: saved a JUnit source (policy version 3 → 4), reloaded the page and it was still there, then removed it (version 5) |

## Verified on the live site, version 4.26.0 (21 Dec 2026)

| Feature | What it showed |
| --- | --- |
| BS-17 panel | the trace graph now shows the state the gate uses: BS-14 "Passed", BS-15 "Out of date"; gate "1 not current" |
| Rovo chat, Redline agent | "Is BS-17 ready for release? List what blocks approval." → BLOCKED, assessment 6e67f9b0486f78ec (the panel's id); blockers: three sign-offs, D-1 not reviewed, BS-15 has no result that counts; "Before Release": a fresh result for BS-15 |
| Redline Reviewer (Worker cfd34ff) | assigned BS-17: review comment posted within a minute, and the Jira session shows "Finished" |
| Redline Reviewer in Rovo chat | "What does BS-17 affect?" → answered with the review summary |

**Found and fixed here:** until 21 Dec the Reviewer posted its comment, but its chat session ended in "Something went
wrong". It answered with an A2A task that was already completed, which Rovo rejects. It now answers with an A2A
message (`src/remote/a2a.ts`, with a test).

## Verified on the live site, version 4.25.0 (21 Dec 2026)

| Feature | What it showed |
| --- | --- |
| BS-17 panel | ASIL C, Blocked; Test evidence "1 not current"; BS-14 passed, BS-15 stale with **Accept: re-run before release**; both Teamwork Graph records; policy "Sample project (demo) v3" |
| BS-22 panel | the approval given on 4.24.0 no longer counts: Blocked, 0 of 3 sign-offs; the firewall history is kept |
| Run as agent, preset | BLOCK, CHANGE_REQUEST_REQUIRED, ASIL C; the sample map's SW-1 resolved to BS-11; test states and evidence listed; 2871 ms |

## Verified on the live site, version 4.24.0 and earlier (19 and 20 Dec 2026)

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

- **A site that never had Redline at all.** The first-time install above was on a site it had been removed from, whose
  Redline Confluence space already existed, so creating that space was not exercised on this version.
- **Separation of duties with three real people:** the demo site has one human account, so the strict default
  policy is verified by tests; the sample project runs the labelled demo policy.

## Known limits

When one diff matches work items in two projects, `check_patch` uses the first project's policy and test sources to
describe the tests, so a test can read "passed" there and "stale" in its own panel. The diff is still not allowed: only an
approved change request gives ALLOW, and approval uses the policy of the change's own project.

Marking a decision (Confirm conflict / Not a conflict) has no role check: anyone who can open the work item can mark it.
Each mark records who made it and when, and approval still needs every required sign-off.

Redline is a review aid. None of this is an ISO 26262 certification or tool qualification.
