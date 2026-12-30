# @smarterweather/mcp-onboarding

## 0.3.2

### Patch Changes

- [#126](https://github.com/smarterweather/developer/pull/126) [`110b75e`](https://github.com/smarterweather/developer/commit/110b75ef7bececebd09673a96250939e94257f92) Thanks [@afisch710](https://github.com/afisch710)! - When the output of `trial --accept-terms` has a claim link, a `claim_url_again` line follows `claim_note`. It is a command that prints the API's status line and the link again, never the key, and costs none of the trial's requests. `claim_note` now says so, and until when it works. `--json` and the stdio `start_trial` result carry the command as `claim_url_again`. `login` and the other outputs are unchanged.

## 0.3.1

### Patch Changes

- [#121](https://github.com/smarterweather/developer/pull/121) [`2cf0f30`](https://github.com/smarterweather/developer/commit/2cf0f309f9c0308b6c8b80442dcc930f3282e6bf) Thanks [@afisch710](https://github.com/afisch710)! - After it creates a key, `trial --accept-terms` prints a `next_step` line last. It tells an agent to offer the person the Weather MCP, what to say first, and where the setup steps are. When the key was written to a file other than the project's `.env`, the line names that file and the setting that points the Weather MCP at it. `--json` and the stdio `start_trial` result carry the same text as `next_step`, the last field. `login` and the other outputs are unchanged.

## 0.3.0

### Minor Changes

- [#118](https://github.com/smarterweather/developer/pull/118) [`8796b0e`](https://github.com/smarterweather/developer/commit/8796b0ef0697587821e9a7e736e128ba3d935614) Thanks [@afisch710](https://github.com/afisch710)! - `trial` and the stdio `start_trial` tool create a key only after the Developer Terms are accepted. Without `--accept-terms` (stdio: `accept_terms: true`) nothing is created: `trial` prints the terms link and what to do next and exits 3, and `start_trial` returns `terms_required`. After a yes, `trial --accept-terms` also prints the accepted terms link, what the claim link grants, and a direct Weather MCP call. `trial` exits 2 on any argument it does not know, and `--help` after a command prints the usage instead of running it. `trial`, `start_trial`, `login`, `create_api_key` and `rotate_api_key` check that `.env` can be written and kept out of git before a key is created or replaced; if `.gitignore` still fails afterwards, the key is kept and the result says so. An unexpanded placeholder line in `.env` is replaced by the new key. The `consume` lines read only the key line, from the `.env` path that was written. The README states the supported Node.js version (22 or later).

## 0.2.1

### Patch Changes

- [#88](https://github.com/smarterweather/developer/pull/88) [`f47b2fe`](https://github.com/smarterweather/developer/commit/f47b2fe039d61c5d703e2554d36e916d26877648) Thanks [@afisch710](https://github.com/afisch710)! - `login` links to the Smarter Weather approval page (`https://developers.smarterweather.com/device?user_code=…`) instead of Clerk's stock Account Portal page, and prints the code on its own line so the human can check it matches. `--json` `verification_uri` uses the same link.

## 0.2.0

### Minor Changes

- [#84](https://github.com/smarterweather/developer/pull/84) [`af85dc9`](https://github.com/smarterweather/developer/commit/af85dc91394b50c41624b694bfdfc445c710247c) Thanks [@afisch710](https://github.com/afisch710)! - CLI `trial` / `login` subcommands and proxy sinks for hosted create/rotate write `SMARTERWEATHER_API_KEY` to `.env` (mode 0600) and return only a key prefix — never the bearer, access token, or device code. Every mint path refuses a git-tracked `.env` before minting; `help` prints usage.

## 0.1.0

### Minor Changes

- [#80](https://github.com/smarterweather/developer/pull/80) [`4d46d5a`](https://github.com/smarterweather/developer/commit/4d46d5a52ba69988b43a509848f3e764f73d4ce2) Thanks [@afisch710](https://github.com/afisch710)! - Local `start_trial` writes `SMARTERWEATHER_API_KEY` to `.env` (mode 0600) and returns only a key prefix — the stdio bridge never prints the trial bearer.

## 0.0.3

### Patch Changes

- [#69](https://github.com/smarterweather/developer/pull/69) [`aaa61dc`](https://github.com/smarterweather/developer/commit/aaa61dc21e82c4238c7a296b7fb16b2a41dfd2eb) Thanks [@afisch710](https://github.com/afisch710)! - Point the default Streamable HTTP URL at `https://mcp.developers.smarterweather.com` after the portal `/mcp` cut.

## 0.0.2

### Patch Changes

- [#39](https://github.com/smarterweather/developer/pull/39) [`8f1b289`](https://github.com/smarterweather/developer/commit/8f1b289634a8a702fa8d9346dd3576cafb305a4c) Thanks [@afisch710](https://github.com/afisch710)! - When `SMARTERWEATHER_ONBOARDING_AUTH=required`, pin the mcp-remote OAuth callback to port `3334` and pass `--static-oauth-client-info` with the pre-registered public PKCE Clerk `client_id` (`PQcxOLVZg5kxzhoC`, overridable via `SMARTERWEATHER_ONBOARDING_OAUTH_CLIENT_ID`). Production Clerk keeps Dynamic Client Registration off; the bridge no longer depends on DCR.

## 0.0.1

### Patch Changes

- [#37](https://github.com/smarterweather/developer/pull/37) [`e68b12e`](https://github.com/smarterweather/developer/commit/e68b12eb1b6112fea4ec23e6cd179d392fef206f) Thanks [@afisch710](https://github.com/afisch710)! - When `SMARTERWEATHER_ONBOARDING_AUTH=required`, pin the mcp-remote OAuth callback to port `3334` and pass `--static-oauth-client-info` with the pre-registered public PKCE Clerk `client_id` (`PQcxOLVZg5kxzhoC`, overridable via `SMARTERWEATHER_ONBOARDING_OAUTH_CLIENT_ID`). Production Clerk keeps Dynamic Client Registration off; the bridge no longer depends on DCR.

## 0.0.0

### Major Changes

- [#26](https://github.com/smarterweather/developer/pull/26) [`389c795`](https://github.com/smarterweather/developer/commit/389c795e91c11ce255d4d6dda23bc7c3c5e2713f) Thanks [@afisch710](https://github.com/afisch710)! - GA release (`1.0.0`): replace the preview placeholder with the real stdio↔Streamable-HTTP bridge to the hosted developer onboarding MCP server, now live at `https://developers.smarterweather.com/mcp`. The bin `spawn()`s [`mcp-remote`](https://www.npmjs.com/package/mcp-remote) with the Smarter Weather URL default (overridable via `SMARTERWEATHER_ONBOARDING_MCP_URL` or a positional argument). Anonymous by default — the open discovery tools (`get_plans`, `get_documentation`, `sign_up`) need no credentials; set `SMARTERWEATHER_ONBOARDING_AUTH=required` to opt into the OAuth 2.1 + PKCE sign-in that unlocks the account-scoped key-lifecycle and billing tools. Adds `--version` short-circuit, signal forwarding, argv pass-through to `mcp-remote`, a vitest suite, and MCP Registry metadata (`mcpName`, `server.json`).

## 0.0.0-preview.2

### Patch Changes

- [#7](https://github.com/smarterweather/developer/pull/7) [`fea62d6`](https://github.com/smarterweather/developer/commit/fea62d68aca0e8ec323b5bd61bc757516898ada9) Thanks [@afisch710](https://github.com/afisch710)! - Correct the placeholder's hosted-server URL from `https://onboarding.smarterweather.com` to `https://developers.smarterweather.com/mcp`. Per the developer-platform domain registry (issue #7155, ADR-002), the meta MCP server (sw-onboarding) is co-hosted with the developer portal at `developers.smarterweather.com/mcp` via path-based CloudFront routing — `onboarding.smarterweather.com` is reserved for an unrelated future B2B product.

## 0.0.0-preview.1

### Patch Changes

- Initial preview placeholder. Bridge to https://developers.smarterweather.com/mcp — not yet functional. Real implementation ships in Phase 4 of the developer ecosystem rollout.
