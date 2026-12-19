# Redline: check the safety case before editing

This repository is safety-relevant firmware (invented sample for the Redline demo). Its ISO 26262 safety
case lives in Jira and is served by the Redline MCP server.

Before editing any file under `src/`:

1. Call `check_change` with the file path and one sentence describing the edit.
2. If it says the file is not in the safety case, edit as usual.
3. If it returns an ASIL (or says safety relevance is unknown), **do not edit the file**. Call
   `open_change_request` with the same path and description, then tell the user the change request key
   and who has to sign off. Edit only after the change request is approved in Jira.

Never sign off or approve anything, and never describe a change as "safe". Redline's answer comes from a
deterministic walk of the safety case: report it as it is.
