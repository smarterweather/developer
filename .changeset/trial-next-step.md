---
"@smarterweather/mcp-onboarding": patch
---

After it creates a key, `trial --accept-terms` prints a `next_step` line last. It tells an agent to offer the person the Weather MCP, what to say first, and where the setup steps are. `--json` and the stdio `start_trial` result carry the same text as `next_step`, the last field. `login` and the other outputs are unchanged.
