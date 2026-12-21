# Redline: demo video

- **Video:** <https://youtu.be/o3jA427prZQ> (3:52, public, linked from Devpost)
- **Recorded:** 20 Dec 2026, from the live production app (version 4.24.0) and a real Claude Code run on BS-22.

The narration below is what the video says. It still describes the current version, with these additions since:

| In the video | In the current version |
|---|---|
| "One result is over a year old, so it doesn't count" | It also blocks approval until someone clicks **Accept: re-run before release**, by name |
| "Three hundred tests, every planted bug caught" | 399 tests, and 32 of 32 planted bugs caught |
| BS-22 is approved and "still valid" | True when recorded. Newer versions hash more of each review, so that approval no longer counts and the patch needs a new change request |
| Rovo's session with Redline Reviewer | The review comment was posted, but its chat session showed an error. Fixed on 21 Dec 2026 |
| Gate meter shows Test evidence "no failures" | The same change now shows "1 not current" |

To replay the agent run, follow [TESTING.md](../TESTING.md), step 10. The agent really edits
`sample-repo/src/charge/cutoff.c`, so restore it afterwards with `git checkout -- sample-repo/src/charge/cutoff.c`.

## Narration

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
