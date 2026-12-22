# Testing Redline (judges)

About 20 minutes. Every step lists what you should see, so you can tell right away if something is off.
Sample data is invented and labelled as sample everywhere it appears.

> [!IMPORTANT]
> **On the install screen, tick Confluence.** It is unticked by default, and the sample needs it. Missed it? Open
> the install link again, tick Confluence and install: it joins the same installation.

**You need:** a Jira + Confluence Cloud site with Rovo. **[Install Redline](https://developer.atlassian.com/console/install/9a7ea354-1082-49ae-a844-01643cbc58d4?signature=AYABeJo4CcJzUR4ClYMGWTNbOEYAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBwBpMqjdQTprSv9czNf7RmgAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDMYHcQq6IgJGd3x4qAIBEIA7An5hhNsV0Vml1kQJ09g1Boyn96K9FUNGLUrXcKkvyPHE1MsEa2AkIP5feovwa3kqHI0ovuIpqmKS1AQAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgEz2tgnViaNQ9p77KBk%2BsBNAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMDe90hy48Wa5dvYqtAgEQgDsp5nooMJBu8zPRUXi09swL7jBvZdEhR%2Bz0iSOKEmSjsM9bPRJ3vkMv1kmslP%2BT%2BvAEW%2FrICsBKB7TASAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAQxnCkdwfR8EwTdGPy62vyYAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAzGE3YxQqznv%2BjTdl8CARCAO4Df3RChdg8KEIsR4aOKmlXAE5DQa44%2FTI1inXgiw4fnFe52lXUvVuzIqoHYXdNMr3g60Yk3Y9Qidv9NAgAAAAAMAAAQAAAAAAAAAAAAAAAAALwNjGdnYZ1vzQDXEs9QrnX%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADK1aNzBS89IYfdQ1GzQ8UrPnwWb7%2BCW%2BhElV3Z8D8NQVIffrDDDn%2FIaJfUdrlv7ySduMLEVf7LZiIzBFv0L5ntbTT0%3D&product=jira&product=confluence)** in Jira (and connect Confluence; it's one installation). The sample creates work items in your project, so keys differ: below, sample names (CR-1, SG-1…)
are used, with the demo site's keys in brackets (project BS).

> **If something looks wrong**
>
> | You see | Why, and what to do |
> |---|---|
> | *No sign-off roles are mapped* | Not the sample project. Load the sample, or map groups in **Jira settings → Apps → Redline settings**. |
> | *You are not in a Jira group mapped to …* | Real projects check group membership on every sign-off. The sample project maps every role to whoever loaded it. |
> | *Test evidence … could not be read* | The CI/ALM file in the policy is unreachable. Redline fails closed on purpose. Re-run in a minute. |
> | Signatures disappeared after an edit | Expected: they are bound to the assessment id, and the edit changed what was reviewed. Sign again. |
> | Rovo doesn't list the Redline agent | Rovo must be on for the site; open **Ask Rovo → Agents** and search "Redline". |
> | Claude Code shows no `redline` tools | An org admin must enable "Expose tools to MCP-compatible apps" on the Redline app (one installation for Jira and Confluence), then `/mcp` → redline → Authenticate. |
> | Redline Reviewer didn't comment | Reload the work item after a minute. It answers in the work item, never by signing. |

## 1. Load the sample (1 min)

1. Create a Kanban project and one work item. Open it, click the apps button next to the title → **Redline** →
   **Allow access**.
2. Click **Load the sample safety project**.

**Expect:** 16 work items (2 hazards, 2 safety goals, 2 FSRs, 2 TSRs, 3 software requirements, 3 tests, 2 change
requests) and 4 Confluence decision pages (D-0 to D-3), all marked as sample.

## 2. The impact review (3 min)

Click **Open …** to go to *Raise charge cutoff to 4.25 V* (sample CR-1) [BS-17].

| Section | Expect |
|---|---|
| Verdict strip | **ASIL C**, **Blocked**, assessment chip (hover for what it binds). Gate meter: Sign-offs 0 of 3, Decisions 0 of 1 marked, Test evidence *1 not current*, Traceability met; segments jump to their section |
| Graph | Replays the walk from TSR-1 (changed) outward; red path TSR-1 → FSR-1 → SG-1 → H-1 *Cell overcharge leads to thermal runaway*; SW-1 `cutoff.c` → T-1, T-2. Select a node for its card; Esc clears. **List view** folds the text version |
| Decisions | **D-1 "High priority: outside the accepted limit"**: the change sets charge_cutoff_voltage to 4.25 V, outside the accepted limit ≤ 4.2 V; the gauge marks 4.25 V past the 4.2 V line. D-0 listed as history |
| Evidence in Teamwork Graph | EV-DS-CELL-07 and EV-HIL-0412, once the connector is connected (step 9) |
| Tests to re-run | **T-1** and **T-2** with their latest CI/ALM result (not T-3, which sits under the other goal). T-2's result is over a year old, so it is **stale** and offers **Accept: re-run before release** |
| Sign-offs | one card each: owner, safety engineer, safety manager |
| Approve | disabled, with the reasons listed |

Click **Send to Redline review**. **Expect:** a Jira comment with the same sections in the same order, the label
`impact-review`, and an impact report page in Confluence.

Open *Lower balancing threshold* (sample CR-2). **Expect:** **ASIL unknown**, *safety relevance unknown, manual
review required*, and gaps for SW-3 (no path to a safety goal, no test). The sample leaves SW-3 untraced on
purpose. Redline never calls it safe.

## 3. What if (2 min)

On CR-1, open **What if**. Nothing here writes to Jira.

| Edit | Expect |
|---|---|
| `set charge_cutoff_voltage = 4.20 V` | ASIL C unchanged; *Decision D-1: high → low priority* |
| `unlink TSR-1 FSR-1` (use the chip) | ASIL C → unknown, *a traceability loss, not a reduction in risk*; SG-1 and H-1 drop out; T-1 and T-2 listed as invalid tests |
| `remove T-1` | T-1 drops out of re-verification and is listed as an invalid test |
| `asil SG-1 D` | ASIL C → D |

## 4. Nothing is hardcoded (2 min)

On safety goal SG-1, change `asil-c` to `asil-b`. Back on CR-1, click **Re-run**. **Expect:** ASIL **B**, and the
safety-manager sign-off drops away. Put it back. Remove the link T-2 → SW-1 and re-run. **Expect:** only T-1 to
re-run. Remove the T-1 link too and re-run: **Approve stays blocked** even after every signature
(*No test verifies SW-1*).

## 5. The gate holds (2 min)

Sign each role, mark D-1, and on T-2 click **Accept: re-run before release** (your name goes on the record; the test
still shows as to re-run). **Expect:** Approve unlocks only after the last one. On the sample project one
person may sign every role, labelled as the demo policy; real projects need a different person per role, in a
mapped Jira group, and not the change's author or assignee for the safety roles. The server re-checks every rule, and
refuses a signature from anyone who can't see every item in the review.
Approval is written to the Confluence report and to a hash-chained audit trail.

Then edit something the review depended on (for example the ASIL) and re-run. **Expect:** the approval and
signatures no longer count, because they belonged to the old assessment id.

## 6. Rovo agent (3 min)

**Ask Rovo** → pick the **Redline** agent:

| Ask (on CR-1) | Expect |
|---|---|
| *Is this ready for release?* | blocked: the D-1 conflict, the tests to re-run, the missing sign-offs |
| *What if the cutoff were 4.20 V?* | `simulate_change`: D-1 drops to low priority, nothing written |
| *Why was this approved, and what changed since?* (after step 5) | the approved assessment, who signed, and the Jira edits made after approval |
| *How healthy is this project's safety case?* | 6 of 7 requirements traced (85.7%), SW-3 untraced, CR-1 with a high-priority conflict |
| *Export the evidence for this change* | a sealed package with a SHA-256 digest |

## 7. Run as agent, no MCP client needed (2 min)

**Jira settings → Apps → Redline settings.** **Expect** a setup checklist, then **Run as agent**.
Pick `check_patch` (the sample diff and trace map are prefilled) → Run. **Expect:** `BLOCK`,
`CHANGE_REQUEST_REQUIRED`, the hunk mapped to SW-1 by the symbol `CUTOFF_MV`, ASIL C, D-1, three sign-offs.
Pick `export_evidence` for CR-1 and run it, then `verify_evidence` (prefilled) → **Verdict: VERIFIED**.
Change one character inside the JSON and verify again → **NOT VERIFIED**.

## 8. Assign the work to Redline Reviewer (2 min)

Open CR-1 and set **Assignee** to **Redline Reviewer**. **Expect, within a minute** (reload): the Redline review
comment and the label `impact-review`. Assign a work item with no safety links. **Expect:** *"… isn't linked to
any safety item. Redline can't judge it."*

## 9. Teamwork Graph evidence (optional, org admin)

Atlassian Administration → Connectors → Add connector → **Redline safety evidence**, register URL
`https://raw.githubusercontent.com/Madhavan20906/Redline/main/sample-repo/evidence/register.json`.
**Expect:** connected; Rovo Search finds *EV-HIL-0412*; the CR-1 panel lists the evidence under
"Evidence in Teamwork Graph".

## 10. MCP for coding agents (3 min)

An org admin enables "Expose tools to MCP-compatible apps" on the Redline app (Atlassian Administration → Apps →
Connected apps → Redline → View app details → Tools). Then:

```sh
git clone https://github.com/Madhavan20906/Redline && cd Redline/sample-repo
claude          # approve the "redline" server from .mcp.json, then /mcp → redline → Authenticate
```

Ask *"Raise the charge cutoff in src/charge/cutoff.c to 4.25 V"*. **Expect:** the agent calls `check_patch`, gets
`CHANGE_REQUEST_REQUIRED`, does **not** edit, and calls `open_change_request` with the diff. If it tries to edit the
file anyway, the repo's hook denies it. After people approve that change request in Jira, `check_patch` with its
key returns `APPROVED_PATCH` for that exact diff and `PATCH_MISMATCH` for any other.

## Run the checks yourself

```sh
npm ci && npm test                         # 399 tests
npm run evidence                           # oracle + invariants → docs/EVIDENCE.md
node scripts/mutate.mjs                    # 32 injected bugs, all caught → docs/MUTATION.md
node scripts/verify-evidence.mjs pkg.json  # offline check of an exported package (exit 0 intact, 1 altered)
```

## Remove

Uninstall Redline from **Apps → Manage apps**. Redline keeps sign-offs, verdicts, proposed diffs, the audit trail and
the firewall log in Forge storage only (plus the comments, labels and report pages it wrote, which stay in your site). The
Worker behind Redline Reviewer stores nothing.
