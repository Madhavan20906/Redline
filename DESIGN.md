# Redline panel: design system

The visual system of the Jira issue panel and the Redline settings page (`static/panel`), as shipped on 21 Dec 2026.
Product context and constraints: [PRODUCT.md](PRODUCT.md).

## World

Native to Jira. The world is pinned by the brief: Atlassian `var(--ds-*)` tokens only, so light and dark follow the
user's Jira theme. No custom fonts, gradients, glass or emoji. The surface is an Operate tool, built for precision
and restraint. A safety engineer should trust it on sight, and a judge should read the verdict in one glance.

## The one motif: the red line

Red is reserved for the line a change must not cross. Each of these is a red line:

- **Verdict strip:** the strip's bottom rule is red while the change is blocked. It turns green when the gate opens.
- **Gate meter:** four segments (sign-offs, decisions, test evidence, traceability) run up to a vertical red line with
  a lock. The shackle lifts when every condition is met and gate() agrees.
- **Graph:** the path from the change up to the hazard is red.
- **Decision gauge:** a decision's accepted limit is a red tick on a scale, and the band beyond it is tinted. In
  What if the same gauge becomes a slider.
- Broken evidence or data (a failed or unreadable test, a schema error) crosses the line, so its meter segment is red.

Nothing else is red: the ASIL is a neutral lozenge (D the bold one), the verdict word is plain text, the changed
item is marked with the selection blue, and priorities and ASIL rises are amber. Waiting on people is never red. It shows as an outlined segment, filled one tick per signature or verdict. A
confirmed conflict and a test accepted for re-run are amber.

## Tokens in use

- **Colour:** semantic tokens only. `--ds-background-{danger,success,warning,information}` for state washes, the
  `-bold` variants for meter and diff marks, `--ds-border-danger` for the line, and `--ds-text-subtle` for metadata.
- **Type:** the Jira body family, in three sizes. 12/16 for metadata, labels and legends; 14/20 for body and
  controls; 17/24 for the headline and the firewall verdict. Code font only for keys, hashes, paths and diffs.
  Tabular numerals throughout.
- **Space:** 4/8 px grid. Sections pad 16 px; inner groups gap 8 or 12 px.
- **Radius:** 4 px for chips and tags, 6 px for controls and notices, 8 px for cards.

## Motion

State changes ease out over 150–250 ms. The two authored moments:

1. **Walk replay:** on the graph, about 1.2 s. Nodes arrive hop by hop from the change, and each link draws from
   the side the walk came from.
2. **Gate unlock:** the last segment fills, the line turns green and the shackle lifts.

`prefers-reduced-motion` removes every animation and shows the final state.

## Components

| Component | Where | Notes |
|---|---|---|
| Verdict strip + gate meter | `Verdict.tsx`, `conditions.ts` | Meter draws `conditions()`; Approve asks `gate()`; `test/panel-conditions.test.ts` keeps them equal |
| Trace graph | `TraceGraph.tsx` | Test nodes show the state the gate uses. Horizontal ≥ 600 px, top-down below; focus card; `ghost` mode draws a simulation's before → after |
| Gauge / slider | `Gauge.tsx` | Read-only value is a tick; the draggable value is a round thumb on a native range input |
| What if | `WhatIf.tsx` | Debounced call to the `simulate` resolver; stale answers dropped; result names the edits it answers |
| Sign-off cards | `App.tsx` | One per role; bound assessment shown; voided sign-offs as a warning naming role, person and time |
| Patch | `App.tsx` | Binding line, firewall answers for this diff (server-filtered by change key or diff hash), per-file blocks tagged with requirements (file-level) and marked created, deleted or renamed, changed token highlighted |
| Tests to re-run | `App.tsx` | State pill per test; **Accept: re-run before release** on a missing or out-of-date result, then who accepted it |
| Settings | `Admin.tsx` | Setup checklist, Run as agent, group search and role mapping, test result sources |
| Runner | `Runner.tsx` | Preset, large firewall verdict, terminal pane with the exact MCP response |

## Honesty rules the UI keeps

- Every verdict, priority and delta on screen is the engine's output. Geometry (where a value sits against a
  line) is drawn locally. What it means is only ever the engine's answer.
- Never "safe". A cut link is a traceability loss, not a reduction in risk.
- Approve is enabled only by the server gate.
