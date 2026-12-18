# Redline — build brief (max plan)

> Know when a change crosses the line.

Redline is an Atlassian Forge app for **Codegeist 2026** (category: Apps for Specialized Industries).
It puts an automotive team's ISO 26262 safety case into the Teamwork Graph, so engineers, Rovo agents
and outside AI coding agents (via MCP) see what a change breaks — hazards, safety goals, tests, past
decisions, required sign-offs — before they make it.

- **Deadline:** submit by **Dec 22, 18:00 IST** (hard deadline Dec 23, 01:30 IST).
- **Builder:** solo, working long days. The plan targets **all three bonuses at full strength**, built in
  phases so the core is never at risk.
- **Full spec:** the "Redline — Codegeist 2026 project spec" doc. This file is the working source of truth.

## Bonus targets

| Bonus | What makes it strong | Phase |
|---|---|---|
| Atlassian MCP | Coding agent checks the safety case before editing and opens a change request instead of an unsafe edit | B |
| Teamwork Graph | The impact engine **walks the Teamwork Graph API** (graph-native), and a `graph:connector` ingests the code repo so files link to requirements | A spike → B |
| Best Agents | Rovo chat agent + 4 reusable actions **and** an assignable "Redline Reviewer" agent you assign a work item to | B (chat) → C (assignable) |

One submission wins at most one placement + one bonus. Strong in all three maximises the chance of that one bonus and strengthens the grand-prize story.

---

## Non-negotiable rules

1. **Verify before you write.** Check every module, manifest field and scope against developer.atlassian.com
   (the Forge MCP server at https://mcp.atlassian.com/v1/forge/mcp helps). Do not invent APIs. Spike first when unsure.
   Known facts (Dec 18):
   - Actions become MCP tools by being listed under `rovo:mcp` (one per app). External MCP clients are Preview;
     a site admin must enable them in Atlassian Administration.
   - `rovo:agentConnector` (assignable agents) requires a remote service implementing an A2A JSON-RPC server.
   - `graph:connector` ingests **external** data; connector objects may not be queryable back via the Graph API.
   - The Teamwork Graph API is Preview; access on the dev site must be proven by spike.
2. **The engine is deterministic.** The graph walk decides what is affected. Rovo, the remote agent and coding
   agents only explain or relay results. No LLM decides impact. The remote agent calls **no** LLM.
3. **Never auto-approve.** No agent, action, MCP tool or remote service records a sign-off.
4. **Never say "safe".** Outside the safety case = "not in the safety case".
5. **Works on a judge's fresh site.** Seeded by the in-app loader; only documented admin steps (MCP enable,
   connector connection) — each with screenshots in the README.
6. **Never break the last good build.** Work on branches; at the end of every day deploy the last fully working
   build to production and tag it (`day-1-good`, …). Phase C must be removable by deleting one module.

---

## Stack

Node 20+, TypeScript, Forge CLI, UI Kit (Custom UI + React only if UI Kit blocks the tree view),
`@forge/api` (`requestJira`, `requestConfluence`, Teamwork Graph API), `@forge/teamwork-graph` (connector SDK),
Forge storage, Jest. **Phase C only:** one Cloudflare Worker (free tier, does not sleep) as the A2A remote
service. No Forge LLM calls, no paid services, no ML models.

## Repo layout

```text
redline/
  manifest.yml
  resources/prompts/agent-prompt.txt
  skill.md                 // instructions for third-party agents using the MCP tools
  sample-repo/src/         // cutoff.c, supervisor.c, threshold.c, ui/theme.c (demo files)
  src/
    graph/twg.ts           // Teamwork Graph API reads (primary when available)
    graph/jira.ts          // Jira links + Confluence CQL reads (fallback, same interface)
    graph/connector.ts     // graph:connector ingesting the sample code repo
    engine/model.ts        // types: Node, Edge, Level, Asil, ImpactResult
    engine/walk.ts         // up, down, gaps, highest ASIL, cycle guard, 500-node cap
    engine/files.ts        // file path -> software requirements
    engine/decisions.ts    // decision pages linked to visited items
    engine/signoffs.ts     // approval matrix + sign-off storage
    agent/actions.ts       // 4 Rovo actions (also MCP tools)
    agent/review.ts        // Redline review flow (panel button, MCP, remote agent)
    agent/webtrigger.ts    // Phase C: secured web trigger the remote agent calls
    panel/                 // UI Kit components + resolvers
    seed/                  // sample BMS safety project loader
  remote-agent/            // Phase C: Cloudflare Worker, A2A JSON-RPC server
  test/walk.test.ts
```

