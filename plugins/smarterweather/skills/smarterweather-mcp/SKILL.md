---
name: smarterweather-mcp
description: >-
  Install and use Smarter Weather's hosted MCP servers: the weather MCP
  (forecasts, alerts, radar/satellite imagery, and raw dataset queries)
  and the onboarding MCP (agent-first signup, API key minting, client
  configuration, usage and billing). Covers stdio bridge
  install for Cursor / Claude Code / VS Code, Streamable HTTP endpoints,
  OAuth for account-scoped tools, and keyless pay-per-call access via
  x402 agentic payments. Use when the user wants to connect an AI agent
  or MCP client to Smarter Weather, onboard to the developer platform
  from an agent, or configure @smarterweather/mcp-weather or
  @smarterweather/mcp-onboarding.
license: MIT
metadata:
  canonical: https://developers.smarterweather.com/.well-known/skills/smarterweather-mcp/SKILL.md
---

# Use the Smarter Weather MCP servers

Smarter Weather ships two hosted MCP servers on different hosts; they
do not conflict, but they serve different phases. The onboarding MCP
is one-shot: keep it in the client config only until `configure_mcp`
has written the weather MCP entry, then remove it so its account tools
are not left in a long-lived session.

**Coverage:** Smarter Weather covers the 50 US states and DC only. The
US territories (Puerto Rico, the US Virgin Islands, Guam, the Northern
Mariana Islands and American Samoa) and other countries are outside it.
Weather tools return an `outside-coverage` error for a point outside the
50 states and DC. Tell the user, and do not retry the same place as
lat,lon.

| Server | Endpoint | Auth | Purpose |
| --- | --- | --- | --- |
| Weather MCP | `https://mcp.smarterweather.com` | API key Bearer or keyless x402 | Hosted weather tools, the same on every connection: `search_data` takes a question in plain words and returns the `get_data` call that answers it (forecasts, alerts, observations, probabilities, outlooks, raw dataset values); `get_context` resolves a place and its local date; `describe_data` details a dataset; `render` draws radar, satellite and sounding images; `get_status` reports data freshness. |
| Onboarding MCP | `https://mcp.developers.smarterweather.com` | Anonymous for discovery; OAuth for account tools | One-time onboarding: `get_plans`, `get_documentation`, `sign_up`, then `create_api_key`, `configure_mcp`, usage + billing |

Tool descriptors for the weather MCP:
<https://developers.smarterweather.com/.well-known/mcp-tools.json>

## Recommended onboarding flow (agents)

1. Prefer the CLI with no MCP host when you can:
   - Human present: `npx -y @smarterweather/mcp-onboarding@latest login`
   - No human: `npx -y @smarterweather/mcp-onboarding@latest trial`
2. Or connect to the **onboarding MCP** with no credentials, call
   `get_plans` / `get_documentation` / `sign_up`, complete Clerk OAuth
   (stdio bridge loopback on port `3334`), then `create_api_key` /
   `configure_mcp`. Via the stdio bridge, create/rotate sink into `.env`.
3. Point `@smarterweather/mcp-weather` at the project `.env`
   (`envFile` or cwd fallback). Remove the onboarding server afterwards.

Anonymous connections to the onboarding MCP list only the discovery
tools; the account-scoped tools appear after OAuth. This is by
design, not a failure.

## stdio bridge install (local clients)

For clients that cannot speak Streamable HTTP (or whose native OAuth
flow is unreliable), use the npm stdio bridges. Do **not** append
`@preview` — `latest` is the GA bridge.

```jsonc
// .cursor/mcp.json (project)
{
  "mcpServers": {
    "smarterweather": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@smarterweather/mcp-weather@latest"],
      "envFile": "${workspaceFolder}/.env"
    }
  }
}
```

- `envFile` loads `SMARTERWEATHER_API_KEY` from the project `.env`
  (written by `login` / `trial`), so the key never goes in the JSON.
  VS Code's `.vscode/mcp.json` takes the same entry under `servers`.
- Claude Desktop has no project folder: set
  `"env": { "SMARTERWEATHER_ENV_FILE": "/absolute/path/to/project/.env" }`
  (a path, never the key).
- For the onboarding bridge, use `@smarterweather/mcp-onboarding` with
  no env; set `SMARTERWEATHER_ONBOARDING_AUTH=required` to force OAuth
  up front for account-scoped tools.
- The bridges are thin stdio-to-Streamable-HTTP proxies; all tool
  implementations run on the hosted servers.

One-click install buttons (Cursor deeplink, Claude Code, VS Code) are at
<https://developers.smarterweather.com/agents>.

### Troubleshooting

- `npm error ENOENT ... Cursor.app/Contents/Resources/app/resources/lib`:
  a known Cursor bug where the spawned npm resolves its prefix inside
  Cursor's app bundle. Work around by setting `command` to the absolute
  path of the system `npx`, or adding
  `"env": { "NPM_CONFIG_PREFIX": "<node install prefix>" }`.
- Streamable HTTP + OAuth failing with "does not support dynamic client
  registration": use the stdio bridge instead for gated tools.

## Keyless access — x402 agentic payments

Agents with wallets can call the weather MCP without an account or API
key by paying per call in USDC on Base. The server responds to unpaid
tool calls with an in-band HTTP 402-style payment requirement; settle it
via an x402-capable client and retry. Discovery tools stay free. See
<https://developers.smarterweather.com/agents> for the current price
list and supported networks.

Plan prices:

<!-- generated:example plan-prices -->

Free costs $0 with no card: 60 requests a minute, 1,000 a day, per key. Developer is $29 a month with 500,000 credits included, then $0.10 per 1,000 credits. Professional is $149 a month with 5,000,000 credits included, then $0.05 per 1,000 credits. Scale starts at $1,000 a month on an annual contract, with 40M credits a month. Most REST requests cost 1 credit. `POST /v1/weather/route` costs 2 credits, and a season-cumulative growing-degree-days request 2 credits. `/v1/series`, `/v1/series/batch` and `/v1/features` cost 1 credit per result element, 2 credits with an operator word: `stats`, `where`, `sort` or an area on all three, plus `windows` and `bbox` on the two series routes and a `path` on `/v1/series/batch`. `/v1/weather/batch` costs 1 credit per request, and `/v1/catalog` is free. A Weather MCP tool costs 0 to 4 credits per unit by tool weight. Most tools bill one unit a call. `get_data` bills per result element, roughly one unit per `select` entry and place and two with an operator word; a derived `select` bills at its named tool's weight. `render` bills by `kind`: a map is one unit, a sounding less. Without a key, x402 prices each call by tool weight and units, and the 402 response quotes the price before the call runs. REST and MCP draw on one credit allowance.

<!-- /generated -->

## Choosing MCP vs REST

- Agent calls tools live during a session → MCP.
- The user's own service calls weather endpoints in production → REST
  (see the `smarterweather-api` skill).
- Code generation tasks referencing weather data → REST examples unless
  the user is explicitly configuring an MCP client.

## Where to learn more

- Built for agents: <https://developers.smarterweather.com/agents>
- MCP setup guide: <https://developers.smarterweather.com/mcp-server/setup>
- MCP tool reference: <https://developers.smarterweather.com/mcp-server/tools>
- Agent-oriented doc index: <https://developers.smarterweather.com/llms.txt>
- REST integration: the `smarterweather-api` skill at
  <https://developers.smarterweather.com/.well-known/skills/smarterweather-api/SKILL.md>
