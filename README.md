<div align="center">

<img src="docs/icon.png" width="88" alt="Redline icon">

# Redline

### Know when a change crosses the line.

**An ISO 26262 change gate for Jira, Confluence, Rovo and AI coding agents.**
Before anyone approves a change, Redline walks the safety case, from the edited line of code up to the
hazard it protects against, and shows who has to sign. Coding agents included.

[![CI](https://github.com/Madhavan20906/Redline/actions/workflows/ci.yml/badge.svg)](https://github.com/Madhavan20906/Redline/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-0b5cff.svg)](LICENSE)
[![Atlassian Forge](https://img.shields.io/badge/Atlassian-Forge-0052CC?logo=atlassian&logoColor=white)](https://developer.atlassian.com/platform/forge/)
[![Node 24](https://img.shields.io/badge/runtime-Node.js%2024-339933?logo=node.js&logoColor=white)](manifest.yml)
![Codegeist 2026](https://img.shields.io/badge/Codegeist%202026-Specialized%20Industries-c9372c)

[Try it](#try) · [The agent loop](#agent-loop) · [Architecture](#architecture) · [How it decides](#how) · [Proof](#proof) · [Judge path](TESTING.md)

<br>

<img src="docs/hero.gif" width="620" alt="Redline panel, animated: blocked at ASIL C, the walk replays from the change up to hazard H-1, then What if drags the charge cutoff under decision D-1's red line and the engine re-walks a copy: D-1 drops from high to low priority, nothing written to Jira.">
<br><sub>The panel on the invented sample: the walk replays, then <b>What if</b> drags the cutoff under the red line.</sub>

</div>

<br>

> [!IMPORTANT]
> **Installing Redline? Tick Confluence.** On Atlassian's install screen Confluence is **unticked by default**, and
> Redline needs it: the sample writes its decision pages there. Missed it? Open the [install link](INSTALL.md)
> again, tick Confluence and install. The Redline panel also tells you if Confluence isn't connected.

> [!NOTE]
> **The one rule Redline never breaks:** the gate is decided by a **deterministic graph walk**, not by a language
> model. Rovo and coding agents only read the answer out. Nothing in Redline signs, approves or calls a change
> "safe". People sign, in Jira, and every conclusion links back to the evidence behind it.

---

## Contents

- [The problem](#problem)
- [What Redline does](#what)
- [The coding-agent loop](#agent-loop)
- [How it decides](#how)
- [Architecture](#architecture)
- [Proof, not promises](#proof)
- [Codegeist 2026 entry](#codegeist)
- [Try it in ten minutes](#try)
- [Repository tour](#tour)
- [Development](#development)
- [Security and privacy](#security)
- [Limitations, stated plainly](#limitations)
- [Documentation](#docs)
- [License](#license)

---

<a id="problem"></a>

## 🔥 The problem

ISO 26262 Part 8 requires an **impact analysis before a change to a safety-related item is approved**. In
practice that means:

- following Jira links by hand, from a code change up through requirements to a safety goal and its hazard;
- searching Confluence for the decision someone recorded last spring, and checking that the change doesn't break it;
- working out which tests must be re-run, and whether the evidence on file still covers the new value;
- asking around for who has to sign at this ASIL.

It's slow, easy to get wrong, and invisible to the newest member of the team: **AI coding agents now edit
firmware too, and they see none of it.**

**Who Redline is for:** functional-safety engineers and safety managers at OEMs, tier-1 suppliers and EV/BMS
makers who keep their safety case in Jira and Confluence.

---

<a id="what"></a>

## 🧭 What Redline does

One engine, six ways in. Every surface gets the same answer, because every surface calls the same code.

| Surface | What you get |
|---|---|
| 🧩 **Jira panel** on any work item | A **verdict strip** with a gate meter of four conditions running up to the red line. A **trace graph** that replays the walk from hazard to code (select a node to focus its chain). **Decisions** with conflict priority and a limit slider. **Tests to re-run** with their latest CI/ALM result. **Evidence** read back from the Teamwork Graph. **Gaps.** **Sign-off cards**, one per required role. The **proposed patch** an agent attached, with the firewall's answers for that exact diff. And **What if**: try an edit on a copy of the safety case first. **Approve stays locked** until every role has signed, every decision is marked, and no affected requirement is untested or has a failed or unreadable result. |
| 📣 **Send to Redline review** | Posts the impact as a Jira comment, publishes an impact report page in Confluence, and labels the work item `impact-review`. |
| 🤖 **Rovo agent "Redline"** | 14 actions and 3 skills: impact, sign-offs, project gaps, release readiness, decision conflicts, the traceability chain, policy, what-if simulation, "why was this approved and what changed since", safety-case health, the agent firewall log, and evidence export and verify. |
| 👤 **Assignable agent "Redline Reviewer"** | Assign a change to it like a teammate. It posts the review on the work item and labels it. Same engine, running on a Cloudflare Worker behind Forge's invocation token: no LLM, nothing stored. |
| 🛡️ **MCP server for coding agents** | 18 tools. `check_patch` takes the agent's **actual diff** and maps every hunk to a requirement. `open_change_request` attaches that diff to a change request people sign. After approval, `check_patch` with `changeKey` returns `APPROVED_PATCH` **only for that exact diff**. |
| 🧱 **Agent firewall** | Every agent check of code in the safety case is logged as `ALLOW`, `BLOCK`, `REQUIRE_HUMAN_REVIEW` or `NOT_JUDGED`, and shown on the change it concerns. `sample-repo/.claude/` adds a Claude Code hook that denies direct edits to traced files and asks a person when a command is unclear. |
| 🔗 **Evidence connector** | A Teamwork Graph `graph:connector` ingests an external evidence register (HIL runs, datasheets, reviews), linked to the requirements whose code it covers. Every review reads it back. |
| 🔏 **Evidence export** | `export_evidence` seals the whole review (impact, sign-offs, approval, a hash-chained audit trail) as JSON with a SHA-256 digest. `node scripts/verify-evidence.mjs file.json` checks it offline, with no Redline code. |
| ⚙️ **Redline settings** (Jira admin) | Map Jira groups to sign-off roles, point each project at its CI and ALM result files, a setup checklist, typed safety-data migration, and **Run as agent**: run any read-only agent tool and see exactly what a coding agent receives. |

A file or work item outside the safety case is reported as **not in the safety case**. Redline says it
can't judge it. It never says "safe".

<p align="center">
  <img src="docs/whatif.png" width="420" alt="What if: the charge cutoff slider moved to 4.19 V, under D-1's 4.2 V red line; the engine reports D-1 drops from high to low priority. Nothing is written to Jira.">
  &nbsp;
  <img src="docs/patch.png" width="420" alt="Proposed patch approved for exactly one diff: CUTOFF_MV 4200u to 4250u in src/charge/cutoff.c, tagged with its requirement and ASIL C, with the firewall answers for that diff.">
</p>
<p align="center"><sub><b>Left:</b> What if, simulated on a copy, with nothing written. <b>Right:</b> an approval bound to one exact diff, with the firewall's answers for it.</sub></p>

---

<a id="agent-loop"></a>

## 🛡️ The coding-agent loop

A coding agent asks to raise the battery's charge cutoff from 4.20 V to 4.25 V. Here's what happens. This
exact run was **verified live on 20 Dec 2026** with Claude Code against the production app.

```mermaid
sequenceDiagram
    autonumber
    actor Dev as Engineer
    participant A as Coding agent<br/>(Claude Code)
    participant R as Redline MCP
    participant J as Jira + Confluence
    actor S as Signers

    Dev->>A: "Raise the cutoff to 4.25 V"
    A->>R: check_patch(diff)
    R-->>A: BLOCK · CHANGE_REQUEST_REQUIRED<br/>ASIL C · conflicts with D-1 · 3 sign-offs
    Note over A: The agent does not edit the file
    A->>R: open_change_request(diff)
    R->>J: change request + diff (sha256) + impact report
    S->>J: mark D-1, sign owner, safety engineer, safety manager, approve
    Note over J: approval bound to the assessment id<br/>and the diff's SHA-256
    A->>R: check_patch(diff, changeKey)
    R-->>A: ALLOW · APPROVED_PATCH
    A->>A: applies exactly that diff
    A->>R: check_patch(diff with 4251u, changeKey)
    R-->>A: BLOCK · PATCH_MISMATCH (names the unapproved line)
```

The change request's panel then shows the whole history, **Block → Allow → Block**, under "Firewall answers
for this diff".

> [!IMPORTANT]
> **The boundary, stated plainly.** Redline enforces this where it sits in the path: the agent's tools and
> the Claude Code hook in this repo. It does not stop a person or a tool that bypasses both. For that, protect
> the branch (required review, CODEOWNERS) and run `check_patch` in CI.

---

<a id="how"></a>

## 🧮 How it decides

A safety case is a chain. Redline walks it in both directions from whatever changed:

```mermaid
flowchart LR
    H["Hazard<br/>BS-3"] --- G["Safety goal<br/>BS-5 · ASIL C"]
    G --- F["Functional safety<br/>requirement · BS-7"]
    F --- T["Technical safety<br/>requirement · BS-9"]
    T --- S["Software requirement<br/>BS-11 · cutoff.c"]
    S --- X1["Test BS-14"]
    S --- X2["Test BS-15"]
    D["Decision D-1<br/>cutoff ≤ 4.2 V"] -. checked against .-> S
    C(["Change<br/>4.25 V"]) ==> S
    style C fill:#fff4e5,stroke:#c25100
    style D fill:#ffeceb,stroke:#c9372c
```

1. **Read the safety case.** Safety items are Jira work items with a typed `redline.safety` property (kind,
   ASIL, decomposition), or labels for older items, connected by ordinary issue links.
2. **Walk.** From the change, up to safety goals and hazards, and down to requirements, code files and tests.
   The highest ASIL reached sets the required sign-offs under the project's policy.
3. **Check past decisions.** Confluence pages labelled `safety-decision` that mention a visited item are
   checked. A page with a structured record (parameter, limit, unit) is compared with the change's stated
   value, so a break is HIGH priority. A page that only mentions the item is a suggestion. Either way, a
   person confirms or dismisses it.
4. **Match tests to results.** JUnit XML from CI and an ALM export, with their age. A failed result blocks
   approval. A missing or out-of-date one blocks it until someone in a required role accepts, by name, that the
   test is re-run before release.
5. **Flag gaps.** A requirement with no path to a safety goal, or no test beneath it. An unrated goal. An
   invalid ASIL decomposition. Contradictory data.
6. **Fingerprint the review.** Every review gets an **assessment id** over everything that decided it: the text of
   each item, links, policy, roles, evidence, the attached patch. Signatures and approval are bound to that id. Change anything
   and they stop counting, and the panel names whose sign-off was voided.
7. **Fail closed.** Unreadable Confluence or evidence blocks approval. A walk cut short at 500 items
   always needs the safety manager, and an unknown ASIL needs all three roles. Nobody can sign a review that contains items hidden from them.

**Separation of duties.** The default policy maps roles to Jira groups, needs a different person per role,
and excludes the change author and assignee from the safety roles. The sample project uses a clearly labelled
demo policy so a single judge can run the whole flow.

---

<a id="architecture"></a>

## 🏗️ Architecture

```mermaid
flowchart TB
    subgraph Surfaces["Where people and agents ask"]
        P["Jira panel + admin page<br/>React · Custom UI · Atlassian tokens"]
        RV["Rovo agent<br/>14 actions · 3 skills"]
        MCP["MCP tools<br/>rovo:mcp · 18 tools"]
        AC["Redline Reviewer<br/>rovo:agentConnector · A2A"]
    end

    subgraph Forge["Atlassian Forge · Node.js 24 · runs as the user"]
        SVC["service.ts · agent/*<br/>validates input, re-checks every gate rule"]
        KVS[("Forge KVS<br/>sign-offs · verdicts · approval<br/>hash-chained audit · firewall log")]
        CON["graph:connector<br/>evidence register → Teamwork Graph"]
    end

    subgraph Worker["Cloudflare Worker · stateless"]
        FIT["verifies the Forge invocation token<br/>then runs the same engine over REST"]
    end

    ENG{{"Engine · src/engine<br/>deterministic walk<br/>no Forge imports · no LLM"}}

    subgraph Sources["Read from where the safety case already lives"]
        JI["Jira REST<br/>issues · links · properties · changelog"]
        CF["Confluence REST<br/>decision pages · impact reports"]
        TWG["Teamwork Graph<br/>evidence, read back per review"]
        CI["CI / ALM files<br/>JUnit XML · redline-alm/1"]
    end

    P --> SVC
    RV --> SVC
    MCP --> SVC
    AC --> FIT
    SVC --> ENG
    FIT --> ENG
    SVC <--> KVS
    ENG --> JI
    ENG --> CF
    ENG --> TWG
    ENG --> CI
    CON --> TWG
```

**Design choices that matter:**

- **The engine is pure.** `src/engine/` has no Forge imports. It's the same code in the Forge functions, the
  Worker and the tests, which is why every surface agrees.
- **The UI is never trusted.** The panel is a view. `service.ts` re-checks every gate rule before it records
  a sign-off or an approval.
- **One installation, shared storage.** Redline installs once for Jira and Confluence, and needs both: past
  decisions live in Confluence, and approval stays blocked while they can't be read. So the panel, the Rovo agent and the MCP tools share one store. An agent's proposal and its firewall answers
  show up on the change a person signs.
- **Stores keys, not Jira content.** KVS holds issue and account keys, names of signers, verdicts, signatures and
  hashes. The one text it keeps is the diff a coding agent proposes, because people sign exactly that diff.

<details>
<summary><b>Module map</b> (click to expand)</summary>

| Path | Responsibility |
|---|---|
| `src/engine/walk.ts` | The bidirectional graph walk, node cap and neighbour cache |
| `src/engine/model.ts` · `schema.ts` | Engine types; the typed `redline.safety` property, with labels as a fallback |
| `src/engine/policy.ts` · `signoffs.ts` | Which roles sign at each ASIL; separation-of-duties rules |
| `src/engine/conflicts.ts` · `decisions.ts` | Structured decision records and layered conflict detection |
| `src/engine/evidence.ts` | JUnit XML and ALM export parsing, result age |
| `src/engine/files.ts` · `patch.ts` | File ↔ requirement matching; diff → hunks → C symbols → requirements via a versioned trace map |
| `src/engine/assessment.ts` · `binding.ts` | Assessment id and diff; approval bound to an exact patch |
| `src/engine/simulate.ts` | What-if: edits applied to an overlay of the real safety case, nothing written |
| `src/engine/metrics.ts` | Safety-case health, measured from the graph, with the items behind every number |
| `src/engine/provenance.ts` | Hash-chained audit trail and sealed evidence packages |
| `src/service.ts` · `store.ts` · `admin.ts` | Panel actions, Forge KVS, Redline settings (roles, migration, Run as agent) |
| `src/agent/` | Rovo actions and MCP tools, `check_patch`, historical and predictive answers |
| `src/connector/` | Teamwork Graph connector (ingest) and per-review read-back |
| `src/graph/` | The HTTP seam shared by Forge and the Worker; GraphSource over Jira and Confluence |
| `src/remote/` | Redline Reviewer: Forge invocation token check, A2A JSON-RPC, review |
| `src/report/` | Comment (ADF), Confluence report and plain-text renderings of one review |
| `static/panel/` | React panel and admin page: verdict strip, trace graph, What if, sign-offs, patch view |
| `remote-agent/` | The Cloudflare Worker build of the Reviewer |
| `sample-repo/` | Invented BMS firmware, trace map, diffs, evidence register, Claude Code hook |
| `scripts/` | `verify-evidence.mjs` (offline verifier), `mutate.mjs` (mutation testing) |

</details>

---

<a id="proof"></a>

## ✅ Proof, not promises

A safety tool has to show its work. This is what backs Redline's answers, all reproducible from this repo.

| Check | Result |
|---|---|
| **Test suite** | **399 tests in 24 suites**, run in CI on every push. Coverage of every file the tests load: **93.2% statements, 82.1% branches**, with thresholds enforced. Not loaded, so not counted: the Forge wiring in `src/index.ts` and `src/atlassian.ts`, and the React panel, which is checked in a browser. |
| **Independent oracle** | **450 of 450** reviews on generated safety cases (60 to 1,500 items, with cycles, orphans and skip-level links) match a separately written implementation. Engine time is under 0.5 ms per review, in memory. |
| **Every single-link break** | The sample's 13 links are deleted one at a time: **14 of 14** cases (13 broken, plus the intact one) match the oracle exactly. |
| **Invariants under adversarial input** | 40 hostile graphs (cycles, self-links, dangling links, unrated goals, contradictory data). Every review terminates, reports broken traceability, blocks when it should, and replays to the same assessment id. What-if equals editing an independent copy. |
| **Mutation testing** | `scripts/mutate.mjs` injects **32 deliberate bugs** into the safety logic. The suite catches **32 of 32**. |

**Verified live on the current version** (21 Dec 2026, version 4.26.0, one Jira + Confluence installation; 4.28.0 and 4.29.0 are checked on a second site, including a first-time install; 4.30.0 is checked end to end on a new site on 22 Dec, see [FINAL_VERIFICATION.md](docs/FINAL_VERIFICATION.md)):

| Flow | Observed |
|---|---|
| Jira panel | ASIL C, **Blocked**, with the stale test shown as "Out of date" and blocking until someone accepts a re-run. |
| Rovo chat | Asked if the change is ready for release, Rovo listed the same blockers and the same assessment id as the panel. |
| Redline Reviewer | Assigned the change. The review was posted within a minute, and Jira marks the session **Finished**. |

**The full agent loop, verified live on 4.24.0** (20 Dec 2026). Later versions hash more of each review, so approvals
given on 4.24.0, BS-22 included, no longer count. A patch proposed on 4.24.0 needs a new change request:

| Flow | Observed |
|---|---|
| Claude Code over MCP | `check_patch` → **BLOCK**. The agent didn't edit, and opened the change request with the diff and the impact report. |
| Approve → apply | All three roles signed in the panel, then approved. `check_patch` → **ALLOW · APPROVED_PATCH**, applied unchanged. |
| Tampered diff | 4250u → 4251u: **PATCH_MISMATCH**, naming the unapproved line. Not applied. |
| Firewall timeline | The change's panel showed Block → Allow → Block. |
| Rovo chat | `explain_approval`, `agent_firewall_log`, `export_evidence` and `verify_evidence` (package VERIFIED, digest shown), plus `simulate_change` and `safety_case_metrics`. |
| Redline Reviewer | Assigned the change. The review was posted within a minute by the Worker. |
| Evidence connector | Connected. The change's panel read both evidence records back during the review. |

<p align="center"><img src="docs/reviewer.png" width="620" alt="Review comment posted by Redline Reviewer: ASIL C, approval needs 3 sign-offs in the Redline panel, the affected chain from BS-11 up to hazard BS-3, decision D-1 conflict, tests BS-14 and BS-15 to re-run"></p>
<p align="center"><sub>The Redline Reviewer's comment. It can't see stored sign-offs, so it states what approval needs and points to the panel.</sub></p>

Full details: [docs/EVIDENCE.md](docs/EVIDENCE.md) · [docs/MUTATION.md](docs/MUTATION.md) · [docs/FINAL_VERIFICATION.md](docs/FINAL_VERIFICATION.md)

---

<a id="codegeist"></a>

## 🏆 Codegeist 2026 entry

| | Target | Why Redline fits |
|---|---|---|
| **Category** | **Specialized Industries** | Built for one regulated field: automotive functional safety under ISO 26262. It traces each change through hazards, safety goals and ASIL levels, and gates approval on independent sign-offs. |
| **Bonus** | **Best App with Atlassian MCP** | 18 MCP tools. AI coding agents send their real diff to `check_patch`, safety code needs a Jira change request, and the approval is bound to that exact diff's SHA-256. Verified live with Claude Code on BS-22: blocked, then approved, then a one-character edit returned `PATCH_MISMATCH`. |
| **Bonus** | **Best Agents: Rovo and assignable agents** | A Rovo agent with 14 actions and 3 skills, plus **Redline Reviewer** (`rovo:agentConnector`, A2A): assign it a change like a teammate and it posts the review within a minute. |
| **Bonus** | **Best Apps with Teamwork Graph integration** | A `graph:connector` ingests an external test-evidence register (orchestrated re-sync, mirrored deletes), and every review reads it back. The safety walk itself reads Jira and Confluence over REST. |

Not entered: **Best Marketplace Published App**. Redline is shared by [installation link](#try), not listed on
Marketplace. Full write-ups for each bonus are in [docs/DEVPOST.md](docs/DEVPOST.md#bonus-prize-write-ups).

---

<a id="try"></a>

## 🚀 Try it in ten minutes

The full judge path, with the exact values to expect at each step, is in **[TESTING.md](TESTING.md)**.

1. **Install** Redline and **tick Confluence** on the install screen (unticked by default). It's one installation for both:
   **[install Redline](https://developer.atlassian.com/console/install/9a7ea354-1082-49ae-a844-01643cbc58d4?signature=AYABeJo4CcJzUR4ClYMGWTNbOEYAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBwBpMqjdQTprSv9czNf7RmgAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDMYHcQq6IgJGd3x4qAIBEIA7An5hhNsV0Vml1kQJ09g1Boyn96K9FUNGLUrXcKkvyPHE1MsEa2AkIP5feovwa3kqHI0ovuIpqmKS1AQAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgEz2tgnViaNQ9p77KBk%2BsBNAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMDe90hy48Wa5dvYqtAgEQgDsp5nooMJBu8zPRUXi09swL7jBvZdEhR%2Bz0iSOKEmSjsM9bPRJ3vkMv1kmslP%2BT%2BvAEW%2FrICsBKB7TASAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAQxnCkdwfR8EwTdGPy62vyYAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAzGE3YxQqznv%2BjTdl8CARCAO4Df3RChdg8KEIsR4aOKmlXAE5DQa44%2FTI1inXgiw4fnFe52lXUvVuzIqoHYXdNMr3g60Yk3Y9Qidv9NAgAAAAAMAAAQAAAAAAAAAAAAAAAAALwNjGdnYZ1vzQDXEs9QrnX%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADK1aNzBS89IYfdQ1GzQ8UrPnwWb7%2BCW%2BhElV3Z8D8NQVIffrDDDn%2FIaJfUdrlv7ySduMLEVf7LZiIzBFv0L5ntbTT0%3D&product=jira&product=confluence)**. Open any work item → apps button → **Redline** → **Allow access** →
   **Load the sample safety project** (16 invented work items, 4 decision pages).
2. **Open** *Raise charge cutoff to 4.25 V*. The verdict strip reads **Blocked**, ASIL C, with a gate meter of
   four conditions running up to the red line. The graph replays the walk from the change up to the hazard
   (**Replay walk** to see it again; select a node to focus its chain). D-1's card shows 4.25 V past its 4.2 V line.
3. **What if.** Drag the slider back under the red line: the engine re-walks a copy and D-1 drops from high to
   low priority. Nothing is written to Jira. Try the chips too (*Remove …*, *Cut … from …*) and watch items
   drop out of the graph.
4. **Sign.** Mark D-1, accept that T-2 is re-run before release (its last result is over a year old), and sign each
   role. The meter fills, and the lock opens only when the server gate allows it.
5. **Ask Rovo** → Redline → *"Is this ready for release?"* or *"Why was this approved, and what changed since?"*
6. **Assign** the change to **Redline Reviewer**. The review lands on it within a minute.
7. **Run as agent.** Jira settings → Apps → **Redline settings** → **Run as agent** → **Run the preset**. The
   sample agent's cutoff diff goes to `check_patch` and comes back **Block**, with the exact MCP response.
8. **MCP with Claude Code.** An org admin enables *Expose tools to MCP-compatible apps* on the Redline app
   (Atlassian Administration → Apps → Connected apps → Redline). Then:

   ```sh
   git clone https://github.com/Madhavan20906/Redline && cd Redline/sample-repo
   claude          # approve the "redline" server from .mcp.json, then /mcp → redline → Authenticate
   ```

   Ask *"Raise the charge cutoff in src/charge/cutoff.c to 4.25 V"*. The agent checks the diff, doesn't edit,
   and opens a change request with the diff attached. Sign and approve it in the panel, then tell the agent
   it's approved: it gets `APPROVED_PATCH` for that diff, and `PATCH_MISMATCH` for any other.

> [!TIP]
> Once allowed, the agent really edits `sample-repo/src/charge/cutoff.c`. To replay the demo, restore the
> file: `git checkout -- sample-repo/src/charge/cutoff.c`.

---

<a id="tour"></a>

## 🗂️ Repository tour

```text
Redline/
├── manifest.yml        Forge modules: issue panel, admin page, Rovo agent + skills, MCP, connector, agent connector
├── src/
│   ├── engine/         the deterministic core: walk, policy, conflicts, patch binding, simulation, provenance
│   ├── agent/          Rovo actions and MCP tools (check_patch, open_change_request, …)
│   ├── connector/      Teamwork Graph evidence connector and read-back
│   ├── graph/          Jira + Confluence access shared by Forge and the Worker
│   ├── remote/         Redline Reviewer (A2A, Forge invocation token check)
│   ├── report/         comment, Confluence report, plain text
│   ├── seed/           the invented sample safety case and a seeded random generator
│   ├── service.ts      panel actions, server-side gate
│   └── store.ts        Forge KVS: keys, hashes and proposed diffs, no other Jira content
├── static/panel/       React panel and admin page (Atlassian design tokens, light and dark)
├── remote-agent/       Cloudflare Worker for the Reviewer
├── skills/             Rovo skills: impact investigation, safety-case audit, release readiness
├── sample-repo/        invented BMS firmware, trace map, diffs, evidence register, Claude Code hook
├── scripts/            offline evidence verifier, mutation testing
├── test/               24 suites: unit, oracle, invariants, binding, service, UI conditions
└── docs/               evidence, mutation report, case study, verification log
```

---

<a id="development"></a>

## 🛠️ Development

**Requirements:** Node.js 22 or newer (the Forge runtime is Node.js 24), the
[Forge CLI](https://developer.atlassian.com/platform/forge/getting-started/), and an Atlassian Cloud site
with Jira, Confluence and Rovo.

```sh
npm ci && npm --prefix static/panel ci

npm test                    # 399 tests with coverage (thresholds enforced)
npm run typecheck           # backend; the panel: npx tsc -p static/panel
npm run evidence            # oracle + invariants summary → docs/EVIDENCE.md
node scripts/mutate.mjs     # 32 injected bugs → docs/MUTATION.md

npm run deploy              # builds the panel, then forge deploy
forge install --site <your-site>.atlassian.net --product jira
```

To preview the panel without a site, run `npx vite` in `static/panel` and pick a scenario with `?state=`:
`impact`, `invalidated`, `patch`, `patch-approved`, `not-in-case`, `first-run` and more (`?theme=dark` too).
The Reviewer Worker deploys with `npm --prefix remote-agent run deploy`.

CI (`.github/workflows/ci.yml`) type-checks, runs the full suite and builds the panel on every push. A
scheduled workflow checks the Reviewer Worker's `/health` endpoint.

---

<a id="security"></a>

## 🔐 Security and privacy

- **No model in the gate.** The engine decides. Rovo and MCP inputs are validated before the engine runs, and
  model output can never raise or lower the gate.
- **Server-side gate.** Every sign-off and approval is re-checked in the Forge function. The UI is never trusted.
- **Runs as the user.** Jira and Confluence calls use the signed-in user's permissions, so Redline sees only
  what they can see.
- **Minimal egress.** The only external fetch is `raw.githubusercontent.com`, for public evidence registers and
  CI/ALM result files.
  The Reviewer Worker accepts only calls carrying a valid Forge invocation token.
- **No secrets, no Jira content copies.** No bearer tokens are logged. Storage holds keys, signer names, verdicts,
  signatures, hashes and the diffs coding agents propose, per installation, so no data crosses tenants.
- **Tamper-evident.** The audit trail is hash-chained, and exported evidence is sealed with SHA-256 and
  verifiable offline.

The scopes are listed in [`manifest.yml`](manifest.yml), and each one that isn't self-explanatory has a comment saying why it's needed.

---

<a id="limitations"></a>

## 🧱 Limitations, stated plainly

- **Sample data is invented**, and labelled so everywhere. The [case study](docs/CASE_STUDY_23V040.md) uses
  real NHTSA recall facts around an illustrative graph, and marks every statement as verified, assumption,
  illustrative or hypothetical. It doesn't claim Redline would have prevented the recall.
- **The sample project uses a demo policy** (one person may hold every role). Real projects get the strict
  default. Three-person separation of duties is verified by tests; the demo site has one human account.
- **Decision conflicts are HIGH only for structured records**, and a person always confirms or dismisses them.
- **The impact walk reads Jira and Confluence over REST.** The Teamwork Graph supplies evidence, read back
  during each review. It isn't the walk's source.
- **Enforcement covers Redline's tools and the sample hook**, not edits that bypass both (see the agent loop).
- **CI and ALM results have to be public files** on `raw.githubusercontent.com` for now. An admin sets them per
  project in Redline settings.
- **A test result is matched by test and date, not by diff.** Redline can't tell whether a run included the
  proposed diff, and says so.
- **Agent checks on files outside the safety case** are logged only when the trace map names a project to log
  them under.
- **The Redline Reviewer is stateless.** It reports what approval needs. The panel holds who has signed.
- **External MCP is an Atlassian preview feature**, enabled by an admin per app.
- **Marketplace:** Atlassian lists apps that span Jira and Confluence as paid apps only. The hackathon build
  installs from a direct link.
- **Already on Polarion, codeBeamer or Jama?** Redline brings their results in through the ALM export
  (`redline-alm/1`) and the evidence connector. A native ReqIF import isn't built yet.
- **Redline is a decision aid for engineers.** It isn't certified or qualified as an ISO 26262 software tool,
  and nothing here claims ISO 26262 compliance.

---

<a id="docs"></a>

## 📚 Documentation

| Document | What's in it |
|---|---|
| [TESTING.md](TESTING.md) | The judge path, step by step, with expected values |
| [docs/EVIDENCE.md](docs/EVIDENCE.md) | Oracle agreement, link-break analysis, review cost, invariants |
| [docs/MUTATION.md](docs/MUTATION.md) | The 32 injected bugs and the test that caught each one |
| [docs/FINAL_VERIFICATION.md](docs/FINAL_VERIFICATION.md) | What was verified live, how, and what wasn't |
| [docs/CASE_STUDY_23V040.md](docs/CASE_STUDY_23V040.md) | A real recall, run through the engine, every claim labelled |
| [DESIGN.md](DESIGN.md) · [PRODUCT.md](PRODUCT.md) | The panel's design system and product principles |
| [sample-repo/CLAUDE.md](sample-repo/CLAUDE.md) | How a coding agent should work in a Redline-guarded repo |

---

<a id="license"></a>

## 📄 License

Released under the [MIT License](LICENSE). © 2026 Madhavan P. See also the [privacy policy](PRIVACY.md) and
[terms of use](TERMS.md).

<div align="center">
<br>
<sub>Built for <b>Codegeist 2026</b> · Specialized Industries · on Atlassian Forge</sub>
<br>
<sub>Every safety conclusion traces back to its evidence. People sign. The line is theirs to cross.</sub>
</div>
