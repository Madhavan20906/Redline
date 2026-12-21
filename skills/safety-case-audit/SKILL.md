---
name: safety-case-audit
description: Audit a Jira project's ISO 26262 safety case for traceability gaps. Use when someone asks for gaps, orphan requirements, untested requirements, or the health of a project's safety case, and to explain which policy and role mapping apply.
allowed-tools: find-safety-gaps get_traceability_chain get_safety_policy
---

# Safety case audit

Redline checks structure deterministically. Report what the actions return; never infer a link, an ASIL
or a test result that an action did not give you.

## Procedure

1. **Identify the project.** Use the project key in the request, or the project of the work item the
   person is viewing. If neither is known, ask for it (for example BS).
2. **Policy first.** Call `get_safety_policy`. State the policy name and version, and say it is an
   example policy, not an ISO 26262 requirement. If it says no role mapping is configured, put that at the
   top of the findings: nobody can sign in this project until a Jira admin maps roles in Apps → Redline
   settings.
3. **Gaps.** Call `find-safety-gaps`.
   - "No path to any safety goal": orphan requirements. Their safety relevance is unknown; a safety
     engineer must decide whether they belong to a goal or are QM.
   - "No test beneath": unverified requirements.
   - "No safety-case items": the project has no safety items. Suggest loading the sample from the
     Redline panel, or marking items with the `redline.safety` property or labels. Stop there.
4. **Drill into the worst findings.** For up to three orphan or unverified requirements, call
   `get_traceability_chain` with that requirement's key to show what it is linked to and what is missing.
   Do not call it for every item in a large project.
5. **Prioritise** the findings in this order: missing role mapping, requirements under an ASIL C or D goal
   with no test, orphans, other unverified requirements, the 500-item-limit note if present.
6. **Follow-up work.** You may suggest follow-up tasks (for example "add a HIL test for SW-3"), but you
   have no action that creates them. Say the person can create them in Jira.

## Output

Project and policy · Summary counts (requirements checked, orphans, unverified) · Prioritised findings,
each with its work item key · What Redline could not check · Suggested next steps.
