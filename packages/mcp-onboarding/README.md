# @smarterweather/mcp-onboarding

stdio bridge to the [Smarter Weather developer onboarding MCP server](https://mcp.developers.smarterweather.com) — the agent-first way onto the Smarter Weather platform. Your AI coding agent can explore plans and docs, sign you up, mint API keys, configure your MCP client, and manage billing, all from inside your editor.

Requires Node.js 22 or later.

A thin wrapper around [`mcp-remote`](https://www.npmjs.com/package/mcp-remote) with Smarter Weather defaults. Discovery and account tools run server-side. `start_trial` is answered **locally**: once called with `accept_terms: true`, the package mints over HTTPS, writes `SMARTERWEATHER_API_KEY` to `.env` (mode `0600`), and returns only a 12-character `key_prefix`. Via the stdio bridge, hosted `create_api_key` / `rotate_api_key` also sink into `.env` and strip the plaintext. After upgrading the package, restart the MCP server so the new interceptor is loaded.

## CLI (no MCP host)

```bash
npx -y @smarterweather/mcp-onboarding@latest login   # human present (device grant)
npx -y @smarterweather/mcp-onboarding@latest trial   # no account (trial mint)
```

No account: `npx -y @smarterweather/mcp-onboarding@latest trial` creates a trial key with no sign-up and no browser step. The key is issued under the Developer Terms (<https://developers.smarterweather.com/legal/terms/>). An agent shows that link to the person it works for and, after they say yes, runs the command with `--accept-terms`. Without the flag the command stops and prints these steps. If the claim link is lost, the `claim_url_again` line of the output is a command that prints it again, until the key is claimed or the claim window ends.

Both write `.env` and print only a key prefix. `login` blocks until the human approves — run it in the background or with a long shell timeout and relay the printed URL. Pass `--json` for a single whitelisted object.

## Quick start (anonymous)

No account, no key, no auth. The open discovery tools (`get_plans`, `get_documentation`, `sign_up`) work immediately:

```json
{
  "mcpServers": {
    "smarterweather-onboarding": {
      "command": "npx",
      "args": ["-y", "@smarterweather/mcp-onboarding"]
    }
  }
}
```

## Authenticated mode (account tools)

Set `SMARTERWEATHER_ONBOARDING_AUTH=required` to unlock the account-scoped tools (`create_api_key`, `list_api_keys`, `rotate_api_key`, `revoke_api_key`, `configure_mcp`, `get_usage`, `get_billing_status`, `upgrade_plan`, `open_billing_portal`). The first request triggers an OAuth 2.1 + PKCE browser sign-in (Clerk); tokens cache at `~/.mcp-auth/`.

Production Clerk keeps **Dynamic Client Registration off**. The bridge uses a pre-registered public PKCE OAuth client (`client_id` baked into the package) and pins the mcp-remote loopback callback to `http://localhost:3334/oauth/callback` so it matches the Clerk app’s redirect URI. No client secret is required or shipped.

```json
{
  "mcpServers": {
    "smarterweather-onboarding": {
      "command": "npx",
      "args": ["-y", "@smarterweather/mcp-onboarding"],
      "env": {
        "SMARTERWEATHER_ONBOARDING_AUTH": "required"
      }
    }
  }
}
```

Ensure port `3334` is free when authenticating; if mcp-remote falls back to a random port, Clerk will reject the redirect.

## Configuration

| Env var | Default | Purpose |
| --- | --- | --- |
| `SMARTERWEATHER_ONBOARDING_MCP_URL` | `https://mcp.developers.smarterweather.com` | Target endpoint override (dev/staging). A positional URL argument takes precedence over both. |
| `SMARTERWEATHER_ONBOARDING_AUTH` | *(unset)* | `required` → opt into the OAuth challenge and account-scoped tools. |
| `SMARTERWEATHER_ONBOARDING_OAUTH_CLIENT_ID` | `PQcxOLVZg5kxzhoC` | Override the pre-registered Clerk OAuth client_id (staging / alternate apps). |
| `SMARTERWEATHER_ENV_FILE` | *(unset)* | Absolute path for the local `start_trial` / CLI / proxy sink. When unset, the bridge uses the first MCP `file://` root (skipping `/` and `$HOME`), then `cwd/.env`. CLI subcommands have no roots — they require this var or a non-guarded cwd. |
| `SMARTERWEATHER_API_KEY` | *(unset)* | If already set, `start_trial` / `trial` / `login` / create sink are a no-op (`already_configured`) and do not mint. |
| `SMARTERWEATHER_API_BASE_URL` | `https://api.smarterweather.com` | Override the trial/login key-api origin (dev/staging). |

Any extra CLI arguments (`--debug`, `--transport http-only`, `--header X:y`, …) pass through verbatim to `mcp-remote`. If you already pass a callback port or `--static-oauth-client-info`, the bridge will not double-inject them.

`--version` prints the bridge version plus the bundled `mcp-remote` version and exits.

## Looking for weather data?

This package onboards you to the platform. The weather data itself is served by [`@smarterweather/mcp-weather`](https://www.npmjs.com/package/@smarterweather/mcp-weather) (hosted at `mcp.smarterweather.com`) — which `configure_mcp` will happily set up for you.

## License

[MIT](./LICENSE)
