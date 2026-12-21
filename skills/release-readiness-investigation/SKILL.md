---
name: release-readiness-investigation
description: Decide whether a safety-relevant Jira change is ready for a person to approve, and why not. Use when someone asks if a change can proceed, ship or be released, or for a release-readiness dossier with blockers, sign-offs, decision verdicts and test results.
allowed-tools: validate_release_readiness investigate_decision_conflicts required-signoffs get_safety_policy
---

# Release readiness investigation

The gate lives on the server. `validate_release_readiness` reads it exactly as the Redline panel does.
You report it; you never override it, and READY_FOR_HUMAN_APPROVAL still needs a person to approve.

## Procedure

1. **Identify the change** (work item key from the request or the page). Ask if missing.
2. **Read the gate.** Call `validate_release_readiness`. The first line gives the status:
   - APPROVED: say who approved it. Done.
   - NOT_IN_SAFETY_CASE: Redline can't judge it; normal review applies. Never call it safe.
   - READY_FOR_HUMAN_APPROVAL: every required role signed against the current assessment, every
     decision was reviewed, and every test has a result that counts or an accepted re-run. A person with a required role approves in the panel.
   - BLOCKED: list each line under "Blockers:", unchanged.
   - "Before release:" lines don't block approval. They are what people still owe before the change ships, such as
     a test someone accepted to re-run. Always list them, and never call the change released or finished.
3. **Freshness.** If the result has a "Changed since people signed" line, the safety case changed after
   sign-off began: those sign-offs no longer count and must be given again. Quote what changed.
4. **Decisions.** If any decision is unreviewed or a conflict is confirmed, call
   `investigate_decision_conflicts` and give the priority and reason for each. A confirmed conflict means
   the change contradicts an accepted decision; it must be resolved (decision superseded, or change
   revised) before release.
5. **Sign-offs.** If roles are missing, call `required-signoffs` to name who should sign. If the result
   says no roles are mapped, call `get_safety_policy` and explain that a Jira admin must map roles first.
6. **Tests.** Name each test and its state. A failed or unreadable result blocks approval. A missing or
   out-of-date one blocks it until someone in a required role accepts, in the panel, that the test is re-run
   before release. Say who accepted it; it still has to be re-run.

## Dossier

Status (one line) · Assessment id and policy version · Blockers (numbered) · Before release · Sign-offs · Decisions and
verdicts · Tests and last results · Gaps · What changed since sign-off · Next steps for each blocker ·
Sources. Use the keys and the JSON Data line exactly as returned; never invent a status.

You cannot sign, approve, confirm a conflict, accept a re-run or mark a test passed. Tell the person who can, and where.
