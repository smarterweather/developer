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
| Weather MCP | `https://mcp.smarterweather.com` | API key Bearer, or keyless x402 at `https://mcp.smarterweather.com/?payment=x402` | Hosted weather tools, the same on every connection: `search_data` takes a question in plain words and returns the `get_data` call that answers it (forecasts, alerts, observations, probabilities, outlooks, raw dataset values); `get_context` resolves a place and its local date; `describe_data` details a dataset; `render` draws radar, satellite and sounding images; `get_status` reports data freshness. |
| Onboarding MCP | `https://mcp.developers.smarterweather.com` | Anonymous for discovery; OAuth for account tools | One-time onboarding: `get_plans`, `get_documentation`, `sign_up`, then `create_api_key`, `configure_mcp`, usage + billing |

Tool descriptors for the weather MCP:
<https://developers.smarterweather.com/.well-known/mcp-tools.json>

## Recommended onboarding flow (agents)

1. Prefer the CLI with no MCP host when you can:
   - Human present: `npx -y @smarterweather/mcp-onboarding@latest login`
   - No account: if a person is present, show them the Developer Terms
     (<https://developers.smarterweather.com/legal/terms/>) and get a yes
     first. After their yes, run
     `npx -y @smarterweather/mcp-onboarding@latest trial --accept-terms`
     (or stdio `start_trial` with `accept_terms: true`). It creates a
     trial key with no sign-up and no browser step. An unattended job
     runs it only when its operator has accepted the terms. If not, it
     stops and says that a person needs to accept them.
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
  VS Code's `.vscode/mcp.json` takes the same stdio entry under
  `servers`.
- Claude Desktop has no project folder. Add the entry to
  `~/Library/Application Support/Claude/claude_desktop_config.json`
  (macOS) or `%APPDATA%\Claude\claude_desktop_config.json` (Windows)
  without `type` or `envFile`, and set
  `"env": { "SMARTERWEATHER_ENV_FILE": "/absolute/path/to/your/project/.env" }`
  (a path, never the key). On Windows, write that path with `\\` or
  forward slashes, e.g. `"C:/Users/you/project/.env"`.
- For the onboarding bridge, use `@smarterweather/mcp-onboarding` with
  no env; set `SMARTERWEATHER_ONBOARDING_AUTH=required` to force OAuth
  up front for account-scoped tools.
- The bridges are thin stdio-to-Streamable-HTTP proxies; all tool
  implementations run on the hosted servers.

Claude Code: run `login`, or `trial --accept-terms` once the terms are
accepted, in the project root. Then add the server and start `claude`
from the project root, where the bridge finds `./.env`. The command
passes no key, so none lands in `~/.claude.json`:

```bash
claude mcp add smarterweather -- npx -y @smarterweather/mcp-weather@latest
```

This adds the server to this project only, and only for you. To share it
with your team, run this from the project root instead. It writes the
project's `.mcp.json`:

```bash
claude mcp add --scope project smarterweather -- npx -y @smarterweather/mcp-weather@latest
```

The file holds no key, so you can commit it. Each person runs `login`,
or `trial --accept-terms` once the terms are accepted, to put their own
key in the project's `.env`. Start Claude Code from the project root, and
approve the server when asked.

Remote HTTP: clients that send headers to remote MCP servers can skip
the bridge and connect to `https://mcp.smarterweather.com` directly
(Cursor syntax shown):

```json
{
  "mcpServers": {
    "smarterweather": {
      "url": "https://mcp.smarterweather.com",
      "headers": {
        "Authorization": "Bearer ${env:SMARTERWEATHER_API_KEY}"
      }
    }
  }
}
```

Cursor reads the key from the client's environment. Claude Code's
`.mcp.json` takes the same entry with `"type": "http"` added and the
variable written `${SMARTERWEATHER_API_KEY}` (no `env:`). VS Code
instead prompts for it once: use `type: "http"` with a `promptString`
input marked `password: true` and `Bearer ${input:<id>}`. The entry
goes under `servers` and the `promptString` in a top-level `inputs`
array. Either way the key is never pasted into the file. Apps launched from the Dock or Start
menu don't see shell exports, so the stdio bridge stays the default for
desktop hosts. An unset variable sends an empty `Bearer` header, which
counts as no key: free tools answer, and `get_data` returns an error
that says the header is empty.

<https://developers.smarterweather.com/mcp-server/setup/> has one-click
Add to Cursor and Add to VS Code buttons.

### Troubleshooting

- `npm error ENOENT ... Cursor.app/Contents/Resources/app/resources/lib`:
  a known Cursor bug where the spawned npm resolves its prefix inside
  Cursor's app bundle. Work around by setting `command` to the absolute
  path of the system `npx`, or adding
  `"env": { "NPM_CONFIG_PREFIX": "<node install prefix>" }`.
- Claude Code can't find the key: start `claude` from the project
  root, or re-add the server there with the path to the `.env` (a path,
  never the key). Run `claude mcp remove --scope local smarterweather`, then
  `claude mcp add smarterweather -e SMARTERWEATHER_ENV_FILE=/absolute/path/to/your/project/.env -- npx -y @smarterweather/mcp-weather@latest`.
  If the first says there is no such server, run the second anyway.
  Neither changes a shared `.mcp.json`.
- Streamable HTTP + OAuth failing with "does not support dynamic client
  registration": use the stdio bridge instead for gated tools.

## Call it now, without restarting your client

<!-- generated:example mcp-call-now -->

A client may need a restart before it loads a new MCP server. Until then, you can call the Weather MCP over HTTPS.

`search_data` is free and needs no key. Ask in plain words, and it returns the `get_data` call to make:

```bash
curl -sS https://mcp.smarterweather.com \
  -H 'Accept: application/json, text/event-stream' \
  -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"search_data","arguments":{"query":"active flood warnings"}}}'
```

`get_data` needs your key. This reads it from the project's `.env` without printing it:

```bash
[ -n "$SMARTERWEATHER_API_KEY" ] || export SMARTERWEATHER_API_KEY="$(sed -n 's/^[^#A-Z_]*SMARTERWEATHER_API_KEY *=[^#a-z]*\(sw_[A-Za-z0-9_-]*\)*.*/\1/p' .env | tail -n 1)"
curl -sS https://mcp.smarterweather.com \
  -H "Authorization: Bearer ${SMARTERWEATHER_API_KEY:?set SMARTERWEATHER_API_KEY first, see developers.smarterweather.com/quickstart}" \
  -H 'Accept: application/json, text/event-stream' \
  -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"get_data","arguments":{"select":["forecast"],"location":"Chicago, IL"}}}'
```

<!-- /generated -->

## Keyless access — x402 agentic payments

Connect to `https://mcp.smarterweather.com/?payment=x402`. The server
then responds to unpaid tool calls with an in-band HTTP 402-style payment
requirement; settle it via an x402-capable client and retry. Agents with
wallets can call the weather MCP without an account or API key by paying
per call in USDC on Base. Discovery tools stay free. See
<https://developers.smarterweather.com/agents/> for the current price
list and supported networks.

Plan prices:

<!-- generated:example plan-prices -->

Free costs $0 with no card: 10,000 credits a month per account, 60 requests a minute and 1,000 a day per key. Developer is $29 a month with 500,000 credits included, then $0.10 per 1,000 credits. Professional is $149 a month with 3,000,000 credits included, then $0.06 per 1,000 credits. Scale starts at $1,000 a month on an annual contract, with 40M credits a month. Most REST requests cost 1 credit. `GET /v1/weather` costs 2 credits, `POST /v1/weather/batch` 2 credits per location answered, `GET /v1/windows` 2 credits, `POST /v1/weather/route` 2 credits and a season-cumulative growing-degree-days request 2 credits. `/v1/series`, `/v1/series/batch`, `/v1/features` and `/v1/indices` cost per result element by the product's `cost_class` in `/v1/catalog`: `data` 1 credit, `compute` 2 credits and `signal` 4 credits. An operator word raises an element to 2 credits when its class costs less: `stats`, `where`, `sort` or an area on the series and features routes, plus `windows` and `bbox` on the two series routes and a `path` on `/v1/series/batch`; with `windows.activity` a series element costs at least 2 credits. `/v1/catalog` is free. A Weather MCP tool costs 0 to 4 credits per unit by tool weight. Most tools bill one unit a call. `get_data` bills each result element its product's class weight, as on REST (`data` 1, `compute` 2 and `signal` 4; an operator word makes an element at least 2); a derived `select` costs its own weight a read: `forecast` 2, `forecast_skill` 1 and `route_weather` 2. `render` bills by `kind`: a map is one unit, a sounding less. Without a key, x402 prices each call by tool weight and units, and the 402 response quotes the price before the call runs. REST and MCP draw on one credit allowance.

<!-- /generated -->

## Choosing MCP vs REST

- Agent calls tools live during a session → MCP.
- The user's own service calls weather endpoints in production → REST
  (see the `smarterweather-api` skill).
- Code generation tasks referencing weather data → REST examples unless
  the user is explicitly configuring an MCP client.

## Where to learn more

- Built for agents: <https://developers.smarterweather.com/agents/>
- MCP setup guide: <https://developers.smarterweather.com/mcp-server/setup/>
- MCP tool reference: <https://developers.smarterweather.com/mcp-server/tools/>
- Agent-oriented doc index: <https://developers.smarterweather.com/llms.txt>
- REST integration: the `smarterweather-api` skill at
  <https://developers.smarterweather.com/.well-known/skills/smarterweather-api/SKILL.md>
