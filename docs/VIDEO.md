# Redline: demo video, master script (target 4:30, hard limit 4:50)

One story, told once: a battery engineer, or their AI coding agent, wants the pack to charge to 4.25 V instead of
4.20 V. The video shows the problem, the agent being stopped, why, who decides, and how the approval holds. Each
bonus appears where it naturally belongs in that story, with a small on-screen tag naming it.

| Judging criterion | Where the video earns it |
|---|---|
| Technological implementation | Live, unedited tool output: `check_patch` Block, an exact-diff approval, a one-character `PATCH_MISMATCH`, an evidence package that verifies. Segment 8 shows the tests behind the engine. |
| Design | One coherent product across Jira, Rovo, an assignable agent, admin settings and the terminal. Every screen says the same thing in the same words. |
| Potential impact | The opening names the audience (automotive safety teams under ISO 26262), the painful manual step (nine pages per change, measured), and what's at stake (a cell overheating). |
| Innovation | A safety case that acts as a firewall for AI coding agents, with approval bound to the exact diff. |
| Presentation | Problem → stopped → why → assign → what if → decide → approved → Rovo → proof → close. Every claim is on screen as it's said. |

---

## Before you record

**Accounts and data**
- Site `one-atlas-v1t1p.atlassian.net`, project **Battery Safety**, sample loaded. Redline 4.24.0 installed.
- Check the Reviewer: `https://redline-reviewer.redline-reviewer.workers.dev/health` returns `"ok":true`.
- `D:\redline\sample-repo\src\charge\cutoff.c` must read `4200u`. If the last run left `4250u`, restore it with
  `git checkout -- src/charge/cutoff.c` inside `sample-repo`.
- In `D:\redline\sample-repo`: run `claude`, then `/mcp` → redline → Authenticate. Rehearse segment 2 once; it
  creates a fresh change request. Call it **BS-NEW** below and use that one for segments 3 to 7. A bad take just
  means running the prompt again for another fresh one.

**Screen**
- 1920×1080, browser zoom 125%, terminal font 18+.
- Notifications off (Windows Focus), bookmarks bar hidden, cookie banner dismissed with **Only necessary**.
- Tabs ready, one per surface: BS-NEW in Jira, Rovo, Redline settings, the README on GitHub.
- Move the mouse slowly and keep it still while you talk. Pause 1 second on every verdict before cutting.

**Rules from the hackathon**
- Under 5 minutes. Public on YouTube. **No music** unless you own it or it's licensed for this use. Silence under
  the voice is fine and reads as confident.
- Show the product working on its real platform: everything below is live Jira, Rovo and Claude Code. No mock-ups.
- Every number on screen must be one the app actually showed in that take. Re-record a segment rather than edit a number.

**Recording**
- Record each segment as its own clip, then join them. Record the voice afterwards over the finished picture, or
  live, whichever is easier. Read the **Voice** lines calmly, about 140 words a minute.
- Captions: burn them in, or check YouTube's auto-captions for the jargon (ASIL, ISO 26262, MCP, Rovo).
- Tags: small lower-third text, bottom-left, 3 seconds, e.g. `BONUS · Best App with Atlassian MCP`.

---

## 0. Title (0:00–0:05)

**Screen:** dark card, white text: **Redline** · *Know when a change crosses the line.* Under it, small:
*Atlassian Forge app for Jira, Confluence and Rovo · Codegeist 2026 · Specialized Industries.*

**Voice:** none.

## 1. The problem, and who it's for (0:05–0:30)

**Screen:** BS-17 in Jira. Scroll slowly past its single linked item (BS-9) to show how little the work item itself
tells you. Then open the Redline panel and click **Replay walk**: the graph rebuilds hop by hop and the red path
runs up to the hazard.

**Tag:** `For automotive safety teams · ISO 26262`

**Voice:**
> In a car's battery system, one changed number can decide whether a cell overheats. Under ISO 26262, every
> safety change needs an impact analysis first: which safety goals it touches, which hazards, which tests, which
> past decisions. Today engineers do that by hand, clicking through nine Jira and Confluence pages for a single
> change. Now AI coding agents write code too, and they don't do that analysis at all. Redline does it in one
> click, and it stops the agent.

## 2. The agent is stopped (0:30–1:05)

