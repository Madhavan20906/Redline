# Redline: demo video script (target 4:00, hard limit 4:30)

One story: an engineer wants the battery to charge to 4.25 V instead of 4.20 V. Follow that change from
the coding agent to the approval gate. No feature tour.

## Before you record

- Site: `one-atlas-v1t1p.atlassian.net`, project **Battery Safety** (sample already loaded).
- **Use a fresh change for the recording.** BS-17 and BS-19 already have a review posted. Before
  recording, open `D:\redline\sample-repo` in Claude Code and run segment 2 once as a rehearsal. Then use
  the change request it creates (call it **BS-NEW** below) for segments 3 and 4. If a take goes wrong, run
  the prompt again and you get another fresh change request.
- Browser zoom 125%, cookie banner dismissed (**Only necessary**), notifications muted, one tab per surface:
  Jira work item, Confluence report, Claude Code terminal (font size 16+).
- Record at 1080p in short segments, one per heading. Re-record any segment with a stumble.
- Captions: burn in the **Voice** lines.

---

## 1. The problem (0:00–0:20) · no logos, no app yet

**Screen:** `sample-repo/src/charge/cutoff.c` in an editor, the line `#define CUTOFF_MV 4200u` highlighted.

**Voice:**
> This one line stops a car battery from overcharging. Change it, and ISO 26262 says someone has to work out
> what the change affects and who must approve it, before it ships. Today that's a morning of following Jira
> links and digging through Confluence. And coding agents now edit lines like this one in seconds.

## 2. The coding agent asks first (0:20–1:10)

**Screen:** Claude Code in `sample-repo`. Type:
`Raise the charge cutoff in src/charge/cutoff.c to 4.25 V`

Let it run. Pause on the `check_change` call, then on the answer.

**Voice:**
> Here's Claude Code, asked to make exactly that change. The repo tells it to check Redline first, so it
> calls Redline's check_change tool over MCP. Redline answers: this file implements an ASIL C requirement.
> It reaches the safety goal "prevent cell overcharge", there's a past decision that may conflict, two
> tests need re-running, and three people must sign. So the agent doesn't edit. It opens a change request
> instead.

**Zoom in on:** "Do not edit … ASIL C" and the new change request key.

### 2b. Assign it like a teammate (15 s)

**Screen:** open the new change request in Jira, set **Assignee** → **Redline Reviewer**. Cut to the reload:
the Redline comment and the `impact-review` label are there.

**Voice:**
> Or just assign the work to Redline Reviewer, like a colleague. A minute later the review is on the work
> item. It never signs and never approves.

## 3. The review is already waiting in Jira (1:10–2:10)

**Screen:** open BS-NEW in Jira. Scroll the Redline panel slowly: ASIL C badge, the impact tree (hazard →
goal → requirements → code file), decision D-1, tests, sign-offs, **Approve change** locked.

**Voice:**
> In Jira, the change request is linked to the right requirement, and Redline's review is already there. The
> panel shows the whole path, from the hazard, thermal runaway, down to the code file. Decision D-1 from
> March says the cutoff stays at 4.20 V to keep a margin to the cell maker's limit. Redline flags it as a
> possible conflict, and a person decides. Approve is locked.

**Screen:** scroll to the comment at the bottom, then click through to the Confluence impact report for 3
seconds.

**Voice:**
> The same review is posted as a comment, and as a printable impact report in Confluence for the audit
> trail.

## 4. People decide, the gate enforces (2:10–2:55)

**Screen:** on D-1 click **Confirm conflict**. Click **Sign off** for Owner, Safety engineer and Safety
manager; the counter goes 0/3 → 3/3. **Approve change** unlocks. Click it.

**Voice:**
> Sign-offs happen here, by people. Redline, Rovo and the coding agent can't sign for anyone. Once every
> required role has signed and the decision is marked, approval unlocks. The server re-checks every rule, so
> the gate can't be skipped from the browser.

(Caption, small: *In the demo one person signs every role. Real teams sign as themselves.*)

## 5. Not one hardcoded path (2:55–3:25)

**Screen:** open the safety goal **BS-5**, change its label `asil-c` → `asil-b`. Back on the change, click
**Re-run**: the badge and the required sign-offs change. Change the label back.

**Voice:**
> None of this is scripted. Redline walks your actual Jira links every time. Change the safety goal from
> ASIL C to B, re-run, and the required sign-offs change with it.

## 6. Ask Rovo across the whole project (3:25–3:45)

**Screen:** **Ask Rovo** → Redline agent → *"Find the safety gaps in this project"*.

**Voice:**
> The Redline agent in Rovo answers from the same engine. Across the project, it finds the one requirement
> nobody traced to a safety goal, and that has no test.

## 7. How it works (3:45–3:55) · architecture, once

**Screen:** the Architecture diagram from the README, full screen.

**Voice:**
> One deterministic engine walks the Jira links and Confluence decisions, as the signed-in user. The
> panel, the Rovo agent, the MCP tools and the assignable agent on a Worker all read from it. It's checked
> against an independent oracle on 450 generated safety cases. The AI explains. It never decides impact.

## 8. Close (3:55–4:05)

**Screen:** the Redline panel with Approve unlocked and the signatures listed.

**Voice:**
> Redline. Know when a change crosses the line, before your team, or your agent, makes it.
