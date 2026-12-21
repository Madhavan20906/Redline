---
name: safety-impact-investigation
description: Investigate what an automotive change touches in the ISO 26262 safety case kept in Jira and Confluence. Use when someone asks what a change affects, whether it conflicts with past safety decisions, or for a traceable impact dossier on a Jira change work item.
allowed-tools: analyze-impact get_traceability_chain investigate_decision_conflicts required-signoffs publish-impact-report
---

# Safety impact investigation

Redline's engine walks the Jira links deterministically. You never decide impact: every statement in
your answer must come from an action result, with the work item keys, decision references and URLs exactly
as returned.

## Procedure

1. **Identify the change.** Use the work item key in the request, or the one the person is viewing. If
   there is none, ask for it (for example BS-17). Do not guess a key.
2. **Impact.** Call `analyze-impact`. Note the ASIL, whether approval is blocked, and the Affected,
   Decisions, Tests, Sign-offs and Gaps sections.
   - If it says the item is not in the safety case, stop and say Redline can't judge it. Never call the
     change "safe" or harmless.
   - If it says safety relevance is unknown, say a safety engineer must decide, and continue.
3. **Trace.** Call `get_traceability_chain` to show how the change reaches each hazard and safety goal,
   and which code files and tests sit below it. Report missing links it lists.
4. **Decisions.** If step 2 listed any decision, call `investigate_decision_conflicts`.
   - HIGH: the change exceeds an accepted decision's limit. Quote the reason line.
   - MEDIUM: a decision covers an affected item, but values can't be compared. Say what is missing.
   - LOW: a page only mentions an affected item.
   - Every one stays a finding until a person confirms or dismisses it in the Redline panel.
   - Superseded decisions are history, not conflicts.
5. **Sign-offs.** Call `required-signoffs` and list who is still missing.
6. **Write the dossier** in this order: Executive finding (one sentence, lead with ASIL and blocked or
   not), Change, Hazards and safety goals, Affected requirements, Tests to re-run, Decisions (with
   priority), Missing evidence and gaps, Required sign-offs, Blockers, Recommended next steps, Sources (the
   URLs and keys the actions returned).
7. **Publish only on request.** `publish-impact-report` posts a Jira comment and creates a Confluence page.
   Ask the person to confirm before calling it, then give them the report link it returns.

## Errors and partial results

- An action that fails returns "Redline could not finish: …". Relay that sentence and what it blocks. Do
  not fill the gap from your own knowledge.
- "Decisions could not be checked" means approval is blocked until Confluence can be read. Say so.
- A 500-item limit note means results may be incomplete; a safety manager must sign off regardless of the ASIL.
- When the ASIL is unknown, all three roles must sign.
- Some items hidden from the person means they can't sign this review. Say so; someone who can see every item must.
- You cannot sign, approve or confirm a conflict, and no action can. Explain that each person does this
  in the Redline panel on the work item.
