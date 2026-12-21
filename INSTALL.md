# Install Redline

## 👉 [Install Redline on your Atlassian site](https://developer.atlassian.com/console/install/9a7ea354-1082-49ae-a844-01643cbc58d4?signature=AYABeJo4CcJzUR4ClYMGWTNbOEYAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBwBpMqjdQTprSv9czNf7RmgAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDMYHcQq6IgJGd3x4qAIBEIA7An5hhNsV0Vml1kQJ09g1Boyn96K9FUNGLUrXcKkvyPHE1MsEa2AkIP5feovwa3kqHI0ovuIpqmKS1AQAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgEz2tgnViaNQ9p77KBk%2BsBNAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMDe90hy48Wa5dvYqtAgEQgDsp5nooMJBu8zPRUXi09swL7jBvZdEhR%2Bz0iSOKEmSjsM9bPRJ3vkMv1kmslP%2BT%2BvAEW%2FrICsBKB7TASAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAQxnCkdwfR8EwTdGPy62vyYAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAzGE3YxQqznv%2BjTdl8CARCAO4Df3RChdg8KEIsR4aOKmlXAE5DQa44%2FTI1inXgiw4fnFe52lXUvVuzIqoHYXdNMr3g60Yk3Y9Qidv9NAgAAAAAMAAAQAAAAAAAAAAAAAAAAALwNjGdnYZ1vzQDXEs9QrnX%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADK1aNzBS89IYfdQ1GzQ8UrPnwWb7%2BCW%2BhElV3Z8D8NQVIffrDDDn%2FIaJfUdrlv7ySduMLEVf7LZiIzBFv0L5ntbTT0%3D&product=jira&product=confluence)

You need a site with **Jira and Confluence** (Rovo for the agent). It is one installation: **connect both**. The
sample writes its decision pages to Confluence, so a Jira-only install cannot load it.

1. Open the link above, click **Get app**, pick your site and **tick Confluence** (it is unticked by default), then
   **Install**. Installed without it? Open the link again, tick Confluence and install: it is added to the same installation.
2. Open any work item → apps button next to the title → **Redline** → **Allow access** → **Load the sample safety
   project**.
3. Open *Raise charge cutoff to 4.25 V*: ASIL C, Blocked, Approve locked.

Then follow the full judge path, with the values to expect at each step, in **[TESTING.md](TESTING.md)**.

For coding agents over MCP, an org admin enables *Expose tools to MCP-compatible apps* on the Redline app
(Atlassian Administration → Apps → Connected apps → Redline). Details in TESTING.md.
