---
"@smarterweather/mcp-onboarding": patch
---

After it creates a key, `trial --accept-terms` prints a `next_step` line last. It tells an agent to offer the person the Weather MCP, what to say first, and where the setup steps are. When the key was written to a file other than the project's `.env`, the line names that file and the setting that points the Weather MCP at it. `--json` and the stdio `start_trial` result carry the same text as `next_step`, the last field. `login` and the other outputs are unchanged.
