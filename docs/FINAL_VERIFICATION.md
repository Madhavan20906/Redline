# Final verification

What was actually run, where, and what it returned. Nothing here is inferred from a manifest entry.
Site: the Forge demo site `one-atlas-v1t1p.atlassian.net` (production installs of Redline in Jira and
Confluence). Sample project `BS`, invented data. Date: 19 Dec 2026.

## Local checks

| Check | Command | Result |
| --- | --- | --- |
| Unit and integration tests | `npx jest --ci --runInBand` | 171 passed, 171 total |
| Type check (backend) | `npx tsc --noEmit -p .` | clean |
| Type check (panel) | `npx tsc --noEmit -p static/panel` | clean |
| Panel build | `npm --prefix static/panel run build` | built |
| Oracle evidence | `npm run evidence` | 450 of 450 reviews match the independent oracle (see EVIDENCE.md) |
| Manifest | `forge lint` | no issues (major version needed the `MAJOR_VERSION_RULE` approval at deploy) |
| Sample diffs | `git apply --check sample-repo/changes/*.diff` | all apply |
| Panel UI | Playwright, 1440x900 and 390x844, light and dark | admin page, no-roles, invalidated, decision card and traceability graph checked; console: favicon 404 only |

## Deployed

| What | Version | How |
| --- | --- | --- |
| Forge app, production | 4.0.0, then 4.1.0 | `forge deploy -e production`; Jira and Confluence installs on the demo site upgraded with `forge install --upgrade` |
| Redline Reviewer Worker (Cloudflare) | git 816d827 | `wrangler deploy`; `GET /health` returns `{"ok":true,"version":"816d827"}` |

## Verified on the live site

| Feature | What was done | What it showed |
| --- | --- | --- |
| Admin page "Redline settings" | Opened from Jira admin → Apps | Lists the site's Jira groups per role; "Not configured" for BS until a mapping exists |
| Sample adoption (4.1.0 fix) | "Update the sample" | First attempt on 4.0.0: "No sample project is loaded" (the sample was loaded by the earlier dev install, storage is per environment). After 4.1.0: "Updated the sample in BS: decision records, D-0 history and change values." |
| Structured decisions | Opened BS-17 panel | D-1 "Conflict · high priority": "The change sets charge_cutoff_voltage to 4.25 V, outside the accepted limit ≤ 4.2 V." D-0 listed as history, not a conflict |
| Traceability graph | Same panel | BS-3 → BS-5 (ASIL C) → BS-7 → BS-9 (changed) → BS-11 (cutoff.c) → BS-14, BS-15, drawn from retrieved Jira links |
| Policy and roles line | Same panel | "Sample project (demo) v2 · one person may hold several roles · roles v0 set by Sample loader · assessment …" |
| Rovo skill + readiness action | Rovo chat, Redline agent: "Is BS-17 ready for release?" | Rovo invoked "Read Skills for agents" then "Validate release readiness"; answer listed the D-1 conflict, BS-14/BS-15 re-runs, and that Redline cannot sign or approve |
| Teamwork Graph connector | Atlassian Administration → Connectors → Add connector → "Redline safety evidence", register URL = this repo's `sample-repo/evidence/register.json` | "now connected"; `forge logs`: `[redline-twg] sync { records: 4, accepted: 4, rejected: 0 }` twice (connect event and first scheduled run) |

## Not verified yet

- Rovo Search showing the connector's four evidence documents (indexing pending at the time of writing).
- `check_patch` and the other new MCP tools from an external MCP client after the 4.x deploy (MCP tools may need
  "Enable tools" again on both installs).
- Separation of duties with three real people: the demo site has one human account, so the strict default policy
  is verified by tests only; the sample project runs the labelled demo policy.

Redline is a review aid. None of this is an ISO 26262 certification or tool qualification.
