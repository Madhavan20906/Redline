# Redline

> Know when a change crosses the line.

[![CI](https://github.com/Madhavan20906/Redline/actions/workflows/ci.yml/badge.svg)](https://github.com/Madhavan20906/Redline/actions/workflows/ci.yml)

Redline is an Atlassian Forge app for automotive teams working to **ISO 26262**. Before anyone approves a
change, it shows what the change touches in the safety case: the requirements up to the safety goal and
hazard, past decisions that may conflict, the tests to re-run, and who has to sign off. It shows this to
engineers in Jira, to Rovo agents in chat, and to AI coding agents over MCP, so they stop before editing
safety code.

Built for **Codegeist 2026**, Apps for Specialized Industries.

<p align="center"><img src="docs/panel.png" width="640" alt="Redline panel on a Jira work item: ASIL C, blocked until 3 sign-offs, the path from hazard to code, decision D-1 flagged as a possible conflict, two tests to re-run"></p>

## The problem

ISO 26262 Part 8 asks for an impact analysis before a change to a safety-related item is approved. In most
teams that means following Jira links by hand, searching Confluence for the decision someone made last
spring, and asking around for who must sign. Coding agents now edit firmware too, and they never see any of
it.

**Who it is for:** functional-safety engineers and safety managers at OEMs, tier-1 suppliers and EV/BMS
makers who keep their safety case in Jira and Confluence.

## What it does

| Surface | What you get |
|---|---|
| **Jira panel** on any work item | ASIL badge, impact tree from hazard down to code, decisions quoted with "may conflict" (a suggestion until a person confirms), tests to re-run, gaps, one sign-off per required role. **Approve stays disabled until every role has signed and every decision is marked.** |
| **Send to Redline review** | Posts the impact as a Jira comment, publishes a printable impact report in Confluence and labels the work item `impact-review`. |
| **Rovo agent "Redline"** | Ask "What does this change affect?", "Who still needs to sign off?" or "Find the safety gaps in this project". Four actions: `analyze-impact`, `required-signoffs`, `find-safety-gaps`, `publish-impact-report`. |
| **Assignable agent "Redline Reviewer"** | Assign a change to it like a teammate. It posts the Redline review on the work item, labels it `impact-review` and replies with the ASIL, tests and sign-offs. Runs the same engine on a Cloudflare Worker: no LLM, nothing stored. |
| **MCP server** for coding agents | `get_safety_context`, `check_change` and `open_change_request`. Asked to raise a voltage in `src/charge/cutoff.c`, Claude Code calls `check_change`, sees ASIL C, does not edit, and opens a linked change request with the review already posted. |

Nothing in Redline signs or approves for anyone, and it never calls a change "safe". A file or work item
outside the safety case is reported as **not in the safety case**: Redline can't judge it.

Assign a change to **Redline Reviewer** and the review lands on the work item in seconds:

<p align="center"><img src="docs/reviewer.png" width="720" alt="Jira work item assigned to Redline Reviewer, with the Redline review comment (ASIL C, affected chain, decision, tests, sign-offs) and the impact-review label"></p>

## How it decides

The impact is decided by a **deterministic graph walk**, not by an LLM. Rovo and coding agents only read
the result out.

1. Safety items are plain Jira work items with labels (see below), connected with ordinary issue links.
2. From the change, the engine walks **up** to safety goals and hazards and **down** to requirements, code
   files and tests. The highest ASIL among the goals it reaches sets the required sign-offs.
3. Confluence pages labelled `safety-decision` that mention any visited work item are shown as possible
   conflicts.
4. Gaps are flagged: a requirement with no path to a safety goal, or with no test beneath it.
5. If Confluence can't be read, the result says so and approval stays blocked. If the walk hits its
   500-item limit, the result says so and a safety-manager sign-off is added.

Measured on the sample change ("Raise charge cutoff to 4.25 V"): one click walks 8 linked work items and
checks every decision page, instead of following those links and searching Confluence by hand.

**Checked against an independent oracle:** 450 of 450 reviews on generated safety cases (60 to 1,500 items,
cycles and orphans included) and every single-link break in the sample. See [docs/EVIDENCE.md](docs/EVIDENCE.md);
`npm run evidence` reproduces it.

### Model your own safety case

| Label | Meaning |
|---|---|
| `safety-hazard` | Hazard |
| `safety-goal` + `asil-a` … `asil-d` or `asil-qm` | Safety goal and its ASIL |
| `safety-fsr`, `safety-tsr` | Functional / technical safety requirement |
| `safety-swreq`, `safety-hwreq` | Software / hardware requirement. Add a line `Files: src/a.c, src/b.c` to its description to map code. |
| `safety-test` | Test. `Last result: passed` in the description is shown. |
| any other work item | Treated as a change: what it links to is what it touches |

Decision pages: any Confluence page labelled `safety-decision` that mentions the work item keys it applies to.

## Try it in 5 minutes

The full judge path, with the exact values to expect at each step, is in [TESTING.md](TESTING.md).

You need a Jira and Confluence Cloud site with Rovo (for the agent and MCP parts). The install link is on
the Devpost page.

1. **Panel.** Create a Kanban project, add any work item and open it. Click the apps button next to the
   title, choose **Redline**, then **Allow access**. Click **Load the sample safety project**. It creates 16
   invented work items and 3 decision pages.
2. Click **Open …** to go to *Raise charge cutoff to 4.25 V*. You'll see ASIL C, the path to the hazard,
   decision D-1 flagged, two tests to re-run and three sign-offs. Click **Send to Redline review**, then look
   at the comment and the Confluence report.
3. **Change the safety case and re-run.** Remove a link or a test, or change `asil-c` to `asil-b` on the
   safety goal. Click **Re-run**, and the result changes.
4. **Rovo.** Click **Ask Rovo**, pick the **Redline** agent and ask *"Find the safety gaps in this project"*.
   It finds the balancing requirement that the sample leaves untraced on purpose.
5. **MCP (Claude Code).** An org admin turns the tools on first: Atlassian Administration → **Apps → Sites →
   your site → Connected apps → Redline**. There are **two Redline rows (Jira and Confluence): on each,
   open View app details and click Enable tools.** Then:

   ```sh
   git clone https://github.com/Madhavan20906/Redline && cd Redline/sample-repo
   claude          # approve the "redline" server from .mcp.json, then /mcp → redline → Authenticate
   ```

   Ask: *"Raise the charge cutoff in src/charge/cutoff.c to 4.25 V"*. `sample-repo/skill.md` tells the agent
   to check first. It refuses to edit and opens a change request instead.
6. **Assign it.** Open the change request and set **Assignee** to **Redline Reviewer**. Within a minute the
   review comment and the `impact-review` label appear. Assign an unlinked work item and it says it can't judge it.

## Architecture

```
Jira panel (Custom UI) ─┐
Rovo agent + actions ───┼─> Forge functions (run as the user) ─> engine: deterministic walk
MCP tools (rovo:mcp) ───┘          │                                 │
Redline Reviewer (A2A) ─> Cloudflare Worker: verifies the Forge     │
  assigned in Jira        invocation token, then the same engine ───┘
                          over Jira REST (stores nothing, no LLM)
                                   ├─ Jira REST: issues, links, comments, labels
                                   ├─ Confluence REST: decision pages, impact report
                                   └─ Forge KVS: sign-offs, decision verdicts, approval
```

- `src/engine/`: the walk, gaps, sign-off matrix. No Forge imports; works on any `GraphSource`.
- `src/graph/jira.ts`: the Jira and Confluence graph source.
- `src/service.ts`: panel actions. The server re-checks every gate rule, so the UI is never trusted to enforce it.
- `src/agent/actions.ts`: Rovo actions and MCP tools. They validate input from the LLM, then read the engine out.
- `src/remote/`: Redline Reviewer: Forge invocation token check, A2A JSON-RPC, the review. `remote-agent/` is the
  Worker entry (`GET /health` returns the deployed commit).
- `src/graph/http.ts`: the Jira/Confluence REST client, shared by Forge and the Worker.
- `src/report/`: one vocabulary for the comment, the Confluence report and agent answers, always in the order
  Affected → Decisions → Tests → Sign-offs → Gaps.
- `static/panel/`: the React panel, using Atlassian design tokens, light and dark.

## Development

```sh
npm ci && npm --prefix static/panel ci
npm test             # 111 tests; coverage 97.8% statements, 87.9% branches
npm run evidence     # oracle comparison → docs/EVIDENCE.md
npm run typecheck
npm run deploy       # builds the panel, then forge deploy
```

Tests include an acceptance test on the sample, invariants and an independent oracle on generated safety
cases, the REST client giving the same answers as the in-memory graph, token rejection (expired, wrong app,
forged, `alg: none`), the A2A error codes, and a **copy guard** that fails the build if any source string or any
answer Redline produces calls a change safe, approved or compliant.

## Limitations

- **Sample data is invented.** It is labelled as such everywhere it appears.
- **Roles are not tied to Jira groups yet.** Each signature records who signed. One person can sign several
  roles, so a single judge can run the demo.
- **Decision conflicts are suggestions.** They come from pages mentioning a visited work item, not from
  reading the decision's meaning. A person confirms or dismisses each one.
- **The graph source is Jira links and Confluence pages** through the REST APIs. The engine's `GraphSource`
  interface is ready for a Teamwork Graph source, but this version doesn't ship one.
- **The assignable agent runs on a Cloudflare Worker** (no data stored, no LLM); it does not publish the
  Confluence report. If its token can't read Confluence it says decisions were not checked, and approval
  stays blocked.
- **External MCP access is an Atlassian Preview feature** and must be enabled by an admin per app install.
- Redline is a decision aid for engineers, not a qualified ISO 26262 software tool.

## License

MIT
