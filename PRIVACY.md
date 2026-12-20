# Redline privacy policy

_Last updated: 20 December 2026_

Redline is an Atlassian Forge app for Jira and Confluence, built for Codegeist 2026 and released as open source
under the MIT License. This page explains what data it handles. It describes the code in this repository; you
can check every statement against the source.

## What Redline stores

Redline keeps a small amount of data in **Forge storage**, which Atlassian hosts. It belongs to your site's Redline
installation, and no other site or installation can read it:

| Data | Why |
|---|---|
| Work item, project and Confluence page keys | To link a review to the items it covers |
| **Atlassian account IDs and display names** of people who sign off, mark decisions, approve, export evidence or run agent checks | To show who signed what, and to keep the audit trail |
| Sign-offs, decision verdicts, approvals, timestamps | So the approval gate works |
| Assessment ids, SHA-256 hashes of patches and evidence, a hash-chained audit trail | Tamper evidence |
| Agent firewall entries: tool, decision, file paths, requirement keys | So people can see what coding agents tried |
| Role-to-group mappings and the project's policy | So the right people sign at each ASIL |

Redline **does not copy Jira or Confluence content** (descriptions, comments, page bodies) into its storage. It
reads them when a review runs, with the signed-in user's permissions.

## Where data goes

- **Atlassian.** Redline calls Jira, Confluence, Rovo and the Teamwork Graph through Atlassian's APIs.
- **The Redline Reviewer Worker** (Cloudflare). If you assign a work item to the Redline Reviewer agent, Jira calls
  a Cloudflare Worker that checks Atlassian's signed invocation token, reads the work items it needs from your site
  and posts the review comment. **It stores nothing** and logs no content: only the method name, timing, environment type, the API
  host with the site id masked, and an error code if one occurred.
- **GitHub.** The evidence connector fetches the public evidence register URL that an admin enters, from
  `raw.githubusercontent.com`. Redline sends no site data there.

Redline has no analytics, no tracking and no advertising, and it doesn't sell or share data with anyone.

## Logs

Forge and Worker logs hold technical events only (for example "roles saved", record counts, error messages).
Redline never logs access tokens.

## Retention and deletion

Data stays in your installation's Forge storage until you uninstall Redline. Atlassian then removes app storage
under its Forge data-retention rules. Review comments and Confluence impact reports that Redline posts become
ordinary Jira and Confluence content, and you can delete them like any other.

## Contact

Questions or requests: open an issue at <https://github.com/Madhavan20906/Redline/issues>.