---

## Data model (labels on plain Jira issues; default "Relates" links)

| Level | Node | Label | Extra |
|---|---|---|---|
| 0 | Hazard | `safety-hazard` | — |
| 1 | Safety goal | `safety-goal` | ASIL label `asil-a`..`asil-d` |
| 2 | Functional safety req. | `safety-fsr` | inherits ASIL |
| 3 | Technical safety req. | `safety-tsr` | inherits ASIL |
| 4 | Software / hardware req. | `safety-swreq` / `safety-hwreq` | `Files:` list in description |
| 5 | Test | `safety-test` | last result |
| — | Change request | `safety-change` | links to changed items |
| — | Decision | Confluence page labelled `safety-decision` | linked from / mentions issue keys |

Link direction is inferred from levels (lower level = upstream).

**Graph access layer.** `graph/twg.ts` and `graph/jira.ts` implement one interface
(`neighbours(key)`, `decisionsFor(keys)`, `owners(keys)`). The engine uses the Teamwork Graph API when the
spike proved it works, otherwise the Jira/Confluence implementation. Same results either way — the test suite
runs against both where possible. The connector separately ingests the code repo (external data), so files
and their links to requirements appear in Atlassian search and Rovo.

## Impact engine

Input: a change issue key **or** a file path. Output `ImpactResult`:

1. **Start set** — items linked from the change, or software reqs listing the file.
2. **Walk up** (BFS to lower levels) → safety goals, hazards, `highestAsil`.
3. **Walk down** (BFS to higher levels) → requirements below and all tests = `reverify`.
4. **Gaps** — start item with no path to a goal → `relevance: "unknown"`; requirement with no test →
   `unverified`; file in no requirement → `notInSafetyCase`.
5. **Decisions** — decision pages linked to any visited item (Rovo may label "may conflict"; shown as suggestion).
6. **Sign-offs** — approval matrix by `highestAsil`:
   QM → owner; A–B → owner + safety engineer; C–D → owner + safety engineer + safety manager (configurable).
7. **Record** — snapshot with timestamp in Forge storage + summary comment on the change.

Cycle guard via visited set; cap 500 nodes.

---

## Surfaces

**Jira issue panel** — impact tree, ASIL badge, decisions (quoted line + link), tests to re-run, gaps,
one sign-off button per required role, **Approve disabled until all signed** (missing names shown),
"Send to Redline review" button, "Load sample safety project" button, empty and error states.

**Redline review flow** (`agent/review.ts`) — run engine → comment with report, mentioning approvers →
publish Confluence report linked to the change → label `impact-review` (or transition if the status exists).
Triggered by: the panel button, the MCP tool `open_change_request`, and (Phase C) assignment to the remote agent.

**Rovo agent "Redline"** (`rovo:agent`) — chat. Actions (also listed under `rovo:mcp`):

| Action | Verb | Input |
|---|---|---|
| `analyze-impact` | GET | `issueKey` |
| `required-signoffs` | GET | `issueKey` |
| `find-safety-gaps` | GET | `projectKey` |
| `publish-impact-report` | CREATE | `issueKey` |

**MCP tools (`rovo:mcp`)**

| Tool | Input | Returns |
|---|---|---|
| `get_safety_context` | `filePath` | reqs, highest ASIL, tests, decisions, owners — or "not in the safety case" |
| `check_change` | `filePath`, `description` | above + decisions that may conflict + required sign-offs |
| `open_change_request` | `filePath`, `description` | creates a linked change request and runs the Redline review |

README: admin step to enable external MCP access (Atlassian Administration → Apps → Sites → Connected apps → Redline), with screenshots.
`skill.md`: "Before editing files under `src/`, call `check_change`. If it returns an ASIL, do not edit; call `open_change_request`."

**Phase C — assignable "Redline Reviewer"** (`rovo:agentConnector` + `remote-agent/` Worker)
- Start from Atlassian's Codegeist remote-agent starter app; follow "Integrate remote agents with Jira" (A2A 1.0).
- Flow: work item assigned to Redline Reviewer → Jira sends A2A JSON-RPC to the Worker → Worker calls
  `agent/webtrigger.ts` (shared secret, HTTPS) → review flow runs inside Forge → Worker replies with the summary.
