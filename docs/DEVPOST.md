# Devpost submission text: Redline

Paste each section into the matching Devpost field. Items in **[brackets]** are for you to fill in.

---

## Name

Redline

## Tagline (short description)

A safety-case gate for ISO 26262 changes: in Jira, in Rovo, as an agent you can assign work to, and for AI coding agents over MCP.

## Pitch (3 sentences, top of the page)

Before a change to automotive safety code is approved, ISO 26262 asks for an impact analysis, and today
that means hours of following Jira links and digging through Confluence. Redline does that walk in one
click: from the change up to the safety goal and hazard and down to the tests, with past decisions that may
conflict and the sign-offs the ASIL requires, and it keeps **Approve** locked until people have signed.
Assign a change to **Redline Reviewer** like a colleague and the review is on the work item within a minute,
and the same engine guards AI coding agents over MCP: asked to edit ASIL C code, Claude Code stops itself and
opens a change request instead.

**[Hero GIF: segment 2 of the video, Claude Code calling check_change and opening the change request.]**

---

## Inspiration

Coding agents now edit firmware in seconds, while the safety process around that code still runs on
manual link-following and memory. In functional safety, "what does this change touch, and who must
approve it?" is not optional: ISO 26262 Part 8 makes the impact analysis a condition of approval. We wanted
the answer to be instant, and the same for engineers, for Rovo and for the coding agent itself.

## What it does

- **Jira panel** on any work item: ASIL badge, the impact path from hazard down to code files, past
  Confluence decisions that may conflict (quoted, as suggestions a person confirms), tests to re-run, gaps,
  and one sign-off per required role. **Approve stays disabled until every role has signed and every
  decision is marked**, and the server re-checks every rule.
- **Redline review:** posts the impact as a Jira comment, publishes a printable impact report in
  Confluence, and labels the work item `impact-review`.
- **Rovo agent "Redline"** with four actions: analyze impact, required sign-offs, find safety gaps across a
  project, and publish the report.
- **MCP server** for coding agents: `get_safety_context`, `check_change`, `open_change_request`. A
  `skill.md` in the repo tells the agent to check before editing `src/`.
- **Sample loader:** one click creates an invented battery-management safety case (16 work items, 3
  decision pages), so anyone can try it on a fresh site.

Redline never signs or approves, and it never calls a change "safe". Anything outside the safety case is
reported as "not in the safety case".

## How we built it

- **Forge** (Node 24 runtime): a Custom UI React panel (`jira:issuePanel`), resolvers, `rovo:agent`, four
  `action` modules and a `rovo:mcp` module exposing seven tools. Every call runs **as the signed-in user**,
  so Redline only sees what that person can see.
- **A deterministic engine** in TypeScript with no Forge imports: a breadth-first walk over a `GraphSource`
  interface (strictly up to goals and hazards, strictly down to tests), ASIL-driven sign-off matrix, gap
  detection, cycle guard and a 500-item cap. No LLM decides impact. Rovo and coding agents only read the
  result out.
- **Jira and Confluence REST** as the graph source: labelled work items with ordinary issue links, a
  `Files:` line mapping requirements to code, and Confluence pages labelled `safety-decision`.
- **Forge KVS** for signatures, decision verdicts and approvals.
- **One vocabulary** module, so the panel, comment, report, Rovo answers and MCP output always use the same
  ASIL badge and section order.
- **Tests:** 54 Jest tests, including an acceptance test on the sample and invariants checked on randomly
  generated safety cases. Engine coverage is 98.5% of statements and 96.9% of branches. GitHub Actions runs
  the typecheck, the tests and the panel build.

## Challenges we ran into

- **Rovo wasn't available on our first development site,** and there was no switch to turn it on. We moved
  to a Forge demo site (`forge site provision`), which includes Rovo, and rebuilt the demo there.
- **External MCP access is per app install.** Redline is installed in both Jira and Confluence, and the
  tools only worked once "Enable tools" was on for both. We documented this in the README so judges don't
  hit it.
- **Keeping agents honest.** LLM inputs are validated at the boundary (work item keys, project keys, file
  paths), and every answer comes from the engine. The prompt forbids guessing impact, calling anything
  "safe", or claiming to sign.
- Smaller ones: Forge function keys are limited to 23 characters, and the Forge CLI deleted its own saved
  login when run from Git Bash. Git ships its own `whoami.exe`, which broke Forge's credential-locking step.

## Accomplishments we're proud of

- The coding-agent moment works end to end on a real site: Claude Code refuses to edit ASIL C code and
  opens a linked change request with the review already posted.
- The approval gate is enforced on the server, not just greyed out in the UI.
- The engine is not keyed to the sample: change a link or an ASIL label and the result changes.
- Measured, not claimed: 450 of 450 reviews on generated safety cases (up to 1,500 items, with cycles and
  orphans) match an independent oracle, and every single-link break in the sample is handled correctly.
  `npm run evidence` reproduces it (docs/EVIDENCE.md).
