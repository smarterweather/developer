---
"@smarterweather/mcp-onboarding": patch
---

When the output of `trial --accept-terms` has a claim link, a `claim_url_again` line follows `claim_note`. It is a command that prints the API's status line and the link again, never the key, and costs none of the trial's requests. `claim_note` now says so, and until when it works. `--json` and the stdio `start_trial` result carry the command as `claim_url_again`. `login` and the other outputs are unchanged.
