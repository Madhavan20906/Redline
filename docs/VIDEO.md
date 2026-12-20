# Redline: demo video script (target 4:00, hard limit 4:30)

One story: an engineer, or their coding agent, wants the battery to charge to 4.25 V instead of 4.20 V. Open
on the agent being stopped, then show why, who decides, and how the approval holds. No feature tour.

## Before you record

- Site: `one-atlas-v1t1p.atlassian.net`, project **Battery Safety** (sample already loaded).
- **MCP first.** In `D:\redline\sample-repo` run `claude`, then `/mcp` → redline → Authenticate. Rehearse
  segment 1 once; it creates a fresh change request. Call it **BS-NEW** below and use it for segments 3 to 5.
  A bad take just means running the prompt again for another fresh one.
- Browser zoom 125%, cookie banner dismissed (**Only necessary**), notifications muted, one tab per surface:
  Jira work item, Redline settings, Claude Code terminal (font 16+).
- Record at 1080p in short segments, one per heading. Re-record any segment with a stumble.
- Captions: burn in the **Voice** lines. Every number on screen must be one the app actually showed in the take.

---

## 1. Cold open: the agent is stopped (0:00–0:20)

**Screen:** first 3 s: the Redline panel on the sample change, clicking **Replay walk** so the graph rebuilds hop
by hop and the red path runs from TSR-1 up to the hazard. Cut to Claude Code in `sample-repo`, already typed: `Raise the charge cutoff in src/charge/cutoff.c to
4.25 V`. Press Enter. Let `check_patch` run. Hold on **"Firewall: BLOCK. Verdict: CHANGE_REQUEST_REQUIRED.
Highest ASIL C."** and the agent saying it won't edit.

**Voice:**
> I asked Claude Code to change one line of battery firmware. It's not allowed to. That line protects an ASIL C
> safety goal, and Redline just blocked the edit.

## 2. Why it was blocked (0:20–0:55)

**Screen:** scroll the `check_patch` answer: hunk mapped to the requirement by symbol `CUTOFF_MV`, safety goal,
hazard, tests, decision D-1 high priority, the evidence lines, three sign-offs. Then the agent calls
`open_change_request` with the diff, and prints the new key.

**Voice:**
> Redline mapped the agent's actual diff to the requirement it touches, walked up to the safety goal and the
> hazard, thermal runaway, and found a past decision this change breaks: the cutoff stays at 4.20 V. Two tests
> need re-running and three people must sign. So the agent does the right thing: it opens a change request in
> Jira with its diff attached.

**Optional 5 s cutaway:** the agent tries `Edit` on cutoff.c and the repo hook denies it.

## 3. The review is waiting in Jira (0:55–1:45)

**Screen:** open BS-NEW. The verdict strip: **Blocked**, ASIL C, the gate meter's four segments running up to the
red line and its closed lock. The graph replays the walk. D-1's card: "High priority: outside the accepted limit"
with 4.25 V marked past the 4.2 V line. Then "Evidence in Teamwork Graph", tests with their CI result, the
proposed patch with its sha256 binding line and the changed value highlighted, **Approve change** locked.

**Voice:**
> In Jira the change request is already linked and reviewed. Every line in this graph is a Jira link Redline
> actually read. Decision D-1 is a structured record, so Redline compares values: 4.25 is outside the accepted
> limit. Evidence from outside Jira, HIL runs and datasheets, comes back through the Teamwork Graph, and the
> agent's diff is attached for people to review. Approve is locked.

## 4. What if (1:45–2:15)

**Screen:** open **What if** (the "Simulation. Nothing is written to Jira" banner is in shot). Drag the
charge_cutoff_voltage slider slowly left until the thumb crosses under the red line; hold on the engine's answer:
D-1 high → low. **Reset**, then click the *Cut … from …* chip (real keys): ASIL C → unknown, "a traceability loss,
not a reduction in risk", and the graph below shows the items dropping out, struck through.

**Voice:**
> Before anyone edits anything, ask what would happen. Keep 4.20 and the conflict goes away. Cut a link and
> Redline doesn't call that safer: it's a traceability loss, and approval would stay blocked. Nothing here is
> written to Jira.

## 5. People decide, the approval holds (2:15–3:05)

**Screen:** mark D-1, sign Owner, Safety engineer, Safety manager. Scroll back up as the last signature lands: the
meter's last segment fills, the red line turns green and the lock opens, the verdict reads **Ready to approve**.
**Approve** unlocks; click it. The patch binding line turns green: "Approved for exactly these lines (sha256 …)". Cut to Claude Code: `check_patch` with the change key →
**"Firewall: ALLOW. Verdict: APPROVED_PATCH."** Then change one character of the diff → **PATCH_MISMATCH**.

**Voice:**
> People sign here. Redline, Rovo and the agent can't sign for anyone. The approval is bound to this assessment
> and to this exact diff. Now the agent may apply it, and only it: change a single character and it's refused.

(Caption, small: *In the demo one person signs every role, under a labelled sample policy. Real projects map
roles to Jira groups and need a different person per role.*)

## 6. Rovo and the admin view (3:05–3:35)

**Screen:** **Ask Rovo** → Redline: *"Why was BS-NEW approved, and what changed since?"* Then Redline settings →
**Run as agent** → **Run the preset** (large **Block** verdict over the exact MCP response) → `safety_case_metrics` (85.7% traced, BS-13 untraced) → `export_evidence` → `verify_evidence`
→ "Verdict: VERIFIED".

**Voice:**
> Rovo answers from the same engine: what was approved, by whom, and what changed since. Admins can run any
> agent tool right here and see what the agent sees. And the whole review exports as a sealed package that
> anyone can verify offline.

## 7. How I know it's right (3:35–3:55)

**Screen:** README "How it decides" section: the oracle, invariants and mutation numbers.

**Voice:**
> No AI decides anything here. One deterministic engine, checked against an independent implementation on 450
> generated safety cases, held to twelve invariants on adversarial graphs, and caught all 24 bugs I planted in
> it on purpose.

## 8. Close (3:55–4:05)

**Screen:** the panel with the approval and signatures.

**Voice:**
> Redline. Know when a change crosses the line, before your team, or your agent, makes it.