- 111 tests in CI, including a copy guard that fails the build if anything Redline says calls a change safe,
  approved or compliant.

## What we learned

The valuable part isn't the AI, it's the deterministic answer the AI can't make up. Once the impact comes
from a graph walk, Rovo and coding agents become good explainers and good citizens. They relay a result
they can't change.

## What's next for Redline

- Tie sign-off roles to Jira groups, so each role can only be signed by its holders.
- A Teamwork Graph source behind the same `GraphSource` interface, and a connector that ingests the code
  repository so files link to requirements natively.
- Configurable approval matrices per project, beyond the ISO 26262 defaults.

---

## Try it in 5 minutes (judges)

Install link: **[paste the installation link from the developer console]**

1. Create a Kanban project, add a work item and open it. Click the apps button next to the title →
   **Redline** → **Allow access** → **Load the sample safety project**.
2. Click **Open …** to see *Raise charge cutoff to 4.25 V*: ASIL C, decision D-1, two tests, three
   sign-offs, Approve locked. Click **Send to Redline review** and look at the comment and Confluence report.
3. Sign each role and mark D-1, and **Approve** unlocks. Or change a safety goal's `asil-c` label and click
   **Re-run**.
4. **Ask Rovo** → Redline → *"Find the safety gaps in this project."*
5. MCP: an admin enables tools for **both** Redline installs (Admin → Apps → Sites → your site → Connected
   apps → Redline → View app details → Enable tools). Then clone the repo, run `claude` in `sample-repo`,
   authenticate the `redline` server with `/mcp`, and ask *"Raise the charge cutoff in src/charge/cutoff.c
   to 4.25 V."*

6. Assign the change to **Redline Reviewer**: the review comment appears on it within a minute.

Full steps, with the exact values to expect: TESTING.md in the repository.

---

## Bonus prize write-ups

### Best use of Atlassian MCP

Redline turns the safety case into a guard for AI coding agents. Its `rovo:mcp` module exposes seven tools.
The three built for agents are `get_safety_context` (what this file implements), `check_change` (may I
make this edit?) and `open_change_request` (route the edit through people). A `skill.md` in the repository
gives the rule: check before editing `src/`, and if an ASIL comes back, don't edit, open a change request.
In the demo, Claude Code is asked to raise a battery cutoff voltage. It calls `check_change`, learns the
file implements an ASIL C requirement with a conflicting past decision, and opens a Jira change request
linked to that requirement, with the Redline review already posted. The agent never signs or approves,
because no tool can.

### Best Agents – Rovo/Assignable agents

**Assign it work.** Redline Reviewer is a `rovo:agentConnector` agent: set it as the Assignee of a change in
Jira, like a teammate, and within a minute it posts the Redline review on the work item, adds the
`impact-review` label and replies with the ASIL, the tests to re-run and the sign-offs still needed. It
speaks A2A 1.0 to a Cloudflare Worker that verifies the Forge invocation token, then runs the same
deterministic engine over Jira REST, reading as the person who assigned it. No LLM, nothing stored, and it
never signs or approves: a work item with no safety links gets "Redline can't judge it".

The Redline chat agent answers safety questions from a deterministic engine rather than from the model's guess.
It has four reusable actions: `analyze-impact`, `required-signoffs`, `find-safety-gaps` (across a whole
project) and `publish-impact-report`, which asks for confirmation because it writes a comment and a
Confluence page. Its prompt forbids deciding impact itself, calling a change "safe", or claiming to sign, and
it keeps every work item key clickable. The same actions are also exposed as MCP tools, so Rovo chat and
external coding agents share one source of truth.

### Teamwork Graph

**[Optional. Redline currently reads Jira links and Confluence through REST, not the Teamwork Graph API,
so this write-up would be weak. Recommendation: skip this bonus rather than overstate it.]**

---

## Limitations (keep this section: judges value honesty)

- Sample data is invented and labelled as such.
- Sign-off roles aren't tied to Jira groups yet: one person can sign several roles, so a single judge can
  run the demo.
- Decision conflicts come from decision pages mentioning a visited work item, not from understanding the
  decision. A person confirms each one.
- The graph source is Jira links and Confluence via REST, not yet the Teamwork Graph.
- Redline Reviewer runs on a Cloudflare Worker (no data stored, no LLM); it does not publish the Confluence
  report.
- External MCP is an Atlassian Preview feature and needs an admin to enable it per app install.
- Redline is a decision aid, not a qualified ISO 26262 software tool.

## Built with

atlassian-forge, rovo, mcp, a2a, cloudflare-workers, jira, confluence, typescript, react, node.js, jest, github-actions

## Links

- Repository: https://github.com/Madhavan20906/Redline
- Video: **[YouTube link]**
