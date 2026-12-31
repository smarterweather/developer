---
name: smarterweather-onboarding
description: >-
  One-shot onboarding onto the Smarter Weather developer platform via the
  hosted onboarding MCP: discover plans, create a free Clerk account,
  mint an API key, write weather-client config, then remove this server.
  Use when the user wants to sign up, create an API key, or configure
  @smarterweather/mcp-weather from an agent for the first time.
license: MIT
metadata:
  canonical: https://developers.smarterweather.com/.well-known/skills/smarterweather-onboarding/SKILL.md
---

# Onboard to Smarter Weather (one-shot)

This install is **temporary**. It talks to the onboarding MCP at
`https://mcp.developers.smarterweather.com`. After a key exists and the
weather client is configured, **remove this server** from the client
config. Never wire it into a long-lived config alongside the weather MCP
(`https://mcp.smarterweather.com`).

**Coverage:** Smarter Weather covers the 50 US states and DC only. The
US territories (Puerto Rico, the US Virgin Islands, Guam, the Northern
Mariana Islands and American Samoa) and other countries are outside it.
Tell the user before signup if they need weather elsewhere. Every route
that takes a point (lat and lon, zip or location) returns 404
outside-coverage for a point outside the 50 states and DC. /v1/alerts
and /v1/observations return it for a bounding box that touches no US
domain (CONUS, Alaska, Hawaii); a box that touches one may still include
area outside the US. /v1/weather/batch reports it per item as
outside_coverage, and /v1/point with points and /v1/series/batch mark
such points out_of_domain, as they do a point the check could not reach
in time (retry it). If the location lookup is unavailable, the check can
briefly fail open. Routes keyed by a station, radar site, forecast
office or alert id, and lists that cover the whole country, are not
filtered by point, so do not treat an empty result as an all-clear.

## Flow

Prefer CLI when possible:

```bash
npx -y @smarterweather/mcp-onboarding@latest login                  # human present
npx -y @smarterweather/mcp-onboarding@latest trial --accept-terms   # no account
```

`login` writes `.env`; so does `trial`, after the Developer Terms are
accepted. Both print only a key prefix. If a person is present, show
them the Developer Terms
(<https://developers.smarterweather.com/legal/terms/>) and get a yes first.
After their yes, run the `trial` command (or stdio `start_trial` with
`accept_terms: true`). An unattended job runs it only when its operator
has accepted the terms. If not, it stops and says that a person needs to
accept them.

After either command, if a person is present, offer to add the Weather
MCP to their client. Tell them first that the setup reads the key from
this project's `.env`. You don't need to open the file. Their client
[may need a restart](https://developers.smarterweather.com/mcp-server/setup/#call-it-now)
to load the tools. The `smarterweather-mcp` skill has the
steps:
https://developers.smarterweather.com/.well-known/skills/smarterweather-mcp/SKILL.md

If you cannot run the CLI:

1. Connect with no credentials. Call `get_plans` / `get_documentation` /
   `sign_up`.
2. `sign_up` returns a Clerk signup URL. A human opens it and creates a
   free account (no credit card).
3. Reconnect this MCP with OAuth when the host prompts. The stdio bridge
   (`npx -y @smarterweather/mcp-onboarding`) uses a loopback callback on
   port `3334` — keep that port free. Cursor's native `cursor://` OAuth
   against Clerk is broken; prefer the stdio bridge for gated tools.
4. Call `create_api_key`. Via the stdio bridge the key is written to
   `.env` and not returned. On any other connection it returns a one-time
   link: give it to the person, who opens it to get the key. Prefer CLI
   `login` when a human can approve a device code.
5. Call `configure_mcp`. Cursor gets `envFile: ${workspaceFolder}/.env`;
   Claude Desktop gets `SMARTERWEATHER_ENV_FILE` pointing at the project
   `.env` (a path, never the key). VS Code uses the same `envFile`;
   Claude Code reads the `.env` in the project root. Never paste
   `sw_live_` / `sw_test_` into committed JSON.
6. Install the weather plugin or `@smarterweather/mcp-weather`, then
   remove this onboarding server.

Anonymous connections list only the discovery tools. Account-scoped
tools appear after OAuth. That is by design.

## After onboarding

- Weather MCP / Agent Plugin: `https://mcp.smarterweather.com`
- REST: `https://api.smarterweather.com`
- Playbooks: `smarterweather-mcp` and `smarterweather-api` at
  <https://developers.smarterweather.com/.well-known/skills/>
