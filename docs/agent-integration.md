# Agent integration tutorial

This guide explains how to wire an AI coding agent (Cursor, Claude Code,
Claude Desktop, Codex) into the Smarter Weather developer platform end to
end - from "I have an account" to "my agent is calling the weather API on
my behalf inside my project."

There are two integration patterns. Pick the one that matches the agent
you're using:

- **MCP-native agents** - install the appropriate Smarter Weather MCP server
  and let the agent invoke tools directly.
- **Code-generation agents** - install a "skill" file that teaches the
  agent how to use the REST API, then let the agent write the integration
  code for you.

Most developers use both: MCP for runtime tool calls during agent
sessions, plus a skill so the agent knows the right shape when generating
code that ships to production.

## Pattern 0: no install at all

A coding agent that only needs to write code against the REST API does
not need either MCP server. Call the API with no key; the `401` body's
`next_steps` member says where to get one and how to store it
(`.env` as `SMARTERWEATHER_API_KEY`, never in chat or a commit). See the
[quickstart](./quickstart.md).

## Pattern 1: MCP-native agents

Smarter Weather ships two MCP packages on npm and two Agent Plugins:

- [`@smarterweather/mcp-weather`](./mcp-weather.md) / [`plugins/smarterweather/`](https://github.com/smarterweather/developer/tree/main/plugins/smarterweather) — long-lived weather MCP. Use this when you want your agent to call weather tools during a session.
- [`@smarterweather/mcp-onboarding`](./mcp-onboarding.md) / [`plugins/smarterweather-onboarding/`](https://github.com/smarterweather/developer/tree/main/plugins/smarterweather-onboarding) — one-shot signup path. Use this once to create an account, mint a key, and write weather-client config.

The recommended onboarding flow is:

1. Prefer the CLI with no MCP host when you can:
   - Human present: `npx -y @smarterweather/mcp-onboarding@latest login`
   - No account: `npx -y @smarterweather/mcp-onboarding@latest trial`
     creates a trial key with no sign-up and no browser step. The key is
     issued under the Developer Terms
     (<https://developers.smarterweather.com/legal/terms/>). An agent shows
     that link to the person it works for and, after they say yes, runs the
     command with `--accept-terms`. Without the flag the command stops and
     prints these steps.
   Both write `.env` and print only a key prefix.
2. Or install the onboarding plugin / `@smarterweather/mcp-onboarding`,
   restart the client, and tell the agent "set up Smarter Weather for me."
   It will open a Clerk signup URL, OAuth you, mint a key into `.env`
   (`start_trial` with `accept_terms: true` / sunk `create_api_key`), and
   emit weather-client config (`configure_mcp`).
3. Restart the client with the weather plugin or
   `@smarterweather/mcp-weather` wired in (`envFile` /
   `cwd/.env` is enough — no key in argv).
4. Remove the onboarding plugin / `@smarterweather/mcp-onboarding` — it
   has done its job and its account tools should not sit in a long-lived
   config.

Per-client config snippets live in
[`docs/mcp-weather.md`](./mcp-weather.md) and
[`docs/mcp-onboarding.md`](./mcp-onboarding.md). The setup page at
<https://developers.smarterweather.com/mcp-server/setup/> has one-click
install buttons for Cursor, Claude Code, and VS Code.

## Pattern 2: Code-generation agents (Cursor, Claude Code)

When the goal is to **write code that calls the API** - not to invoke tools
during the chat - install the appropriate agent skill. Skills teach the
agent the API shape, the auth model, the error envelope, and idiomatic
patterns in your project's language so generated code is correct on the
first try.

| Agent      | Skill location                     | Status |
| ---------- | ---------------------------------- | ------ |
| Any Agent Plugins client | [`plugins/smarterweather/`](https://github.com/smarterweather/developer/tree/main/plugins/smarterweather) (weather) and [`plugins/smarterweather-onboarding/`](https://github.com/smarterweather/developer/tree/main/plugins/smarterweather-onboarding) (one-shot signup) | Available |
| Cursor     | Same plugins; Marketplace source is `.cursor-plugin/marketplace.json` | Available |
| Claude Code| [`.claude/CLAUDE.md`](https://github.com/smarterweather/developer/blob/main/.claude/CLAUDE.md) | Available (refresh pending) |
| Codex CLI  | [`AGENTS.md`](https://github.com/smarterweather/developer/blob/main/AGENTS.md) at repo root | Available |

To install the playbooks in your own project, install the
`plugins/smarterweather` Agent Plugin (or copy the skill directories
under `plugins/smarterweather/skills/`). Most agents auto-discover
skills the next time they index the project; some require a restart.

Hosted equivalents, for agents that fetch rather than clone, are published
under <https://developers.smarterweather.com/.well-known/skills/> and indexed
in [`skills/index.json`](https://developers.smarterweather.com/.well-known/skills/index.json).

## Pattern 3 (do not do this): hard-coded keys in agent prompts

Agents that store conversation history in the cloud will exfiltrate any
API key that appears in the prompt. **Never paste a Smarter Weather API key
directly into an agent chat.** Use either:

- An env-var-backed MCP config (`SMARTERWEATHER_API_KEY` from your shell).
- An agent-managed credential store (`secrets:` in Cursor, the Claude Code
  credentials helper, etc.).

The first time you onboard via `@smarterweather/mcp-onboarding`, the
hosted server walks the agent through the env-var path automatically.

Watch this repository's [Releases][releases] for the artifact-by-artifact
ship log.

[releases]: https://github.com/smarterweather/developer/releases
