# Devpost submission text: Redline

Paste each section into the matching Devpost field. Items in **[brackets]** are for you to fill in; nothing in
brackets has been measured or written for you.

| Devpost field | Paste from |
|---|---|
| Project name | [Name](#name) |
| Elevator pitch (200 characters max) | [Tagline](#tagline-short-description) |
| Category and bonus prizes | [Category and bonuses](#category-and-bonuses) |
| About the project (Markdown) | The whole of [DEVPOST_STORY.md](DEVPOST_STORY.md), pasted as is |
| Bonus prize write-ups | [Bonus prize write-ups](#bonus-prize-write-ups) |
| Built with | [Built with](#built-with) |
| Try it out links | Repository and install link from [Links](#links) |
| Testing instructions | [Try it (judges)](#try-it-judges) |
| Video demo link | Your YouTube link (public) |
| Image gallery | [Gallery](#gallery) |

---

## Name

Redline

## Tagline (short description)

Know when a change crosses the line. Redline gates ISO 26262 safety changes in Jira and Rovo, and stops AI coding agents over MCP until people approve the exact diff.

## Category and bonuses

- **Category:** Specialized Industries. Redline is built for automotive functional safety (ISO 26262): hazards,
  safety goals, ASIL levels and independent sign-off.
- **Bonus:** Best App with Atlassian MCP. Diff-level `check_patch`, approval bound to the exact patch, verified
  live with Claude Code.
- **Bonus:** Best Agents (Rovo/Assignable). A Rovo agent with 14 actions and 3 skills, plus Redline Reviewer,
  which you assign work to like a teammate.
- **Bonus:** Best Apps with Teamwork Graph Integration. A connector ingests an external evidence register, and
  every review reads it back.
- **Not entered:** Best Marketplace Published App. Redline is not listed on Marketplace.

## How Redline meets the judging criteria

| Criterion | What a judge can check |
|---|---|
| **Technological implementation** | A deterministic engine with no hardcoded path: edit any link, test or ASIL on the sample and the result changes. 399 tests, 450 of 450 reviews matching an independent oracle, 32 of 32 planted bugs caught. Every Forge call runs as the signed-in user. |
| **Design** | One product across four surfaces: a Jira panel with a verdict strip and gate meter, a walk you can replay, a What-if slider against the decision's red line, sign-off cards, an admin page with a setup checklist and Run as agent, Rovo chat, an assignable agent, and MCP tools. |
| **Potential impact** | ISO 26262 makes an impact analysis a condition of approving a safety change. Walking the sample change by hand means opening 9 pages; Redline walks it in one click, in under 0.5 ms of engine time, and binds the approval to the exact diff. |
| **Innovation** | A safety case that acts as a firewall for AI coding agents: the agent is blocked, opens a change request with its diff, and may apply only the diff people approved. A one-character edit is refused. |
| **Presentation** | A video under five minutes of the real app on the live site, the real Claude Code run, a judge path that takes minutes, and every claim linked to its evidence in the repository. |

## Pitch (3 sentences, top of the page)

Before a change to automotive safety code is approved, ISO 26262 asks for an impact analysis, and today that
means following Jira links and digging through Confluence by hand. Redline does that walk deterministically, from
the change up to the safety goal and hazard and down to the tests and evidence, flags past decisions the change
breaks, and keeps **Approve** locked until the right people have signed that exact assessment. The same engine
guards AI coding agents: asked to edit ASIL C code, Claude Code is blocked, opens a change request with its diff,
and may apply only the diff people approved.

![Redline panel: the walk replays from the change up to the hazard, then What if drags the cutoff under D-1's red line and the engine re-walks a copy: D-1 drops from high to low priority.](https://raw.githubusercontent.com/Madhavan20906/Redline/main/docs/hero.gif)

_The panel on the invented sample, recorded from the panel's preview harness (same UI and engine). Upload `docs/hero.gif` as the Devpost gallery image._

---

## Inspiration

Coding agents now edit firmware in seconds, while the safety process around that code still runs on manual
link-following and memory. In functional safety, "what does this change touch, and who must approve it?" is not
optional: ISO 26262 Part 8 makes the impact analysis a condition of approval. Public recall data shows what is at
stake: NHTSA recall 23V040 covered 20,904 vehicles where battery-management software could cause a loss of drive
power, and the remedy was more software, a change to the same safety-relevant controller. I wanted the impact of
that kind of change to be instant, provable, and the same for engineers, for Rovo and for the coding agent itself.

## What it does

- **Jira panel:** ASIL badge, traceability graph from hazard down to code, decisions with a conflict priority
  (HIGH when a structured limit is broken; a person confirms each), tests to re-run with their latest CI/ALM
  result, evidence read back from the Teamwork Graph, gaps, and one sign-off per required role. **Approve stays
  disabled** until every role has signed, every decision is marked, no affected requirement is untested, no
  test result is failed or unreadable, and every missing or out-of-date result has an accepted re-run. The server
  re-checks every rule.
- **What if:** try an edit (a new value, removing a test, cutting a link, changing an ASIL) on an in-memory copy
  of the safety case and see the goals, hazards, tests, sign-offs and traceability that would change. Nothing is
  written. Losing a path to a goal is reported as a traceability loss, never as lower risk.
- **Bound approvals:** every review has an assessment id over everything that decided it. Signatures and approval
  belong to that id; change the graph, the evidence, the policy or the attached diff and they stop counting.
- **Approval history:** `explain_approval` shows what was approved, by whom, against which assessment, and every
  Jira edit since.
- **Rovo agent "Redline":** 14 actions and 3 skills (impact investigation, safety-case audit, release readiness).
- **Redline Reviewer:** an assignable agent. Assign a change to it and the review lands on the work item.
- **MCP server:** 18 tools. `check_patch` maps each hunk of the agent's diff to a requirement through a trace map
  in the repo; `open_change_request` attaches the diff; after approval, `check_patch` with the change key returns
  `APPROVED_PATCH` only for that exact diff.
- **Agent firewall:** every agent check is recorded as ALLOW, BLOCK, REQUIRE_HUMAN_REVIEW or NOT_JUDGED. The sample
  repo adds a Claude Code hook that denies direct edits to traced files and asks a person when a command is unclear.
- **Evidence:** a Teamwork Graph connector ingests external evidence (HIL runs, datasheets, reviews), and
  `export_evidence` seals the whole review with a hash-chained audit trail. A standalone script verifies it
  offline.
- **Redline settings:** role-to-group mapping, CI and ALM result files per project, a setup checklist, and **Run as agent**, which runs any read-only
  agent tool and shows exactly what a coding agent receives.

Redline never signs or approves, and it never calls a change "safe". Anything outside the safety case is reported
as "not in the safety case".

## How I built it

- **Forge** (Node 24): Custom UI panel and admin page, resolvers, `rovo:agent` with skills, 18 `action` modules,
  `rovo:mcp` exposing all 18 as tools, `rovo:agentConnector`, and a `graph:connector` with orchestrated re-sync.
  Every call runs **as the signed-in user**, so Redline only sees what that person can see.
- **A deterministic engine** in TypeScript with no Forge imports: breadth-first walk over a `GraphSource`
  interface, a typed safety schema (`redline.safety` property, ASIL decomposition checks), versioned policies,
  structured decision conflicts with unit conversion, CI/ALM evidence with freshness, patch-to-requirement
  mapping, SHA-256 patch fingerprints (changed lines and the code around them), an overlay graph for simulation, and hash-chained provenance. No LLM decides
  anything; Rovo and agents read the result out.
- **Redline Reviewer** speaks A2A 1.0 to a Cloudflare Worker that verifies the Forge invocation token and runs the
  same engine over Jira REST. No LLM, nothing stored.
- **Verification, not just tests:** 399 Jest tests (93.2% of statements in every file they load); an independent oracle that agrees on 450 of
  450 generated reviews up to 1,500 items; 12 invariants checked on 40 adversarial graphs (cycles, dangling
  links, unrated goals, contradictory data), including that the simulator equals editing an independent copy of
  the graph; and a mutation harness that injects 32 bugs into the safety logic, all caught. GitHub Actions runs the
  typecheck, the tests and the panel build.

## Challenges I ran into

- **Rovo wasn't available on my first development site.** I moved to a Forge demo site, which includes Rovo, and
  rebuilt the demo there.
- **External MCP access is per app installation.** The tools appeared only once "Expose tools to MCP-compatible
  apps" was on. Getting Jira and Confluence onto one installation, so every surface shares one store, took a manifest
  rework.
- **Teamwork Graph reads return a different shape than writes.** Objects are written nested
  (`associations.set`) but read back flat; read-back showed zero records until I logged the live shape and handled
  both.
- **Mutation testing found real test gaps** that the passing suite had missed: a patch fingerprint that ignored
  removed lines, an invalid ASIL decomposition, and a diff whose line counts don't add up. All are covered now.
- **An admin tool almost lied.** My "coding agents connected" checklist counted firewall entries, so trying a tool
  from Run as agent would have ticked it. Runner calls are now labelled and excluded.

## Accomplishments I'm proud of

- The coding-agent loop is end to end: blocked, change request with the diff, people approve, only that diff
  passes.
- Every safety conclusion traces to evidence, and the evidence package verifies offline without Redline.
- The verification goes beyond unit tests: oracle, invariants, differential checking and mutation testing.
- It fails closed everywhere I could find: unreadable Confluence or evidence, unknown ASIL, truncated walks,
  contradictory data, stale approvals.

## What I learned

The valuable part isn't the AI, it's the deterministic answer the AI can't make up. Once the impact comes from a
graph walk, Rovo and coding agents become good explainers and good citizens. They relay a result they can't
change, and a person still decides.

## What's next for Redline

- ReqIF import, so a safety case can start from an ALM export instead of Jira links.
- A Teamwork Graph source for the walk itself (today the graph supplies evidence, read back per review).
- More safety profiles beyond the ISO 26262 example policy (for example IEC 62304 for medical device software).

## Impact

Measured, not estimated:

- The sample change: one click walks 8 linked work items, makes 7 Jira/Confluence reads, and checks every
  decision page. Engine time is under 0.5 ms per review in memory, including on 1,500-item generated cases.
- By hand, the same chain on BS-17 (walked once, 20 Dec 2026) means opening 9 pages: 8 Jira work items
  (BS-17 → BS-9 → BS-7 → BS-5 → BS-3, then BS-11 → BS-14, BS-15) and the D-1 decision page in Confluence.
  Along the way BS-11 shows 6 links, 2 of them unrelated change requests to rule out, and no page says which
  roles must sign for ASIL C. Redline does it in one click and draws every link it read.

| | By hand | With Redline |
|---|---|---|
| Find the affected goals, hazards and tests | follow Jira links item by item | one deterministic walk, every link it read is drawn |
| Find conflicting decisions | search Confluence and remember | every decision page mentioning a visited item, structured limits compared |
| Know who signs | look up the matrix | from the ASIL and the project policy, checked against Jira groups |
| Know an approval is still valid | trust it | bound to an assessment id; any change voids it |
| Stop a coding agent | hope it asks | tools block it; only the approved diff passes |
| Prove it later | collect screenshots | sealed package, offline verifier |

---

## Try it (judges)

Install link: <https://developer.atlassian.com/console/install/9a7ea354-1082-49ae-a844-01643cbc58d4?signature=AYABeJo4CcJzUR4ClYMGWTNbOEYAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBwBpMqjdQTprSv9czNf7RmgAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDMYHcQq6IgJGd3x4qAIBEIA7An5hhNsV0Vml1kQJ09g1Boyn96K9FUNGLUrXcKkvyPHE1MsEa2AkIP5feovwa3kqHI0ovuIpqmKS1AQAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgEz2tgnViaNQ9p77KBk%2BsBNAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMDe90hy48Wa5dvYqtAgEQgDsp5nooMJBu8zPRUXi09swL7jBvZdEhR%2Bz0iSOKEmSjsM9bPRJ3vkMv1kmslP%2BT%2BvAEW%2FrICsBKB7TASAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAQxnCkdwfR8EwTdGPy62vyYAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAzGE3YxQqznv%2BjTdl8CARCAO4Df3RChdg8KEIsR4aOKmlXAE5DQa44%2FTI1inXgiw4fnFe52lXUvVuzIqoHYXdNMr3g60Yk3Y9Qidv9NAgAAAAAMAAAQAAAAAAAAAAAAAAAAALwNjGdnYZ1vzQDXEs9QrnX%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADK1aNzBS89IYfdQ1GzQ8UrPnwWb7%2BCW%2BhElV3Z8D8NQVIffrDDDn%2FIaJfUdrlv7ySduMLEVf7LZiIzBFv0L5ntbTT0%3D&product=jira&product=confluence>

1. Open the link → **Get app** → pick a site with Jira and Confluence → **tick Confluence** (unticked by default) → **Install**.
   Then open any work item → apps button → **Redline** → **Allow access** → **Load the sample safety project**.
2. Open *Raise charge cutoff to 4.25 V*: ASIL C, D-1 high-priority conflict, two tests, three sign-offs, a
   test result too old to count, Approve locked. In **What if**, run `set charge_cutoff_voltage = 4.20 V`: D-1 drops to low.
3. **Ask Rovo** → Redline → *"Is this ready for release?"*
4. Jira settings → Apps → **Redline settings** → **Run as agent** → `check_patch`.
5. Assign the change to **Redline Reviewer**.
6. To approve it: mark D-1, accept the re-run of the out-of-date test, and sign each role.
7. MCP: an admin enables tools on the Redline app, then `claude` in `sample-repo` and ask *"Raise the charge
   cutoff in src/charge/cutoff.c to 4.25 V."*

Full steps, with the exact values to expect and a troubleshooting table: TESTING.md in the repository.

---

## Bonus prize write-ups

| Bonus | What is built | Verified live on the demo site | Boundary |
|---|---|---|---|
| Best use of Atlassian MCP | 18 MCP tools; diff-level `check_patch`; approval bound to the exact patch; firewall log; Claude Code hook | Tools enabled on the single Jira + Confluence installation. Claude Code session verified on 20 Dec 2026: `check_patch` returned BLOCK, the agent did not edit, `open_change_request` opened BS-22 with the diff, and the BS-22 panel showed the proposed patch and the Block entry | Live approve run, 20 Dec 2026: the user marked D-1 and signed all three roles in the BS-22 panel, then approved. Claude Code's `check_patch` returned ALLOW · APPROVED_PATCH and the agent applied that exact diff; a copy with one character changed (4250u → 4251u) returned PATCH_MISMATCH and was not applied. The BS-22 firewall timeline shows Block → Allow → Block | The hook guards Claude Code sessions that use this repo's settings; protect the branch and run `check_patch` in CI for the rest |
| Rovo / assignable agents | Rovo agent with 14 actions and 3 skills; Redline Reviewer via `rovo:agentConnector` + A2A | Rovo answered "Is BS-17 ready for release?" with a skill and `validate_release_readiness`. On BS-22 it answered "why was it approved, and has anything changed since?" with `explain_approval` (assessment, patch hash, three sign-offs, "approval is still valid"), read the firewall log, and exported and verified the evidence package (VERIFIED). Redline Reviewer posted its review within a minute of assignment | Rovo explains and relays; it cannot sign, approve or change a verdict. Redline Reviewer runs no LLM |
| Teamwork Graph | `graph:connector` ingesting an external evidence register, orchestrated re-sync, mirrored deletes; read back during every review | Connected; 4 records accepted, 0 rejected; Rovo Search finds them; BS-17 panel and `check_patch` show EV-DS-CELL-07 and EV-HIL-0412 | Evidence is read from the graph; the walk itself reads Jira and Confluence over REST. Evidence never moves the gate on its own |

### Best use of Atlassian MCP

Redline turns the safety case into a firewall for AI coding agents. The agent sends its actual diff to
`check_patch`; a trace map in the repository maps files and symbols to requirements, and Redline maps every hunk
(and says how), reports unmapped hunks and stale maps, and returns a verdict with a machine-readable `Data:` line.
For safety-relevant code the verdict is `CHANGE_REQUEST_REQUIRED`, and the agent calls `open_change_request` with
the diff, which lands on a Jira change request people review. When they approve, the approval records the diff's
SHA-256 fingerprint. `check_patch` with that change key then returns `APPROVED_PATCH` for exactly that diff and
`PATCH_MISMATCH`, with the differing lines, for anything else. Every check of code in the safety case is logged as
ALLOW, BLOCK, REQUIRE_HUMAN_REVIEW or NOT_JUDGED, and `agent_firewall_log` reads it back. The sample repo's Claude Code hook
denies direct edits to traced files, so an agent that skips the tools is stopped too. No tool can sign or approve.

### Best Agents: Rovo and assignable agents

**Assign it work.** Redline Reviewer is a `rovo:agentConnector` agent: set it as the Assignee of a change and it
posts the Redline review, labels the work item and replies with the ASIL, tests and sign-offs. It speaks A2A 1.0
to a Cloudflare Worker that verifies the Forge invocation token, then runs the same deterministic engine over Jira
REST as the person who assigned it. No LLM, nothing stored, and a work item with no safety links gets "Redline
can't judge it".

The Redline chat agent answers from the engine, not from the model's guess. Its 14 actions cover impact,
sign-offs, project gaps, release readiness, decision conflicts, traceability, policy, what-if simulation,
approval history, safety-case health, the firewall log and evidence export/verify. Three `rovo:skill` procedures
tell it which to chain. Its prompt forbids deciding impact itself, calling a change "safe" or claiming to sign.
Rovo, external coding agents and the admin runner all call the same functions, so there is one source of truth.

### Teamwork Graph

Safety evidence usually lives outside Jira. Redline's `graph:connector` ingests an evidence register from a public
Git repository into the Teamwork Graph as documents associated with the Jira requirements and tests whose code
they cover. It validates the register strictly, re-syncs every 6 hours through Teamwork Graph orchestration with
an idempotent task runner, and mirrors deletions. During every review Redline reads those objects back from the
graph and shows which evidence covers the affected items, with its date, and says it can't tell whether it was
produced with this change applied, so it is not mistaken for verification of it. Evidence is informational: it never moves the gate on its own.

---

## Limitations (keep this section: judges value honesty)

- Sample data is invented and labelled as such; the recall case study uses an illustrative graph.
- The sample project uses a labelled demo policy (one person may hold every role). Real projects map roles to
  Jira groups, need a different person per role, and exclude the change author and assignee from safety roles.
- Decision conflicts are HIGH only for structured decision records; a person confirms each one.
- The walk reads Jira and Confluence over REST; the Teamwork Graph supplies evidence.
- Enforcement covers Redline's tools and the sample hook, not edits that bypass both. Protect the branch and run
  `check_patch` in CI for that.
- CI and ALM results have to be public files on `raw.githubusercontent.com` for now, and a result is matched by test
  and date: Redline can't tell whether a run included the proposed diff.
- The BS-22 run was recorded on version 4.24.0. Later versions hash more of each review, so that approval no longer
  counts and the patch needs a new change request.
- External MCP is an Atlassian Preview feature and needs an admin to enable it per app install.
- Redline is a decision aid, not a certified or qualified ISO 26262 tool.

## Submission form questions

### Explain how your project meets the main technology requirement

Redline is built on **Atlassian Forge** (Node.js 24 runtime, one app, one installation) and integrates with five
Atlassian products and platform capabilities. One part runs outside Forge: the assignable agent, Redline Reviewer,
answers from a small stateless Cloudflare Worker, called through Forge's `rovo:agentConnector`:

- **Forge:** hosts the app. A Custom UI issue panel and a Jira admin page (React, Atlassian design tokens),
  resolvers, 18 `action` modules, Forge KVS for sign-offs, verdicts, approvals, the hash-chained audit trail and
  the agent firewall log, and an `endpoint` for the remote agent. Every call runs as the signed-in user, so
  Redline sees only what that person can see.
- **Jira:** the safety case lives here. Hazards, safety goals, requirements, code items and tests are ordinary
  work items with a typed `redline.safety` entity property, connected by issue links. Redline walks those links,
  reads the changelog to explain what changed since an approval, posts the impact review as a comment, labels
  the work item, and creates change requests that carry an AI agent's exact diff.
- **Confluence:** past decisions live here. Redline reads pages labelled `safety-decision`, compares structured
  limits (for example "cutoff ≤ 4.2 V") with the change's value, and publishes an impact report page for each
  review. Jira and Confluence share one installation, so every surface uses one store.
- **Rovo:** a `rovo:agent` ("Redline") with 14 actions and 3 `rovo:skill` procedures explains impact, sign-offs,
  release readiness and approval history in chat. A `rovo:agentConnector` ("Redline Reviewer") is an assignable
  agent: assign it a change and it posts the review, via A2A 1.0 to a Worker that verifies the Forge invocation
  token. `rovo:mcp` exposes all 18 actions as MCP tools, so coding agents such as Claude Code must call
  `check_patch` before editing safety code, and may apply only the diff people approved.
- **Teamwork Graph:** a `graph:connector` ingests an external evidence register (hardware-in-the-loop runs,
  datasheets, reviews) as objects associated with the requirements and tests they cover, re-synced through
  Teamwork Graph orchestration with mirrored deletions. Every review reads that evidence back, and Rovo Search
  finds it.

The gate itself is a deterministic engine in TypeScript with no language model: Rovo and coding agents relay its
answer, and only people sign.

### Why this category (Apps for Specialized Industries)

Redline is built for one regulated industry: automotive functional safety under ISO 26262. Its whole model comes
from that domain: hazards, safety goals, ASIL levels A to D, ASIL decomposition, technical safety requirements,
and the Part 8 rule that a safety-related change needs an impact analysis before it is approved. The sign-off
policy follows the independence that functional-safety teams require (a safety manager from ASIL C, no
self-review by the change's author), and the evidence model (HIL runs, cell datasheets, test results with their
age) is what a battery-management team actually keeps.

A general software-development tool could link issues, but it would not know that cutting a link to a safety
goal is a loss of traceability rather than lower risk, or that an approval must expire when the assessment
behind it changes. Those rules are specific to safety-critical engineering, and they are exactly what Redline
enforces. The same approach extends to other regulated fields with the same shape (IEC 62304 for medical
devices, DO-178C for avionics, IEC 61508 for industrial systems), which is why Specialized Industries is the
right home for it.

### App ID (Developer Console)

`ari:cloud:ecosystem::app/9a7ea354-1082-49ae-a844-01643cbc58d4` (the `app.id` in `manifest.yml`).

### Bonus prize

**Best App with Atlassian MCP.** It is Redline's most distinctive capability and it was verified end to end
with Claude Code against the production app: `check_patch` blocked the edit, the agent opened change request
BS-22 with its diff, people signed, `check_patch` returned `APPROVED_PATCH` for that exact diff, and a
one-character change returned `PATCH_MISMATCH`.

Marketplace URL: leave empty. Redline is shared by installation link and is not listed on Marketplace.

### Your experience building with Forge

**What worked well.** Forge let one app span four surfaces without running my own backend for the core: a Jira
panel, a Rovo agent, an MCP server and a Teamwork Graph connector all came from one manifest and one deploy.
Declaring an `action` once and getting it as a Rovo action *and* an MCP tool through `rovo:mcp` is the
platform's best trick: it meant the chat agent, the coding agent and the panel genuinely call the same function.
Running as the user (`asUser`) gave me permission-correct reads for free, which matters a lot for safety data.
Forge KVS was simple and reliable for signatures, approvals and a hash-chained audit trail, and `forge logs`
made it quick to check what each function actually did on the live site.

**What I struggled with.**
- External MCP access is per app installation and off by default. Until "Expose tools to MCP-compatible apps"
  was enabled, Claude Code connected but saw no tools, with no message explaining why.
- Rovo was not available on my first development site, so I rebuilt the demo on a site that has it.
- Teamwork Graph objects are written with nested associations but read back in a flat shape, so my first
  read-back returned nothing until I logged the live response.
- Making Jira and Confluence share one installation (so the panel, Rovo and MCP share one store) took several
  manifest iterations.
- Custom UI runs in a cross-origin iframe, so end-to-end UI testing on a live site is hard; I built a local
  preview harness with fixture states instead.

**What I would improve.**
- A clear diagnostic when an MCP client connects to an app whose tools are not exposed.
- Consistent request and response shapes for Teamwork Graph writes and reads, with typed examples of read-back.
- A first-class way to run Forge resolvers and actions in unit tests with a local KVS, without mocks.
- A Marketplace path for apps that span Jira and Confluence without forcing them to be paid.
- An official harness for screenshot-testing Custom UI inside the real product chrome.

### Which AI tools did you leverage

- **Claude Code** (Anthropic's coding agent, running Claude Opus): my main development partner for the
  engine, tests, mutation harness, panel UI, documentation and demo video. Also the MCP client that Redline
  guards: the live `check_patch` loop was run with Claude Code.
- **MCP servers inside Claude Code:** the Forge MCP server for current Forge documentation and manifest
  guidance, Context7 for library documentation, and Playwright for screenshots and UI checks of the panel.
- **Rovo:** used as a product surface, not as a decision maker. Redline's Rovo agent explains the engine's
  results in chat.

No language model makes a safety decision in Redline. The gate is a deterministic graph walk, and model output
can never raise or lower it.

## Built with

atlassian-forge, jira, confluence, rovo, rovo-agents, model-context-protocol, teamwork-graph, a2a-protocol, claude-code, typescript, node.js, react, vite, atlassian-design-tokens, forge-custom-ui, forge-kvs, forge-bridge, jira-rest-api, confluence-rest-api, cloudflare-workers, wrangler, json-rpc, jest, github-actions, junit-xml

## Gallery

Thumbnail (3:2): `docs/gallery/00-thumbnail.png`.

Upload in this order. The app images are screenshots of the production app on the demo site, cropped. The
thumbnail, `01`, `03`, `04` and `08` are from 21 Dec 2026 (4.26.0). `05`, `06`, `07` and the BS-22 run are from
20 Dec 2026 (4.24.0). `02-agent-blocked.jpg` is the text of the real Claude Code run, re-rendered so it is
readable. The rest are diagrams drawn from the code.

1. `docs/hero.gif`: the walk replays, then What if drags the cutoff under D-1's red line.
2. `docs/gallery/01-verdict.jpg`: ASIL C, blocked, the gate meter.
3. `docs/agent-loop.png`: the five-step coding-agent loop with the real BS-22 values.
4. `docs/gallery/02-agent-blocked.jpg`: Claude Code is blocked over MCP and opens change request BS-22 with its diff.
5. `docs/gallery/07-mismatch.jpg`: a one-character edit returns PATCH_MISMATCH, naming the unapproved line.
6. `docs/gallery/06-approved.jpg`: every role signed, approval bound to the exact diff.
7. `docs/gallery/03-evidence.jpg`: evidence from the Teamwork Graph, and the tests to re-run.
8. `docs/gallery/04-reviewer.jpg`: the review Redline Reviewer posted after being assigned the change.
9. `docs/gallery/08-rovo.jpg`: asked if BS-17 can be released, Rovo lists what blocks it.
10. `docs/gallery/05-whatif-cut.jpg`: cutting a link is reported as a traceability loss, not lower risk.
11. `docs/architecture.png`: one engine shared by every surface.

## Links

- Repository: https://github.com/Madhavan20906/Redline
- Install link: see [Try it (judges)](#try-it-judges)
- Video: https://youtu.be/o3jA427prZQ
