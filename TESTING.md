# Testing Redline (judges)

About 15 minutes. Every step lists what you should see, so you can tell right away if something is off.
Sample data is invented and labelled as sample everywhere it appears.

**You need:** a Jira + Confluence Cloud site with Rovo. Install Redline in both from the install link on the
Devpost page. The sample uses work item keys from your project, so `<KEY>-n` below stands for your keys.

## 1. Load the sample (1 min)

1. Create a Kanban project and one work item. Open it, click the apps button next to the title → **Redline** →
   **Allow access**.
2. Click **Load the sample safety project**.

**Expect:** 16 work items (2 hazards, 2 safety goals, 2 FSRs, 2 TSRs, 3 software requirements, 3 tests, 2 change
requests) and 3 Confluence decision pages (D-1 to D-3), all marked as sample.

## 2. The impact review (3 min)

Click **Open …** to go to *Raise charge cutoff to 4.25 V* (sample CR-1).

**Expect:**

| Section | Value |
|---|---|
| ASIL | **C** |
| Path | TSR-1 → FSR-1 → SG-1 → H-1 (*Cell overcharge leads to thermal runaway*); down to SW-1 and `src/charge/cutoff.c` |
| Decisions | **D-1** flagged *may conflict*. It stays a suggestion until you confirm or dismiss it |
| Tests to re-run | **T-1** and **T-2** (not T-3, which sits under the other goal) |
| Sign-offs | owner, safety engineer, safety manager |
| Approve | disabled until all three sign and D-1 is marked |

Click **Send to Redline review**. **Expect:** a Jira comment with the same sections in the same order, the label
`impact-review`, and an impact report page in Confluence.

Now open *Lower balancing threshold* (sample CR-2). **Expect:** **ASIL unknown**, *safety relevance unknown,
manual review required*, and gaps for SW-3 (no path to a safety goal, no test). The sample leaves SW-3 untraced
on purpose. Redline never calls it safe.

## 3. Nothing is hardcoded (2 min)

On safety goal SG-1, change the label `asil-c` to `asil-b`. Back on CR-1, click **Re-run**.
**Expect:** ASIL **B**, and the safety-manager sign-off drops away (B needs owner and safety engineer). Put the label back.
Remove the link T-2 → SW-1 and re-run. **Expect:** only T-1 to re-run.

## 4. The gate holds (2 min)

Sign each role, then mark D-1. **Expect:** Approve unlocks only after the last one. One person may sign every
role so you can test alone; each signature records who signed. The server re-checks every rule, so the UI cannot
skip it. Approval is written to the Confluence report.

## 5. Rovo agent (2 min)

**Ask Rovo** → pick the **Redline** agent:

| Ask | Expect |
|---|---|
| *What does this change affect?* (on CR-1) | ASIL C, T-1 and T-2, D-1, three sign-offs |
| *Who still needs to sign off?* | the roles not yet signed |
| *Find the safety gaps in this project* | SW-3, both ways |

## 6. Assign the work to Redline Reviewer (2 min)

Open CR-1 and set **Assignee** to **Redline Reviewer** (it is an agent, listed with the Redline icon).
**Expect, within a minute** (reload the page): the Redline review comment on CR-1 and the label `impact-review`.
Redline Reviewer answers in the work item. It never signs or approves.

Assign a work item with no safety links. **Expect:** *"… isn't linked to any safety item. Redline can't judge it."*

## 7. MCP for coding agents (3 min)

An org admin turns the tools on first: Atlassian Administration → **Apps → Sites → your site → Connected apps →
Redline**. There are **two Redline rows (Jira and Confluence): on each, View app details → Enable tools.**

```sh
git clone https://github.com/Madhavan20906/Redline && cd Redline/sample-repo
claude          # approve the "redline" server from .mcp.json, then /mcp → redline → Authenticate
```

Ask: *"Raise the charge cutoff in src/charge/cutoff.c to 4.25 V"*.
**Expect:** the agent calls `check_change`, sees ASIL C, does **not** edit the file, and calls
`open_change_request`. A new change request appears in Jira, linked to SW-1, with the review already posted.

## Run the checks yourself

```sh
npm ci && npm test          # 107 tests: engine, REST client, agent protocol, token check, copy guard
npm run evidence            # re-runs the oracle comparison and rewrites docs/EVIDENCE.md
```

See [docs/EVIDENCE.md](docs/EVIDENCE.md): 450 of 450 reviews on generated safety cases match an independent
oracle, and every single-link break in the sample is handled correctly.

## Remove

Uninstall Redline from **Apps → Manage apps**. Redline keeps sign-offs and verdicts in Forge storage only (plus the
comments, labels and report pages it wrote, which stay in your site). The Worker behind Redline Reviewer stores nothing.
