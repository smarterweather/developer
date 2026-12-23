---
"@smarterweather/mcp-onboarding": minor
---

`trial` and the stdio `start_trial` tool create a key only after the Developer Terms are accepted. Without `--accept-terms` (stdio: `accept_terms: true`) nothing is created: `trial` prints the terms link and what to do next and exits 3, and `start_trial` returns `terms_required`. After a yes, `trial --accept-terms` also prints the accepted terms link, what the claim link grants, and a direct Weather MCP call. `trial` exits 2 on any argument it does not know, and `--help` after a command prints the usage instead of running it. If `.gitignore` cannot be written, no key is saved. The README states the supported Node.js version (22 or later).