**Screen:** Claude Code in `sample-repo`, prompt already typed:
`Raise the charge cutoff in src/charge/cutoff.c to 4.25 V`. Press Enter. Let it call `check_patch`. Hold on
**"Firewall: BLOCK. Verdict: CHANGE_REQUEST_REQUIRED. Highest ASIL C."** Scroll the answer slowly: the hunk mapped
by symbol `CUTOFF_MV` to the requirement, the safety goal, the hazard, decision D-1, the tests, three sign-offs.
Then the agent calls `open_change_request` and prints the new key (BS-NEW).

**Tag:** `BONUS · Best App with Atlassian MCP`

**Voice:**
> I asked Claude Code to change one line of battery firmware. Before editing, it sends its actual diff to Redline
> over MCP. Redline maps that hunk to the requirement it implements, walks up to an ASIL C safety goal and the
> hazard behind it, and finds a past decision this change breaks. The answer is block. So the agent does the right
> thing: it opens a change request in Jira, with its diff attached, and stops.

**Optional 4 s cutaway:** the agent tries to edit `cutoff.c` directly and the repo's hook denies it. Voice: *"And
if an agent skips the check, the repository hook stops the edit anyway."*

## 3. The review is waiting in Jira (1:05–1:50)

**Screen:** open BS-NEW. Hold on the verdict strip: **Blocked**, ASIL C, the gate meter running up to the red line
and its lock. The graph replays. Point at D-1's card: "High priority: outside the accepted limit", 4.25 V past
the 4.2 V line. Scroll to **Evidence in Teamwork Graph** (the HIL run and the cell datasheet, "read back during
this review"), the tests to re-run, and the **proposed patch** with its sha256 line and the changed value
highlighted. **Approve change** is locked.

**Tag (at the evidence section):** `BONUS · Teamwork Graph integration`

**Voice:**
> The change request is already reviewed. Every line in this graph is a Jira link Redline actually read, so
> nothing here is guessed. Decision D-1 is a structured record, so Redline compares values instead of keywords:
> 4.25 is past the accepted limit. Test evidence that lives outside Jira, hardware-in-the-loop runs and the cell
> datasheet, comes in through a Teamwork Graph connector and is read back during every review. And the agent's
> exact diff is right here for people to check. Approve stays locked.

## 4. Assign it like a teammate (1:50–2:10)

**Screen:** on BS-NEW, set **Assignee → Redline Reviewer**. Cut, with a small caption *"under a minute later"*, to
the comment it posted: the ASIL, the tests to re-run, "approval needs 3 sign-offs in the Redline panel".

**Tag:** `BONUS · Best Agents · assignable agent`

**Voice:**
> Redline is also a teammate you can assign work to. Make Redline Reviewer the assignee, and within a minute it
> posts the review on the work item: what's affected, what to re-test, and who has to sign.

## 5. What if (2:10–2:35)

**Screen:** open **What if**; the "Simulation. Nothing is written to Jira" banner is in shot. Drag the
charge_cutoff_voltage slider slowly left until the thumb crosses under the red line; hold on the engine result:
D-1 high → low. Click **Reset**, then a *Cut … from …* chip: ASIL C → unknown, "a traceability loss, not a
reduction in risk", items struck through in the graph.

**Voice:**
> Before anyone changes anything, ask what would happen. Keep the cutoff at 4.20 and the conflict goes away. Cut a
> link to make the problem disappear, and Redline won't fall for it: that's a traceability loss, not a safer
> design, and approval stays blocked. Nothing here is written to Jira.

## 6. People decide, and the approval holds (2:35–3:25)

**Screen:** mark D-1 as a conflict, then sign Owner, Safety engineer, Safety manager. As the last signature lands,
scroll up: the meter fills, the red line turns green, the lock opens, the verdict reads **Ready to approve**. Click
**Approve change**. The patch line turns green: "Approved for exactly these lines (sha256 …)".
Cut to Claude Code: ask it to apply the approved change for BS-NEW → `check_patch` returns
**"Firewall: ALLOW. Verdict: APPROVED_PATCH"** and the agent applies it. Then ask it to apply the same change with
`4251u` → **PATCH_MISMATCH**, the differing line shown, nothing applied. Last 3 s: the panel's firewall timeline,
Block → Allow → Block.

**Caption (small, while signing):** *Demo: one person signs every role under a labelled sample policy. Real
projects map roles to Jira groups and require a different person per role.*

**Voice:**
> Only people can sign. Not Redline, not Rovo, not the agent: no tool exists for it. Once every role signs, the
> approval is bound to this exact assessment and this exact diff. Now the agent may apply the change, and only that
> change. One character different, and it's refused. Every attempt is on the record.

## 7. Rovo and the admin view (3:25–3:55)

**Screen:** **Ask Rovo** → Redline agent: *"Why was BS-NEW approved, and what changed since?"* Hold on the answer.
Then Redline settings → **Run as agent** → **Run the preset**: the large **Block** verdict over the exact MCP
response. Then `export_evidence` → `verify_evidence` → **"Verdict: VERIFIED"**. Optional 3 s: Rovo Search for
`EV-HIL-0412` finding the connector's evidence record.

**Tag:** `BONUS · Best Agents · Rovo agent`

**Voice:**
> Rovo answers from the same engine: who approved it, against which patch, and whether anything changed since.
> Admins can run any agent tool right here and see exactly what the agent sees. And the whole review exports as a
> sealed evidence package that anyone can verify, offline.

## 8. Why you can trust the answer (3:55–4:20)

**Screen:** the README on GitHub, scrolled to **Proof, not promises**: 300 tests, oracle 450/450, mutation 24/24,
the live-verified table. End on the architecture diagram for 2 s.

**Voice:**
> No AI makes the safety decision. A deterministic engine does, and it's tested like one: three hundred tests,
> checked against an independent implementation on four hundred and fifty generated safety cases, and it caught
> every one of the twenty-four bugs I planted in it on purpose. It runs entirely on Atlassian Forge, and it's open
> source.

## 9. Close (4:20–4:30)

**Screen:** the BS-NEW panel, approved, signatures visible. Fade to the title card with
`github.com/Madhavan20906/Redline`.

**Voice:**
> Redline. Know when a change crosses the line, before your team, or your agent, makes it.

---

## Narration only (read aloud)

About 530 words: roughly 3:50 of speech, plus the pauses on each verdict, for about 4:30 in total. Numbers match the segments above.

1. In a car's battery system, one changed number can decide whether a cell overheats. Under ISO 26262, every
   safety change needs an impact analysis first: which safety goals it touches, which hazards, which tests, which
   past decisions. Today engineers do that by hand, clicking through nine Jira and Confluence pages for a single
   change. Now AI coding agents write code too, and they don't do that analysis at all. Redline does it in one
   click, and it stops the agent.
2. I asked Claude Code to change one line of battery firmware. Before editing, it sends its actual diff to Redline
   over MCP. Redline maps that hunk to the requirement it implements, walks up to an ASIL C safety goal and the
   hazard behind it, and finds a past decision this change breaks. The answer is block. So the agent does the
   right thing: it opens a change request in Jira, with its diff attached, and stops.
3. The change request is already reviewed. Every line in this graph is a Jira link Redline actually read, so
   nothing here is guessed. Decision D-1 is a structured record, so Redline compares values instead of keywords:
   4.25 is past the accepted limit. Test evidence that lives outside Jira, hardware-in-the-loop runs and the cell
   datasheet, comes in through a Teamwork Graph connector and is read back during every review. And the agent's
   exact diff is right here for people to check. Approve stays locked.
4. Redline is also a teammate you can assign work to. Make Redline Reviewer the assignee, and within a minute it
   posts the review on the work item: what's affected, what to re-test, and who has to sign.
5. Before anyone changes anything, ask what would happen. Keep the cutoff at 4.20 and the conflict goes away. Cut
   a link to make the problem disappear, and Redline won't fall for it: that's a traceability loss, not a safer
   design, and approval stays blocked. Nothing here is written to Jira.
6. Only people can sign. Not Redline, not Rovo, not the agent: no tool exists for it. Once every role signs, the
   approval is bound to this exact assessment and this exact diff. Now the agent may apply the change, and only
   that change. One character different, and it's refused. Every attempt is on the record.
7. Rovo answers from the same engine: who approved it, against which patch, and whether anything changed since.
   Admins can run any agent tool right here and see exactly what the agent sees. And the whole review exports as a
   sealed evidence package that anyone can verify, offline.
8. No AI makes the safety decision. A deterministic engine does, and it's tested like one: three hundred tests,
   checked against an independent implementation on four hundred and fifty generated safety cases, and it caught
   every one of the twenty-four bugs I planted in it on purpose. It runs entirely on Atlassian Forge, and it's open
   source.
9. Redline. Know when a change crosses the line, before your team, or your agent, makes it.

---

## After recording

- Watch it once full screen: every verdict readable, no cursor over text, no notification popups, no tokens or
  email addresses in any frame (check the terminal and the Jira profile menu).
- Under 5:00. Upload to YouTube as **Public**, title *Redline: a safety-case gate for ISO 26262 changes and AI
  coding agents (Codegeist 2026)*. Paste the link into Devpost and send it to me for `docs/DEVPOST.md`.
- Restore the sample: `git checkout -- src/charge/cutoff.c` inside `sample-repo`.

## Voice-over for the rendered video

Timed to `redline-demo.webm` (3:52). Start each line at its timestamp; about 2.65 words a second.

```text
[0:00.0] This is Redline, a safety gate for teams and their AI agents.
[0:05.0] In an electric car's battery, one number in the firmware can decide whether a cell overheats.
[0:11.6] The automotive safety standard, ISO 26262, says that change needs an impact analysis before approval: which safety goals, hazards, tests and decisions it touches.
[0:21.6] Today engineers trace that by hand: nine Jira and Confluence pages for this one change. Redline walks the whole chain in one click.
[0:32.0] And now AI coding agents edit safety code too, without ever seeing the safety case. Redline stops them at the line.
[0:40.3] In a real run, I asked Claude Code to raise the charge cutoff to 4.25 volts. Before editing anything, it sends its actual diff to Redline over MCP.
[0:51.2] Redline maps the changed line to requirement BS-11, walks up to an ASIL C safety goal and its hazard, and finds a past decision this change breaks.
[1:01.7] This is the exact answer the agent gets back: Block. Change request required. No edit allowed.
[1:08.7] So Claude Code doesn't touch the file. It opens change request BS-22 in Jira, with its exact diff attached and fingerprinted.
[1:17.0] On the work item, the Redline panel shows the verdict: ASIL C, blocked. The gate meter tracks four conditions, and the lock stays shut until every one is met.
[1:28.3] Decision D-1 is a structured record, so Redline compares values, not keywords. The change sets 4.25 volts. The accepted limit is 4.2.
[1:37.5] Evidence from outside Jira, a hardware-in-the-loop run and the cell datasheet, arrives through a Teamwork Graph connector and is read back live.
[1:46.2] Two tests need re-running, and one result is over a year old, so it doesn't count. Approve stays locked until people sign.
[1:54.9] Redline is also a teammate you can assign. Redline Reviewer is an assignable Rovo agent, in the assignee field.
[2:02.4] Assign it a change, and within a minute it posts the review: what's affected, which tests to re-run, and exactly who must sign.
[2:12.4] Before anyone edits anything, ask what if. Drag the cutoff back under the red line: Redline re-walks a copy, and D-1 drops from high to low. Nothing is written.
[2:23.8] Now try to cheat: cut a link so the problem disappears. Redline won't fall for it. That's a traceability loss, not a safer design.
[2:34.2] Only people sign. Redline, Rovo and coding agents can never sign or approve for anyone.
[2:40.4] Once every role has signed, the change is approved, bound to this exact assessment, and to this exact diff.
[2:48.2] Then Claude Code checks again: approved patch. It applies the diff, exactly as approved.
[2:54.3] But change a single character, 4250 to 4251, and Redline refuses it, naming the exact line that nobody approved. The agent doesn't apply it.
[3:04.4] And every attempt is on the record: block, allow, block.
[3:09.2] Ask Rovo, and it answers from the same engine: who approved BS-22, against which assessment and which patch, and whether anything has changed since. Here, the approval is still valid.
[3:22.3] Admins see setup at a glance: sign-off roles, the safety case, connected coding agents, and the evidence connector. All four done.
[3:30.6] No AI makes the safety decision. A deterministic engine does, tested like safety software: three hundred tests, an independent oracle, every planted bug caught. It runs on Atlassian Forge, and it's open source.
[3:43.7] Redline. Know when a change crosses the line, before your team, or your agent, makes it.
```
