# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Functional-safety engineers and safety managers at automotive OEMs, tier-1 suppliers and EV/BMS makers who keep
their ISO 26262 safety case in Jira and Confluence. Their job, inside a Jira work item: decide whether a proposed
change may proceed, what it reaches in the safety case, what must be re-verified, and who has to sign.

Secondary: Codegeist 2026 judges, who see the panel for about ten seconds and in a demo video. The panel must read
instantly for them without becoming demo-only: everything shown is the engine's real answer.

## Product Purpose

Redline gates safety-relevant changes by their impact on the safety case. A deterministic graph walk goes from the
change up to safety goals and hazards and down to requirements, code and tests; it checks past decisions, test
results and gaps, and keeps Approve locked until the required people have signed that exact assessment. The same
engine answers Rovo, an assignable agent, and AI coding agents over MCP, which it stops before they edit safety code.

Success: an engineer sees in seconds what a change reaches and exactly what unlocks it, and every conclusion traces
to evidence.

## Positioning

The decision is a deterministic walk over the customer's own Jira links, not a model's guess. Approvals are bound to
an assessment id and, for coding agents, to a SHA-256 of the exact diff and the code around it: change anything and
they stop counting.

## Operating Context

Forge Custom UI in a Jira issue panel (an iframe Jira sizes to content, roughly 400–760 px wide) and a Jira admin
page. Used alongside Jira work items, Confluence decision pages, CI test results, an ALM export, the Teamwork Graph,
Rovo chat and Claude Code.

## Capabilities and Constraints

- Panel states: loading, first run (load sample), not in the safety case, impact (blocked), ready, approved,
  invalidated, truncated (500-item cap), error, plus what-if simulation and the attached patch proposal. A test with a
  missing or out-of-date result can be accepted, by name, as "re-run before release".
- UI shows only engine output (`PanelData`, `ImpactResult`, `PanelSimulation`). Approve is enabled only by the
  server-checked gate.
- Forge CSP: no external fonts, CDNs or remote images. Atlassian design tokens (`var(--ds-*)`) so Jira light and dark
  apply. No `100vh` layouts.
- The admin page maps roles to Jira groups, points each project at its CI and ALM result files, and runs the agent
  tools.
- Terminology: work item, safety goal, hazard, FSR/TSR, software requirement, test, decision, sign-off, assessment,
  "not in the safety case".

## Brand Commitments

Name "Redline", tagline "Know when a change crosses the line." Red is the one brand colour, reserved for the line a
change crosses (blocked state, ASIL C/D, the mark). Never call a change "safe"; never imply ISO 26262 certification.
Must feel native to Jira, not a dashboard dropped into an iframe.

## Evidence on Hand

Sample battery-management safety case (invented, labelled), demo site project BS (BS-17 = sample CR-1), NHTSA
23V040 case study, test and mutation results in docs/. No testimonials or user metrics: do not fabricate any.

## Product Principles

1. The engine decides; the UI shows its answer and never adds to it.
2. Fail closed, visibly: what is missing to unlock is always stated.
3. Every number links back to the work item it counts.
4. Native to Jira first; distinct through the red-line motif, not decoration.

## Accessibility & Inclusion

WCAG 2.2 AA contrast in both themes, full keyboard use with visible focus, `aria-live` for simulation results,
`prefers-reduced-motion` turns motion into instant state changes.