- The Worker holds no data and calls no LLM. It only relays. All logic stays in Forge.
- Health check endpoint; uptime must hold through **Feb 3, 2027** (judging period).

---

## Sample data (loader creates all of this)

Hazards H-1 (overcharge → thermal runaway), H-2 (deep discharge). Goals SG-1 "Prevent cell overcharge"
(ASIL C), SG-2 "Prevent deep discharge" (ASIL B). FSR-1, FSR-2. TSR-1 "Cut off charging at 4.20 V ±10 mV
within 100 ms" (C), TSR-2 "SOC estimate every 10 ms with Kalman fallback" (B).
SW-1 cutoff logic → `src/charge/cutoff.c` (tests T-1, T-2); SW-2 SOC supervisor → `src/soc/supervisor.c`
(T-3); SW-3 balancing threshold → `src/balance/threshold.c` (**no goal — deliberate gap**).
CR-1 "Raise charge cutoff to 4.25 V" → TSR-1. CR-2 "Lower balancing threshold" → SW-3.
Decisions: D-1 (Mar 2026) "Cutoff stays at 4.20 V, keeping a 50 mV margin…" linked to TSR-1;
D-2 (May 2026) NN SOC estimator always with Kalman fallback, linked to TSR-2; D-3 unrelated (dashboard colours).
Decision pages are both **linked** from their issues (so the graph sees the relationship) and mention the keys.
All values labelled as invented sample data.

**Acceptance test (must pass):** CR-1 → ASIL C, goals {SG-1}, hazards {H-1}, reverify {T-1, T-2},
decisions {D-1}, sign-offs {owner, safety engineer, safety manager}. CR-2 → relevance unknown.
`src/ui/theme.c` → not in the safety case.

---

## Plan (IST)

| When | Work | Checkpoint |
|---|---|---|
| **Dec 18, now–13:00** | Forge setup, `forge site provision`, Hello issue panel deployed | Panel visible |
| **Dec 18, 13:00–19:00** | Spike 1 (2 h): `rovo:mcp` hello tool from Claude Code. Spike 2 (2 h): Teamwork Graph API returns an issue's linked issues and pages. Spike 3 (2 h): `graph:connector` ingests one file object | Go/fallback written for each |
| **Dec 18, 19:00–late** | Seed loader + sample repo; engine model + walk skeleton | Loader seeds a clean project |
| **Dec 19** | Engine complete on the graph interface (TWG + Jira impls), tests + random-safety-case generator + CI; panel + gate + review button + all states; record a 60-s clip and send it to 5–10 safety engineers | **A: core done** — acceptance test green, invariant tests green, gate works, deployed + tagged |
| **Dec 20** | Rovo agent + 4 actions + prompt; review flow + Confluence report; MCP 3 tools + `skill.md`; connector ingest of the repo | **B: demo moments 1–5 work**, deployed + tagged |
| **Dec 20 night – Dec 21 14:00** | Phase C: agentConnector + Worker from the starter app; webtrigger; end-to-end assign → report | **C: assign works on clean site** — else delete the module and redeploy tag B |
| **Dec 21, 14:00–late** | Production deploy, install link, clean-site run of everything, fresh Claude Code MCP setup from README, onboarding + dark-mode pass, hallway test, README with screenshots; write and rehearse the video script | Every "Judging bar" item ticked; a stranger can run the demo |
| **Dec 22** | Video (<5 min) by 14:00; Devpost text + 3 bonus write-ups; submit by 18:00 | Submitted |

Sleep at least 5 hours a night. Bugs written at 4 a.m. cost more hours than they save.

## Fallbacks

| If this fails | Do this | Bonus effect |
|---|---|---|
| Teamwork Graph API not available on the dev site | Engine runs on the Jira/Confluence implementation | TWG drops to moderate (connector only) |
| `graph:connector` won't ingest or needs unavailable setup | Drop the connector | TWG relies on API reads only; if both fail, drop the bonus |
| `rovo:mcp` not callable from Claude Code | Demo moment 1 in Rovo chat with the same actions | MCP bonus dropped |
| Phase C not working by Dec 21 14:00 | Delete the agentConnector module, redeploy tag B | Agents stays moderate |
| Workflow has no "Impact review" status | Label `impact-review` | None |

