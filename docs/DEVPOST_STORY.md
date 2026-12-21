![Redline: know when a change crosses the line](https://raw.githubusercontent.com/Madhavan20906/Redline/main/docs/gallery/00-thumbnail.png)

> **Redline in one breath.** Before a change to automotive safety code is approved, Redline walks the safety case,
> from the edited line of code up to the hazard it protects against, shows the past decisions the change breaks,
> the tests to re-run and who must sign, and keeps **Approve** locked until people have signed that exact
> assessment. The same engine guards AI coding agents over MCP: the agent is blocked, opens a change request
> with its diff, and may apply **only the diff people approved**. Change one character and it is refused.

---

## Inspiration

A battery management system decides, thousands of times a second, whether a lithium-ion cell is still safe to
charge. Somewhere in its firmware is a line like this:

```c
#define CUTOFF_MV        4200u  /* TSR-1: 4.20 V ±10 mV. See decision D-1 before changing. */
```

Change `4200u` to `4250u` and you gain about 1.5% of usable capacity. You also spend the whole 50 mV safety
margin to the cell maker's limit. That one number sits at the bottom of a chain: a software requirement, which
implements a technical safety requirement, which serves a safety goal rated **ASIL C**, which exists because of
a hazard (*cell overheats during charging*). Somewhere in Confluence, someone recorded a decision last spring:
*"Cutoff stays at 4.20 V."*

**ISO 26262 Part 8 says you may not approve that change until you have analysed its impact.** In practice, that
means a safety engineer following Jira links by hand, searching Confluence for the decision, working out which
tests to re-run, and asking around for who has to sign. I walked this exact chain by hand: **9 pages** to open,
6 links on one requirement, 2 of them unrelated change requests to rule out, and nothing that says which roles
must sign at ASIL C.

Public recall data shows the stakes. NHTSA recall 23V040 covered **20,904 vehicles** in which battery-management
software could cause a loss of drive power, and the fix was more software, a change to the same
safety-relevant controller.

Then the newest member of the team arrived: **AI coding agents**. They edit firmware in seconds, they are very
good at it, and they see none of the safety case. A coding agent would happily make that one-line change.

So I asked one question: *what if the safety case could say "no" by itself, the same way to an engineer, to
Rovo and to a coding agent, and prove why?*

---

## What it does

**Redline is one deterministic engine with six ways in.** Every surface calls the same code, so every surface
gets the same answer.

![The Redline panel on the sample change: ASIL C, blocked, and a gate that stays locked until every condition is met](https://raw.githubusercontent.com/Madhavan20906/Redline/main/docs/gallery/01-verdict.jpg)

### 🧩 The Jira panel: the safety case, on the work item

Open any change in Jira and the Redline panel answers in one view:

- **A verdict strip.** The ASIL, a plain sentence (*"This change reaches safety goal BS-5 and may conflict with a
  past decision."*) and a **gate meter**: four conditions (sign-offs, decisions, test evidence, traceability)
  filling up toward a red line with a lock on it.
- **The walk, drawn.** A trace graph from hazard to safety goal to requirements to code to tests. Press
  **Replay walk** to watch the engine traverse it, or select any node to focus its chain.
- **Decisions.** Confluence decision pages that mention a visited item. When the decision is a structured
  record (parameter, limit, unit), Redline compares values, not keywords: *4.25 V is past the accepted
  limit ≤ 4.2 V*, shown on a gauge with the limit as a red line. A person confirms or dismisses each conflict.
- **Tests to re-run**, with their latest CI and ALM results and their age. A result older than a year
  doesn't count: the change stays blocked until someone in a required role accepts, by name, that the test is re-run
  before release.
- **Evidence from the Teamwork Graph:** hardware-in-the-loop runs and datasheets from outside Jira, read back
  during the review, with a warning when the evidence predates the change and so cannot verify it.
- **Gaps:** a requirement with no path to a goal, no test beneath it, an unrated goal, an invalid ASIL
  decomposition.
- **Sign-off cards**, one per required role, bound to this exact assessment.
- **Approve stays locked** until every role has signed, every decision is marked, no affected requirement is
  untested, no result is failed or unreadable, and every missing or stale result has an accepted re-run. Nobody can
  sign a review that contains items hidden from them. The server re-checks every rule; the UI is never trusted.

### 🔮 What if: try an edit before you make it

Drag the cutoff slider back under decision D-1's red line and the engine re-walks a **copy** of the safety
case: D-1 drops from high to low priority. Nothing is written to Jira. Try *Remove BS-14*, *BS-5 to ASIL D*,
or *Cut BS-9 from BS-7*, and watch items fall out of the graph.

The last one is my favourite. Cutting a link makes the safety goal disappear from the change's impact, which
naive tooling would report as *"less risk"*. Redline doesn't fall for it:

![What if: cutting a link is reported as a traceability loss, never as lower risk](https://raw.githubusercontent.com/Madhavan20906/Redline/main/docs/gallery/05-whatif-cut.jpg)

> *"ASIL C → unknown. The change no longer reaches safety goal BS-5: its safety relevance is no longer shown,
> which is a traceability loss, not a reduction in risk."*

### 🛡️ The firewall for AI coding agents (MCP)

This is the part that no existing tool does. Redline exposes **18 MCP tools** through Forge's `rovo:mcp`
module, and the sample repository tells Claude Code to use them before touching traced code.

![The coding-agent loop as it ran live on BS-22: blocked, change request, people sign, approved patch, one-character edit refused](https://raw.githubusercontent.com/Madhavan20906/Redline/main/docs/agent-loop.png)

1. **The agent sends its actual diff** to `check_patch`. A versioned trace map in the repository maps files and
   C symbols to requirements, so Redline maps every hunk (and says how: symbol-level, file-level or unmapped).
   `CUTOFF_MV` maps to BS-11, ASIL C. Verdict: **BLOCK · CHANGE_REQUEST_REQUIRED**.
2. **The agent doesn't edit.** It calls `open_change_request`, which creates Jira change request **BS-22** with
   the exact diff attached and fingerprinted (`sha256 b3b27f9ec7d4…`) and publishes an impact report page.
3. **People decide.** In the Redline panel, the owner, a safety engineer and the safety manager sign. The
   approval is bound to the assessment *and* to the diff's fingerprint.
4. **The agent checks again** with the change key: **ALLOW · APPROVED_PATCH**. It applies that diff, unchanged.
5. **Change one character** (`4250u` → `4251u`) and the answer is **BLOCK · PATCH_MISMATCH**, naming the line
   that was never approved and the approved line that is missing.

![A one-character edit returns PATCH_MISMATCH, naming the line that was never approved](https://raw.githubusercontent.com/Madhavan20906/Redline/main/docs/gallery/07-mismatch.jpg)

Every check of code in the safety case is logged as `ALLOW`, `BLOCK`, `REQUIRE_HUMAN_REVIEW` or `NOT_JUDGED`, and the change's panel shows
the whole history: **Block → Allow → Block**. The sample repo also ships a Claude Code `PreToolUse` hook that
denies direct edits to traced files and asks a person when a command is unclear, so an agent that skips the tools
is stopped too. **No tool can sign or
approve.** This entire loop ran live with Claude Code against the production app on 20 Dec 2026.

### 🤖 Rovo agent "Redline": explains, never decides

**14 actions and 3 skills** (impact investigation, safety-case audit, release readiness). Ask it *"Is this ready
for release?"*, *"Which past decisions does this conflict with?"* or *"Why was BS-22 approved, and has anything
changed since?"*, and it answers from the engine, not from the model's guess: which assessment and patch the
approval was granted against, who signed which role, and every Jira edit since. Its prompt forbids it to decide
impact itself, to call a change "safe", or to claim it can sign.

![Rovo explains why BS-22 was approved, and confirms the approval is still valid](https://raw.githubusercontent.com/Madhavan20906/Redline/main/docs/gallery/08-rovo.jpg)

### 👤 Redline Reviewer: assign it work like a teammate

Redline Reviewer is an **assignable agent** (`rovo:agentConnector`). Set it as the assignee of a change and,
within a minute, it posts the review on the work item: what's affected, what to re-test and who must sign. It
speaks **A2A 1.0** (JSON-RPC) to a Cloudflare Worker that verifies the Forge invocation token and runs the same
engine over Jira REST, as the person who assigned it. No LLM, nothing stored.

![The review Redline Reviewer posted after being assigned the change](https://raw.githubusercontent.com/Madhavan20906/Redline/main/docs/gallery/04-reviewer.jpg)

### 🔗 Evidence in the Teamwork Graph

Safety evidence rarely lives in Jira. A `graph:connector` ingests an external evidence register (HIL runs,
datasheets, reviews) into the **Teamwork Graph**, associated with the requirements and tests whose code it
covers. It validates the register strictly, re-syncs every 6 hours through Teamwork Graph orchestration with an
idempotent task runner, and mirrors deletions. Every review reads the evidence back, so it shows up in the panel
and in the agent's MCP answer, and Rovo Search finds it too. Evidence is informational: it never moves the gate
on its own.

![Evidence from outside Jira arrives through a Teamwork Graph connector, next to the tests to re-run](https://raw.githubusercontent.com/Madhavan20906/Redline/main/docs/gallery/03-evidence.jpg)

### 🔏 Proof you can carry away

`export_evidence` seals the whole review (impact, sign-offs, approval, a hash-chained audit trail) as JSON
with a SHA-256 digest. `node scripts/verify-evidence.mjs package.json` verifies it **offline, without any Redline
code** and prints `INTACT`, or `ALTERED` with what changed. The `verify_evidence` tool also checks that this Redline
installation issued it: *Verdict: VERIFIED*.

### ⚙️ Redline settings, for admins

Map Jira groups to sign-off roles, point each project at its CI and ALM result files, see a setup checklist (roles mapped, safety case loaded, coding agents
connected, evidence connector connected), migrate older label-based data to the typed schema, and use **Run as
agent**: run any read-only agent tool and see exactly what a coding agent would receive.

---

## How we built it

![Architecture: one deterministic engine shared by the Jira panel, Rovo, MCP, coding agents and the Redline Reviewer](https://raw.githubusercontent.com/Madhavan20906/Redline/main/docs/architecture.png)

### The one rule

> **The gate is decided by a deterministic graph walk, not by a language model.**

Every design choice follows from that. Rovo and coding agents are excellent *explainers*, and terrible
*authorities*: a safety conclusion has to be the same tomorrow, on another machine, for another reviewer, and
traceable to its evidence. So the engine (`src/engine/`) is pure TypeScript with **no Forge imports and no
LLM**. The very same code runs inside Forge functions, inside the Cloudflare Worker, and inside the test suite.
That is why the panel, Rovo, the MCP tools and the Reviewer never disagree.

### The walk

A safety case is a graph \\( G = (V, E) \\). Items are ordinary Jira work items with a typed `redline.safety`
entity property (kind, ASIL, decomposition), connected by ordinary issue links. From the changed items, the
engine walks **both ways**: up to safety goals and hazards, down to requirements, code and tests. It is a
breadth-first walk with a neighbour cache and a hard cap of 500 items. A walk cut short says so, and adds a
safety-manager sign-off instead of pretending to be complete. An unknown ASIL needs all three roles.

The required sign-offs follow from the highest ASIL the walk reaches, through a versioned policy. The default
(an example, not an ISO 26262 requirement) is: the owner always signs, a safety engineer from ASIL A, and a
safety manager from ASIL C. Each role needs a different person, and the change's author and assignee may not
sign as safety engineer or safety manager.

### The gate, written down

The panel's lock and the server's check implement the same rule:

$$\text{Approve} \iff \big(\forall r \in R(\text{ASIL}) : \text{signed}(r, a)\big) \;\wedge\; \big(\forall d \in D : \text{marked}(d)\big) \;\wedge\; U = \varnothing \;\wedge\; F = \varnothing$$

where \\( R(\text{ASIL}) \\) is the set of roles the policy requires, \\( a \\) is the current assessment, \\( D \\)
the decisions found, \\( U \\) the affected requirements no test verifies, and \\( F \\) the tests whose latest
result failed, **could not be read**, or is missing or out of date with no accepted re-run. Unreadable evidence
counts against you: Redline fails closed.

### Approvals that expire by themselves

Every review gets an **assessment id**, a content hash over everything that decided it: the ASIL, hazards,
goals, the text of every affected item, tests and their results, decisions, required roles, gaps, whether the walk was truncated, and the versions
of the policy and role mapping. Signatures and approvals record the id they were given against:

$$\text{valid}(\text{signature}) \iff a(\text{signature}) = a(\text{now})$$

Add a link, change an ASIL, edit the evidence: the id changes, and every signature on the old one stops
counting. The panel names whose sign-off was voided and why. Nobody has to remember to re-review.

### Approvals bound to an exact diff

When a coding agent proposes a patch, Redline fingerprints it:

$$\text{fp}(\Delta) = \text{SHA-256}\big(\text{every added, removed and context line in } \Delta \text{, plus renames and file modes}\big)$$

Line numbers are left out on purpose, so a rebase that only shifts the code still matches. The surrounding lines
count, so the same edit made in a different place does not. `check_patch` with a change key returns `APPROVED_PATCH` only when
the agent's diff has the same fingerprint as the approved one, \\( \text{fp}(\Delta') = \text{fp}(\Delta) \\),
and the approval's assessment is still current. Otherwise it returns `PATCH_MISMATCH` with the exact lines that differ.

### A tamper-evident trail

Every sign-off, verdict and approval is appended to a hash chain in Forge KVS:

$$h(i) = \text{SHA-256}\big(h(i-1) \;\|\; \text{canonical}(e(i))\big)$$

Edit any past entry and every later hash breaks. Exported packages are sealed with a SHA-256 digest of their
canonical JSON, and verify offline.

### The platform pieces

- **Forge (Node.js 24):** a Custom UI issue panel and admin page, resolvers, a `rovo:agent` with 3 `rovo:skill`
  procedures, 18 `action` modules, `rovo:mcp` exposing all 18 as MCP tools, a `rovo:agentConnector`, and a
  `graph:connector` with orchestrated re-sync. **Every call runs as the signed-in user**, so Redline only ever
  sees what that person can see.
- **One installation, shared storage.** Redline installs once for Jira and Confluence, so the panel, Rovo and
  the MCP tools share one Forge KVS store. An agent's proposal and its firewall answers appear on the exact
  change a person signs. KVS holds keys, signer names, verdicts, signatures, hashes and the diffs agents propose, and no other Jira content.
- **The panel:** React with Atlassian design tokens, light and dark, built with Vite. Red is reserved for one
  thing only: the line.
- **Redline Reviewer:** a Cloudflare Worker (deployed with Wrangler) speaking A2A 1.0 JSON-RPC. It verifies the
  Forge invocation token on every call, is stateless, and has a health endpoint checked by a scheduled GitHub
  Actions workflow.
- **Evidence:** JUnit XML from CI and an ALM export format (`redline-alm/1`), with their age; Teamwork Graph
  objects via `@forge/teamwork-graph`.
- **Minimal egress:** the only external fetch is `raw.githubusercontent.com`, for public evidence registers and CI/ALM result files.

### Verification, not just tests

A safety tool has to show its work, so I tested Redline the way safety software is tested:

- **398 tests in 24 suites**, 93.1% statement and 82.0% branch coverage of every file the tests load (the Forge wiring
  files and the React panel aren't), with thresholds enforced in CI.
- **An independent oracle.** A second implementation of the walk, written separately, agrees with the engine
  on **450 of 450** generated safety cases from 60 to 1,500 items, with cycles, orphans and skip-level links.
  Engine time stays **under 0.5 ms per review** in memory.
- **Every single-link break.** The sample's 13 links are deleted one at a time: **14 of 14** cases (13 broken
  plus the intact one) match the oracle exactly.
- **12 invariants on 40 adversarial graphs** (cycles, self-links, dangling links, unrated goals, contradictory
  data): every walk terminates, broken traceability is always reported, an untested requirement blocks approval
  even when everyone signed, the same graph always replays to the same assessment id, adding a link never loses
  a goal, and the What-if simulator gives exactly the same answer as editing an independent copy of the graph.
- **Mutation testing.** `scripts/mutate.mjs` plants **32 deliberate bugs** in the safety logic (traceability,
  the gate, separation of duties, patch binding, evidence freshness, tamper detection). The suite catches
  **32 of 32**.

---

## Challenges we ran into

- **Rovo wasn't available on my first development site.** I moved to a Forge demo site that includes Rovo and
  rebuilt the whole demo there.
- **External MCP access is per app installation.** The tools appeared to Claude Code only after *"Expose tools
  to MCP-compatible apps"* was switched on for the app. Getting Jira and Confluence onto a single installation,
  so that the panel, Rovo and MCP share one store, took a manifest rework.
- **The Teamwork Graph reads back a different shape than it writes.** Objects are written with nested
  associations but come back flat, so read-back showed zero evidence records until I logged the live shape and
  handled both.
- **Mutation testing humbled me.** The first run caught only 22 of 24 planted bugs: the patch fingerprint ignored
  removed lines, and an invalid ASIL decomposition (D → B + A) slipped through. The passing suite had missed
  both. Both are fixed and covered now, and the harness has since grown to 32 bugs, all caught.
- **An admin tool almost lied.** My "coding agents connected" checklist counted firewall entries, so trying a tool
  from Run as agent would have ticked it. Runner calls are now labelled and excluded.
- **Making a judge's first five minutes work alone.** A real project needs three different people to sign. A
  judge has one account. The sample project uses a clearly labelled demo policy (one person may hold every
  role), while real projects get the strict default, and separation of duties is proven by tests.

---

## Accomplishments that we're proud of

- **The coding-agent loop runs end to end, live:** blocked, change request with the diff, people approve, only
  that exact diff passes, a one-character change is refused.
- **Every safety conclusion traces to its evidence,** and the evidence package verifies offline, without Redline.
- **It fails closed everywhere I could find:** unreadable Confluence or evidence, unknown ASIL, truncated walks,
  contradictory data and stale approvals all block instead of guessing.
- **Verification beyond unit tests:** an independent oracle, invariants on adversarial graphs, exhaustive
  link-break analysis and mutation testing.
- **One engine, four Atlassian AI surfaces** (panel, Rovo agent, assignable agent, MCP) that never disagree,
  because they cannot.
- **It never overclaims.** Redline never signs, never approves, never calls a change "safe", and says *"not in
  the safety case"* when it can't judge.

---

## What we learned

**The valuable part isn't the AI. It's the deterministic answer the AI can't make up.** Once the impact comes
from a graph walk, Rovo and coding agents become good explainers and good citizens: they relay a result they
can't change, and a person still decides.

I also learned that the most convincing safety feature is the one that refuses: a gate that stays locked, a
diff that is rejected for one character, a cut link reported as a loss rather than a win. And that "tested" is
not the same as "verified". Planting bugs on purpose found gaps that a fully passing suite had missed.

---

## What's next for Redline

- **ReqIF import,** so a safety case can start from a Polarion, codeBeamer or Jama export instead of Jira links.
- **A Teamwork Graph source for the walk itself,** not only for evidence.
- **`check_patch` in CI** as a required status check, so enforcement covers every path to the branch, not only
  the agent's tools.
- **More safety profiles** beyond the ISO 26262 example policy: IEC 62304 for medical device software, DO-178C
  for avionics, IEC 61508 for industrial systems.
- **Marketplace listing** once the cross-product pricing path is in place.

---

## Try it

1. **[Install Redline](https://developer.atlassian.com/console/install/9a7ea354-1082-49ae-a844-01643cbc58d4?signature=AYABeJo4CcJzUR4ClYMGWTNbOEYAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBwBpMqjdQTprSv9czNf7RmgAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDMYHcQq6IgJGd3x4qAIBEIA7An5hhNsV0Vml1kQJ09g1Boyn96K9FUNGLUrXcKkvyPHE1MsEa2AkIP5feovwa3kqHI0ovuIpqmKS1AQAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgEz2tgnViaNQ9p77KBk%2BsBNAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMDe90hy48Wa5dvYqtAgEQgDsp5nooMJBu8zPRUXi09swL7jBvZdEhR%2Bz0iSOKEmSjsM9bPRJ3vkMv1kmslP%2BT%2BvAEW%2FrICsBKB7TASAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAQxnCkdwfR8EwTdGPy62vyYAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAzGE3YxQqznv%2BjTdl8CARCAO4Df3RChdg8KEIsR4aOKmlXAE5DQa44%2FTI1inXgiw4fnFe52lXUvVuzIqoHYXdNMr3g60Yk3Y9Qidv9NAgAAAAAMAAAQAAAAAAAAAAAAAAAAALwNjGdnYZ1vzQDXEs9QrnX%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADK1aNzBS89IYfdQ1GzQ8UrPnwWb7%2BCW%2BhElV3Z8D8NQVIffrDDDn%2FIaJfUdrlv7ySduMLEVf7LZiIzBFv0L5ntbTT0%3D&product=jira&product=confluence)** and connect both Jira and Confluence (the sample writes its decision pages to Confluence), open any work item → **Redline** → **Load the sample
   safety project**.
2. Open *Raise charge cutoff to 4.25 V*: ASIL C, D-1 high-priority conflict, two tests, three sign-offs, Approve
   locked. Drag **What if** under the red line. To approve it, mark D-1, accept the T-2 re-run and sign each role.
3. **Ask Rovo** → Redline → *"Is this ready for release?"*
4. **Assign** the change to **Redline Reviewer**.
5. Jira settings → Apps → **Redline settings** → **Run as agent** → run the preset: **Block**, with the exact MCP
   response.
6. With Claude Code: clone the repo, `cd sample-repo`, run `claude` and ask it to raise the charge cutoff.

---

## Honest limitations

- Sample data is invented and labelled as such everywhere.
- The sample project uses a labelled demo policy (one person may hold every role). Real projects need a
  different person per role.
- Decision conflicts are high priority only for structured decision records, and a person always confirms them.
- Enforcement covers Redline's tools and the sample hook, not edits that bypass both. Protect the branch and run
  `check_patch` in CI for that.
- CI and ALM results have to be public files on `raw.githubusercontent.com` for now, and Redline can't tell whether a
  test run included the proposed diff.
- Agent checks on files outside the safety case are logged only when the trace map names a project.
- The BS-22 run shown here was recorded on version 4.24.0. Later versions hash more of each review, so that approval
  no longer counts and the patch needs a new change request: the rule above, applied to itself.
- External MCP is an Atlassian preview feature, enabled by an admin per app.
- **Redline is a decision aid for engineers. It is not certified or qualified as an ISO 26262 tool, and nothing
  here claims ISO 26262 compliance.**

Source, tests and every piece of evidence: **https://github.com/Madhavan20906/Redline**
