# Redline

> Know when a change crosses the line.

[![CI](https://github.com/Madhavan20906/Redline/actions/workflows/ci.yml/badge.svg)](https://github.com/Madhavan20906/Redline/actions/workflows/ci.yml)

Redline is an Atlassian Forge app for automotive teams working to **ISO 26262**. Before anyone approves a
change, it works out what the change touches in the safety case: the requirements up to the safety goal and
hazard, past decisions it may break, the tests to re-run, the evidence on record, and who has to sign. It
gives the same answer to engineers in Jira, to the Rovo agent, to an agent you assign work to, and to AI
coding agents over MCP, which it stops before they edit safety code.

Built for **Codegeist 2026**, Apps for Specialized Industries.

<p align="center"><img src="docs/panel.png" width="640" alt="Redline panel on a Jira work item: ASIL C, blocked until 3 sign-offs, the path from hazard to code, decision D-1 flagged as a conflict, two tests to re-run"></p>

## The problem

ISO 26262 Part 8 asks for an impact analysis before a change to a safety-related item is approved. In most
teams that means following Jira links by hand, searching Confluence for the decision someone made last
spring, and asking around for who must sign. Coding agents now edit firmware too, and they see none of it.

**Who it is for:** functional-safety engineers and safety managers at OEMs, tier-1 suppliers and EV/BMS makers
who keep their safety case in Jira and Confluence.

## What it does

| Surface | What you get |
|---|---|
| **Jira panel** on any work item | ASIL badge, a traceability graph and tree from hazard down to code, decisions with a conflict priority (HIGH when a structured limit is broken, a suggestion until a person confirms), tests to re-run with their latest CI/ALM result, evidence read back from the Teamwork Graph, gaps, one sign-off per required role, and **What if**: try an edit on a copy of the safety case before making it. **Approve stays disabled** until every role has signed, every decision is marked, no affected requirement is untested and no test result is failed or unreadable. |
| **Send to Redline review** | Posts the impact as a Jira comment, publishes an impact report in Confluence and labels the work item `impact-review`. |
| **Rovo agent "Redline"** | 14 actions and 3 skills: impact, sign-offs, project gaps, release readiness, decision conflicts, traceability chain, policy, what-if simulation, "why was this approved and what changed since", safety-case health, the agent firewall log, and evidence export/verify. |
| **Assignable agent "Redline Reviewer"** | Assign a change to it like a teammate. It posts the Redline review, labels the work item and replies with the ASIL, tests and sign-offs. Same engine on a Cloudflare Worker: no LLM, nothing stored. |
| **MCP server** for coding agents | 18 tools. `check_patch` takes the agent's actual diff and maps every hunk to a requirement; `open_change_request` attaches the diff to a change request people sign; after approval `check_patch` with `changeKey` returns `APPROVED_PATCH` only for that exact diff. |
| **Agent firewall** | Every agent check is recorded as `ALLOW`, `BLOCK`, `REQUIRE_HUMAN_REVIEW` or `NOT_JUDGED` (`agent_firewall_log`). `sample-repo/.claude/` adds a Claude Code hook that denies direct edits to traced files. |
| **Evidence connector** | A `graph:connector` ingests an external evidence register (HIL runs, datasheets, reviews) into the Teamwork Graph, linked to the requirements whose code it covers. Reviews read it back. |
| **Evidence export** | `export_evidence` seals the whole review (impact, sign-offs, approval, hash-chained audit trail) as JSON with a SHA-256 digest. `node scripts/verify-evidence.mjs file.json` checks it offline, with no Redline code. |
| **Redline settings** (Jira admin) | Map Jira groups to sign-off roles, a setup checklist, and **Run as agent**: run any of the read-only agent tools and see exactly what a coding agent receives. |

Nothing in Redline signs or approves for anyone, and it never calls a change "safe". A file or work item outside
the safety case is reported as **not in the safety case**: Redline can't judge it.

<p align="center"><img src="docs/reviewer.png" width="720" alt="Jira work item assigned to Redline Reviewer, with the Redline review comment (ASIL C, affected chain, decision, tests, sign-offs) and the impact-review label"></p>

## How it decides

The impact is decided by a **deterministic graph walk**, not by an LLM. Rovo and coding agents only read the
result out; no model output can raise or lower the gate.

1. Safety items are Jira work items with a typed `redline.safety` property (kind, ASIL, decomposition), or with
   labels for older items, connected by ordinary issue links.
2. From the change, the engine walks **up** to safety goals and hazards and **down** to requirements, code files
   and tests. The highest ASIL reached sets the required sign-offs under the project's policy.
3. Confluence pages labelled `safety-decision` that mention a visited work item are checked. A page with a
   structured record (parameter, limit, unit) is compared with the change's stated value.
4. Tests are matched with external results (JUnit XML from CI, an ALM export) and their age.
5. Gaps are flagged: a requirement with no path to a safety goal or no test beneath it, an unrated goal, an
   invalid ASIL decomposition, contradictory data.
6. Every review gets an **assessment id** over everything that decided it (inputs, policy, roles, evidence,
   attached patch). Signatures and approval are bound to that id: if anything changes, they stop counting.
7. Fail closed: unreadable Confluence or evidence blocks approval; a walk cut short at 500 items says so and
   adds a safety-manager sign-off.

**How I check it.** 265 Jest tests (95.6% statements, 84.3% branches), and:

- **Independent oracle:** 450 of 450 reviews on generated safety cases (60 to 1,500 items, cycles and orphans)
  and every single-link break in the sample match a separately written implementation. Engine time is about
  0.2 ms per review in memory.
- **Invariants under adversarial input:** 40 graphs with cycles, self-links, dangling links, unrated goals and
  contradictory data. Each review must terminate, report broken traceability, block on missing tests, unknown
  ASIL, bad data or unreadable Confluence, and replay to the same assessment id. The what-if simulator must
  equal analysing an independently edited copy of the graph.
- **Mutation testing:** `node scripts/mutate.mjs` injects 24 deliberate bugs into the safety logic. The suite
  catches all 24.

Details: [docs/EVIDENCE.md](docs/EVIDENCE.md), [docs/MUTATION.md](docs/MUTATION.md).

## The coding-agent loop

```
agent: check_patch(diff)          → Firewall: BLOCK. CHANGE_REQUEST_REQUIRED. ASIL C, D-1 conflict, 3 sign-offs
agent: open_change_request(diff)  → new change request, linked to the requirement, review posted, diff attached
people: sign and approve in Jira  → approval bound to that diff's SHA-256 and that assessment
agent: check_patch(diff, BS-20)   → Firewall: ALLOW. APPROVED_PATCH   (any other diff: PATCH_MISMATCH)
```

**The boundary, stated plainly.** Redline enforces this where it is in the path: the agent's tools and the
Claude Code hook in this repo. It does not stop a person or a tool that bypasses both. For that, protect the
branch (required review, CODEOWNERS) and run `check_patch` in CI.

## A real recall, labelled

[docs/CASE_STUDY_23V040.md](docs/CASE_STUDY_23V040.md) takes NHTSA recall 23V040 (2021 VW ID.4, 20,904
vehicles: BMS software could restart the HV battery controller and cause a loss of drive power; the remedy was
a software update) and runs the real engine on an illustrative safety graph around it. Each statement is marked
verified (from NHTSA), assumption, illustrative or hypothetical. It does not claim Redline would have
prevented the recall.

## Try it

The full judge path, with the exact values to expect at each step, is in [TESTING.md](TESTING.md).

1. Install Redline in Jira, then connect it to Confluence (one installation for both; install link on the Devpost page). Open any work item → apps button →
   **Redline** → **Allow access** → **Load the sample safety project** (16 invented work items, 3 decision pages).
2. Open *Raise charge cutoff to 4.25 V*. The verdict strip reads **Blocked**, ASIL C, with a gate meter of four
   conditions running up to the red line. The graph replays the walk from the change up to the hazard (**Replay
   walk** to see it again; select a node to focus its chain). D-1's card shows 4.25 V past its 4.2 V line.
3. Open **What if** and drag the slider back under the red line: the engine re-walks a copy and D-1 drops from
   high to low priority. Nothing is written to Jira. Try the chips too (*Remove T-1*, *Cut … from …*) to see
   items drop out on the graph.
4. Mark D-1 and sign each role: the meter fills and the lock opens only when the server gate allows it.
5. **Ask Rovo** → Redline → *"Is this ready for release?"* or *"What changed since it was approved?"*
6. Assign the change to **Redline Reviewer**: the review lands on it within a minute.
7. Jira settings → Apps → **Redline settings** → **Run as agent** → **Run the preset**: the sample coding agent's
   cutoff diff goes to `check_patch` and comes back **Block**, with the exact MCP response below it.
8. **MCP (Claude Code).** An org admin enables "Expose tools to MCP-compatible apps" on the Redline app
   (Atlassian Administration → Apps → Connected apps). Then:

   ```sh
   git clone https://github.com/Madhavan20906/Redline && cd Redline/sample-repo
   claude          # approve the "redline" server from .mcp.json, then /mcp → redline → Authenticate
   ```

   Ask *"Raise the charge cutoff in src/charge/cutoff.c to 4.25 V"*. The agent checks the diff, does not edit,
   and opens a change request with the diff attached.

<p align="center">
  <img src="docs/whatif.png" width="420" alt="What if: the charge cutoff slider moved to 4.19 V, under D-1's 4.2 V red line; the engine reports D-1 drops from high to low priority. Nothing is written to Jira.">
  <img src="docs/patch.png" width="420" alt="Proposed patch approved for exactly one diff, sha256 3f9a1c0be27d: CUTOFF_MV 4200u to 4250u in src/charge/cutoff.c, tagged SW-1 and ASIL C.">
</p>

## Already on Polarion, codeBeamer or Jama?

Redline doesn't ask you to move the safety case. The bridge is the evidence layer: an ALM export
(`redline-alm/1` JSON, produced by any export script) and the Teamwork Graph evidence connector bring
results and records in from where they live, and the review reads them alongside Jira. The change gate (the
diff, the impact, the sign-offs) sits where engineers and coding agents already work. A native ReqIF import
is not built yet.

## Architecture

```
Jira panel + admin (Custom UI) ─┐
Rovo agent, actions, skills ────┼─> Forge functions (run as the user) ─> engine: deterministic walk
MCP tools (rovo:mcp) ───────────┘          │                                 │
Redline Reviewer (A2A) ─> Cloudflare Worker: verifies the Forge        │
                          invocation token, same engine over REST ─────┘
                                   ├─ Jira REST: issues, links, properties, comments, changelog
                                   ├─ Confluence REST: decision pages, impact report
                                   ├─ CI / ALM files (policy sources): test results
                                   ├─ Teamwork Graph: evidence connector, read back per review
                                   └─ Forge KVS: sign-offs, verdicts, approval, chained audit, firewall log
```

- `src/engine/`: walk, gaps, schema, policy, decisions and conflicts, evidence, patch mapping and binding,
  assessment id, simulation, metrics, provenance. No Forge imports.
- `src/service.ts`: panel actions. The server re-checks every gate rule; the UI is never trusted.
- `src/agent/`: Rovo actions and MCP tools. Inputs from the LLM are validated, then the engine is read out.
- `src/connector/`: the Teamwork Graph connector and read-back.
- `src/remote/`: Redline Reviewer (token check, A2A JSON-RPC). `remote-agent/` is the Worker.
- `static/panel/`: the React panel and admin page, Atlassian design tokens, light and dark.
- `scripts/`: `verify-evidence.mjs` (offline verifier), `mutate.mjs` (mutation testing).
- `sample-repo/`: the invented firmware, trace map, diffs, evidence register, skill and Claude Code hook.

## Development

```sh
npm ci && npm --prefix static/panel ci
npm test                    # 265 tests with coverage
npm run evidence            # oracle + invariants summary → docs/EVIDENCE.md
node scripts/mutate.mjs     # 24 injected bugs → docs/MUTATION.md
npm run typecheck
npm run deploy              # builds the panel, then forge deploy
```

## Limitations

- **Sample data is invented,** and labelled so everywhere. The case study's graph is illustrative.
- **The sample project uses a demo policy** (one person may hold every role) so a single judge can run it. Real
  projects get the default: roles mapped to Jira groups, a different person per role, and the change author
  and assignee excluded from the safety roles.
- **Decision conflicts are HIGH only for structured records.** A page that only mentions an item gives a lower
  priority, and a person confirms or dismisses each one.
- **The impact walk reads Jira and Confluence over REST.** The Teamwork Graph supplies evidence, read back
  during each review; it is not the walk's source.
- **Enforcement covers Redline's tools and the sample hook,** not edits that bypass both (see above).
- **External MCP is an Atlassian Preview feature** and an admin enables it per app install.
- Redline is a decision aid for engineers. It is not certified or qualified as an ISO 26262 software tool.

## License

MIT