**Minimum shippable version:** engine + panel gate + review button + Rovo agent + loader. Protect this first.

## Judging bar — every criterion is 20%; each must be "excellent", checked on Dec 21

**Technological implementation** — *genuine, non-trivial, not one hardcoded path*
- Nothing keyed to sample issue keys or titles: the engine works on **any** labelled issues. Prove it: a second
  generator (`seed --random 60`) builds a random 60-item safety case; tests assert invariants on it
  (every reverify test is below a start item; highest ASIL = max over reached goals; no cycles explode).
- Judge-editable: add a link, remove a test, relabel an ASIL → panel result changes on refresh. Show this in the video.
- Real error handling: missing permissions, empty project, 500-node cap hit, Graph API down → clear message, no crash.
- Engine test coverage ≥ 85%; CI on GitHub Actions (lint, typecheck, tests) with a green badge in the README.

**Design** — *complete, coherent product, not a proof of concept*
- Atlassian Design System components and tokens only (UI Kit); light and dark mode both checked.
- First-run onboarding in the panel: 3 steps (load sample → open CR-1 → send to review), dismissible.
- Every state designed: loading, empty, error, not-in-safety-case, gap found, all signed.
- One vocabulary everywhere (panel, comments, Confluence report, agent answers, MCP output): same ASIL badge,
  same section order (Affected → Decisions → Tests → Sign-offs → Gaps).
- Confluence report is a clean, printable audit record with a header table and timestamps.
- 30-minute hallway test on Dec 21: someone who never saw it completes the demo without help; fix every stumble.

**Potential impact** — *credible, specific case for a real audience*
- Name the audience precisely: functional-safety engineers and safety managers at OEMs, tier-1s, EV/BMS makers.
- Anchor the need in the standard: ISO 26262 Part 8 change management requires impact analysis before approval.
- Quantify honestly: count the manual steps for CR-1 (links followed, pages searched, people asked) vs. Redline's
  one click — measured on the sample, stated as such. No invented industry statistics.
- **Get real validation:** by Dec 20, message 5–10 functional-safety engineers (LinkedIn, r/embedded,
  safety forums) with a 60-second clip; quote any genuine reply (with permission) on Devpost. One real
  practitioner quote beats any claim.
- Show the AI-agent risk is real and current: coding agents now edit production code; Redline is the guard.

**Innovation** — *creative, novel, different from existing concepts*
- Lead with what no Marketplace app does: **a safety-case guard for AI coding agents over MCP** —
  the agent stops itself and opens a change request.
- Second: decision-aware impact (past Confluence decisions surfaced as possible conflicts), not just link lists.
- Third: the graph-native engine — the Teamwork Graph as the safety memory for people and agents alike.
- State the contrast in one line on Devpost: existing tools give traceability matrices; Redline gives a gate.

**Presentation** — *clear end-to-end video; problem, audience, why it matters*
- First 20 seconds = the problem and who has it, no logos, no setup.
- One story, no feature tour: the 4.25 V cutoff change from Claude Code → Jira review → blocked approval → signed.
- 1080p screen recording, zoomed to 125–150%, cursor highlighted, captions burned in, clean voice track, ≤ 4:30.
- Architecture shown once, 10 seconds, the diagram from the spec.
- Devpost page: hero GIF of demo moment 1, 3-sentence pitch, "Try it in 5 minutes" judge steps, bonus write-ups,
  honest limitations section.
- Script written and rehearsed **before** recording on Dec 22; record in segments; re-record any segment with a stumble.

## Demo moments (build toward these)

1. Claude Code asked to set cutoff to 4.25 V in `cutoff.c` → `check_change` → ASIL C, D-1, T-1/T-2 → opens a change request instead of editing.
2. The change request appears in Jira with the Redline review already run → report, mentions, Confluence page, `impact-review`.
3. (Phase C) A second change is **assigned to Redline Reviewer** like a colleague → it posts the review.
4. Panel: D-1 quoted, Approve disabled → sign each role → Approve enables.
5. CR-2 → "SW-3 has no path to any safety goal — manual review required."
6. Atlassian search for `cutoff.c` → the file appears with its link to SW-1 (connector).
