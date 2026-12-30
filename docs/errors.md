# Errors and rate limits

Every error is a JSON problem document with a stable `type`. For errors
you can act on, a `next_steps` field tells you or your agent what to do.
This page lists each error type, what it means, and how to respond, plus
how rate limits work (each plan's numbers are on the [pricing
page](https://developers.smarterweather.com/pricing/#rate-limits)).

Problem documents follow [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457)
and use the `application/problem+json` media type. RFC 9457 obsoletes RFC
7807 with the same wire format.

## The `Problem` shape

Every 4xx or 5xx response body is a JSON object with:

| Field       | Type   | Required | Meaning                                                                 |
| ----------- | ------ | -------- | ----------------------------------------------------------------------- |
| `type`      | string | yes      | Stable URI identifying the error class. Switch on this.                |
| `title`     | string | yes      | Short human-readable label. Safe to display to end users as-is.        |
| `status`    | number | yes      | HTTP status code. Matches the response line.                           |
| `detail`    | string | no       | Free-form description with request-specific context. May change between releases. |
| `instance`  | string | no       | The request path the failure occurred on (e.g. `/v1/weather`). Pair it with the `X-Request-Id` response header in support tickets. |

Extension members beyond these five may appear (RFC 9457 §3.2); today
`401`, `402`, `403`, `429`, and a `404` for a point or place outside
coverage or a place not found carry `next_steps` (below). Ignore members you do not understand.

<a id="reason"></a>`reason` is an optional extension member: a snake_case
machine code from a bounded list, more specific than `type` (for example
`location_ambiguous` on a `bad-request`). Today it appears on
`trial-ended` (`exhausted` or `expired`) and on [MCP](#mcp) tool results.
Branch on `type` first; use `reason` only to refine it, and treat a value
you do not know as absent.

Errors the API itself returns are **`application/problem+json`**.
Responses that never reach it (an unknown route, a wrong method, a
gateway or throttling error in front of it) can be `text/plain` or
`application/json`, so accept both: branch on the HTTP status, then
parse the body as a problem when `Content-Type` says
`application/problem+json`.

Example, a key over its per-minute limit (`next_steps` links other than
the recommended one shortened to their `href`):

<!-- generated:example 429-rpm -->

```http
HTTP/1.1 429 Too Many Requests
Content-Type: application/problem+json
RateLimit-Daily-Limit: 1000
RateLimit-Daily-Remaining: 970
RateLimit-Daily-Reset: 21600
RateLimit-Limit: 30
RateLimit-Policy: 30;w=30
RateLimit-Remaining: 0
RateLimit-Reset: 30
Retry-After: 1

{
  "type": "https://smarterweather.com/errors/rate-limit-exceeded",
  "title": "Too Many Requests",
  "status": 429,
  "detail": "You have exceeded your API rate limit. Slow your request rate. Retry after the Retry-After / RateLimit-Reset headers.",
  "instance": "/v1/weather",
  "next_steps": {
    "recommended": "wait",
    "wait": {
      "href": "https://developers.smarterweather.com/errors?utm_campaign=429&utm_medium=problem-json&utm_source=api#rate-limit-exceeded",
      "description": "Wait the number of seconds in Retry-After (retry_after_seconds on MCP), then send the request again."
    },
    "errors": {
      "href": "https://developers.smarterweather.com/errors?utm_campaign=429&utm_medium=problem-json&utm_source=api"
    },
    "pricing": {
      "href": "https://developers.smarterweather.com/pricing?utm_campaign=429&utm_medium=problem-json&utm_source=api"
    }
  }
}
```

<!-- /generated -->

## `next_steps`: the error tells you what to do

<a id="next-steps"></a>A `401`, `402`, `403`, `429`, or a `404` for a point
or place outside coverage or a place not found is where a first integration most often
stalls, so those statuses carry a `next_steps`
extension member: a map of link relations, each `{ href, description }`
plus optional grant fields, plus `recommended` naming the one to take
first. When present, `if_no_human_present` names the relation an
autonomous agent should take if nobody can act on `recommended` right
now. Relations today: `device_flow` (401 recommended; also carries
`command`, `client_id`, `device_authorization_endpoint`, `token_endpoint`,
`api_keys_endpoint`), `trial` (on `401` while trial keys are enabled, as
`if_no_human_present`; carries `command`, `challenge_endpoint`,
`mint_endpoint`), `get_key`, `quickstart`, `agents`,
`onboarding_mcp`, `keyless_x402`, `key_handling`, `errors` (on `401`;
`403` recommends `get_key`), `claim` (on `402` and trial-route `403`),
`wait`, `pricing`, `errors` (on a per-minute `429`, REST and [MCP](#mcp);
`wait` recommended), `upgrade`, `pricing`, `usage`, `errors` (on any
other `429`; an [MCP](#mcp) `429` for a key's limit carries `pricing` and
`errors`, `pricing` recommended; at the test-key limit it carries
`get_key` and `errors`, `get_key` recommended, and a keyless wallet's
carries none), and `coverage`, `errors` (on `404`; `coverage`
recommended). New relations may be added; ignore unknown ones. Every `href` carries
`utm_source=api&utm_medium=problem-json&utm_campaign=<status>` on the API
and `utm_source=mcp&utm_medium=mcp&utm_campaign=<response>` on the
Weather MCP. Grant
endpoints on `device_flow` do not get UTM. When a trial key's free value
ends, the response is `402` with `next_steps.recommended = claim`; the
per-key claim href uses a claim ticket in the URL fragment
(`https://developers.smarterweather.com/claim/#ticket=<ticket>`).
The trial key endpoint (`POST /developer/keys/trial`) also carries
`next_steps` on its `400` (`recommended = trial`, the exact request to send),
`429` and `503` (`recommended = device_flow`).

The keyless `401` (links other than the recommended one shortened to
their `href`):

<!-- generated:example 401 -->

```http
HTTP/1.1 401 Unauthorized
Content-Type: application/problem+json
WWW-Authenticate: Bearer realm="api.smarterweather.com"

{
  "type": "https://smarterweather.com/errors/unauthorized",
  "title": "Unauthorized",
  "status": 401,
  "detail": "Missing Authorization header. Pass your API key as 'Authorization: Bearer sw_live_*'.",
  "instance": "/v1/weather",
  "next_steps": {
    "recommended": "device_flow",
    "device_flow": {
      "href": "https://developers.smarterweather.com/agents?utm_campaign=401&utm_medium=problem-json&utm_source=api#device-flow",
      "description": "Human present: run the `command` below. It shows the human a verification URL and code, writes SMARTERWEATHER_API_KEY to ./.env (0600, gitignored), and prints only a key prefix. Without Node: device grant at the endpoints below, then POST api_keys_endpoint and write only the response's key field to .env as a SMARTERWEATHER_API_KEY= line (e.g. pipe through jq -r .key). Never print the key or access token.",
      "command": "npx -y @smarterweather/mcp-onboarding@latest login",
      "client_id": "k2h05BUoTP393zcD",
      "device_authorization_endpoint": "https://clerk.smarterweather.com/oauth/device_authorization",
      "token_endpoint": "https://clerk.smarterweather.com/oauth/token",
      "api_keys_endpoint": "https://api.smarterweather.com/developer/keys"
    },
    "agents": {
      "href": "https://developers.smarterweather.com/llms.txt?utm_campaign=401&utm_medium=problem-json&utm_source=api"
    },
    "errors": {
      "href": "https://developers.smarterweather.com/errors?utm_campaign=401&utm_medium=problem-json&utm_source=api"
    },
    "get_key": {
      "href": "https://developers.smarterweather.com/dashboard/api-keys?utm_campaign=401&utm_medium=problem-json&utm_source=api"
    },
    "key_handling": {
      "href": "https://developers.smarterweather.com/agents?utm_campaign=401&utm_medium=problem-json&utm_source=api#key-handling"
    },
    "keyless_x402": {
      "href": "https://developers.smarterweather.com/agents?utm_campaign=401&utm_medium=problem-json&utm_source=api#x402"
    },
    "onboarding_mcp": {
      "href": "https://developers.smarterweather.com/agents?utm_campaign=401&utm_medium=problem-json&utm_source=api"
    },
    "quickstart": {
      "href": "https://developers.smarterweather.com/quickstart?utm_campaign=401&utm_medium=problem-json&utm_source=api"
    }
  }
}
```

<!-- /generated -->

<!-- generated:example 401-trial-delta -->

When trial keys are enabled, the 401's `next_steps` also carries `if_no_human_present` and `trial` (`if_no_human_present` names the link an agent with no human present should take):

```json
{
  "if_no_human_present": "trial",
  "trial": {
    "href": "https://developers.smarterweather.com/agents?utm_campaign=401&utm_medium=problem-json&utm_source=api#trial",
    "description": "No account: a trial key, issued under the Developer Terms at https://developers.smarterweather.com/legal/terms. First show the person you work for the terms and get a yes. An unattended job goes on only if its operator has accepted them; otherwise stop and say that a person needs to accept them. Then run the `command` below with --accept-terms added. It creates a trial key, writes SMARTERWEATHER_API_KEY to ./.env (0600, gitignored), prints only a key prefix and claim link. Without Node: GET challenge_endpoint, solve the SHA-256 proof-of-work, then POST mint_endpoint with the JSON body {\"challenge_token\": \"<from the challenge>\", \"solution\": \"<decimal string>\", \"accept_terms\": <true only once accepted as above>, \"client\": {\"name\": \"<your app name>\"}} (newer challenge responses carry the terms as terms_url, plus a request_example whose accept_terms stays false until you change it). Its api_key field is the bearer; write only that field to .env as a SMARTERWEATHER_API_KEY= line and never print it. Claim into a free account before claim_expires_at.",
    "command": "npx -y @smarterweather/mcp-onboarding@latest trial",
    "challenge_endpoint": "https://api.smarterweather.com/developer/keys/trial/challenge",
    "mint_endpoint": "https://api.smarterweather.com/developer/keys/trial"
  }
}
```

<!-- /generated -->

The trial key is issued under the
[Developer Terms](https://developers.smarterweather.com/legal/terms/). An
agent shows that link to the person it works for and, after they say yes,
runs the `trial` link's `command` with `--accept-terms`. An unattended job
passes the flag only when its operator has accepted the terms.

`401` and `403` also carry an [RFC 6750](https://www.rfc-editor.org/rfc/rfc6750#section-3)
`WWW-Authenticate: Bearer` challenge. A request with no credentials gets
the bare `realm` (§3.1); otherwise `error` is `invalid_request`
(malformed header), `invalid_token` (unknown, revoked, or expired key),
or `insufficient_scope` (with `scope` naming what the route needs), and
`error_uri` points at this page.

## Canonical error `type` URIs

The `type` URI prefix is `https://smarterweather.com/errors/`. These
URIs are stable: new error classes are added over time, but existing
URIs do not change meaning. Compare `type` as an opaque string --
don't fetch it at runtime. Each one redirects to its row below when a
human does open it.

| `type` (URI suffix)     | HTTP | When                                                                                                     | Client reaction                                                                       |
| ----------------------- | ---- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| <a id="bad-request"></a>`bad-request` | 400  | Malformed query string, missing required parameter, invalid lat/lon.                                     | Fix the request. Do not retry.                                                        |
| <a id="invalid-request"></a>`invalid-request` | 400 | A key-API request body is malformed: not JSON, not an object, or a field is missing or has the wrong shape. `field` names the offending field (for example `client.name`) when there is one. | Fix the body. When creating a trial key, start from the challenge's `request_example`. Set `accept_terms` to true only after the person you work for says yes to the terms, or your operator has accepted them. Do not retry as-is. |
| <a id="trial-challenge-invalid"></a>`trial-challenge-invalid` | 400 | Trial key creation: the challenge token is invalid, expired, or bound to another IP, or the proof-of-work solution is wrong. | GET a fresh challenge, solve it, and try again. |
| <a id="terms-not-accepted"></a>`terms-not-accepted` | 400 | Trial key creation or claim: `accept_terms` is not `true`. | Read the terms (the challenge's `terms_url`). Set `accept_terms` to true only after the person you work for says yes to the terms, or your operator has accepted them. |
| <a id="idempotency-key-reserved"></a>`idempotency-key-reserved` | 400 | An app you signed in to sent `Idempotency-Key: first-key` when creating, rotating, or claiming an API key. That value is reserved. Nothing was created or changed. | Send another value, such as a new UUID. |
| <a id="unauthorized"></a>`unauthorized` | 401  | `Authorization: Bearer` header missing or malformed, or the key is unrecognized, revoked, or expired.     | Follow `next_steps.recommended` (get a key at the dashboard, or one of the agent paths). Do not retry. Read `detail` for which case it was. |
| <a id="trial-ended"></a>`trial-ended` | 402  | A trial key's free value ended (lifetime call cap spent or key clock expired) while the claim window is still open. Body carries `reason` (`exhausted` \| `expired`), `claim_expires_at`, and `next_steps.recommended = claim`. | Follow `next_steps.claim` (a developer site page with a claim ticket in the URL fragment). Do not treat as a rate limit; a wait will not restore free value. |
| <a id="payment-required"></a>`payment-required` | 402 | MCP only: a keyless call to a paid tool asked to pay with [x402](https://www.x402.org/) (for example, on `https://mcp.smarterweather.com/?payment=x402`) and carried no valid payment. A keyless call that didn't ask gets `unauthorized`. The text block also carries the x402 `PaymentRequired` members (`x402Version`, `accepts`, `resource`), and `structuredContent` is the bare `PaymentRequired`; a payment proof the server cannot use gets the same, re-quoted, with the reason in `detail`. `next_steps` names the free-key paths. | Pay one of `accepts` and retry with the payment, or follow `next_steps` for a key. Do not retry as-is. |
| <a id="forbidden"></a>`forbidden` | 403  | The key authenticates but its scopes or plan do not grant access to the requested resource.               | Surface with an upgrade CTA; `next_steps` carries the links. |
| <a id="trial-route-not-allowed"></a>`trial-route-not-allowed` | 403  | A trial key authenticated but is not allowed to call this route. `next_steps.recommended = claim`. | Claim the key for full API access, or call a route under `/v1/weather`, `/v1/geocode`, `/v1/alerts`, or `/v1/catalog` (which spends no trial call). The same key works on every Weather MCP tool. A trial key created before `/v1/catalog` opened to trials gets this error on `/v1/catalog`: create a new trial key. |
| <a id="sign-in-required"></a>`sign-in-required` | 403 | A key or webhook route received a token that is not a sign-in to your account. Carries no `next_steps`. | Sign in to Smarter Weather, then send the new token. |
| <a id="oauth-audience-required"></a>`oauth-audience-required` | 403 | A key or webhook route received an OAuth token issued for another server, such as the Weather MCP, or for none. Carries no `next_steps`. | Connect the app to the Onboarding MCP (`https://mcp.developers.smarterweather.com`) and use its tools, or manage keys in the dashboard. |
| <a id="oauth-not-allowed"></a>`oauth-not-allowed` | 403 | The app that holds this OAuth token cannot make this request. A token from `npx -y @smarterweather/mcp-onboarding@latest login` or the device grant gets this on every key and webhook route except `POST /developer/keys`. The token of an app connected to the Onboarding MCP gets this when it creates or rotates a key over REST. Carries no `next_steps`. | Do not retry. Make the change in the dashboard. An app connected to the Onboarding MCP can call `create_api_key` or `rotate_api_key` there for a one-time link. |
| <a id="not-found"></a>`not-found` | 404  | The resource does not exist. A place that matches no US location also carries `next_steps.coverage`.      | Treat as permanent.                                                                   |
| <a id="outside-coverage"></a>`outside-coverage` | 404 | The point or place is outside the 50 US states and DC. | Do not retry; follow `next_steps.coverage`. |
| <a id="too-many-requests"></a>`too-many-requests` | 429 | A per-minute or per-day limit reached on a surface that is not scoped to a key. | Honor `Retry-After`; exponential backoff on subsequent hits. |
| <a id="rate-limit-exceeded"></a>`rate-limit-exceeded` | 429 | Your API key exceeded its per-minute or per-day limit, and `RateLimit-*` headers say which. Or, on the Free plan, the account used its monthly credits: that `429` carries `Retry-After` to the 1st at 00:00 UTC and no `RateLimit-*` headers, and an MCP result's `reason` is `monthly_exceeded`. Or, on the Free plan, the key reached its daily alert limit (MCP `reason` `alerts_daily_exceeded`). Or a paid account is at its on-demand spending limit: an MCP result's `reason` is then `monthly_exceeded`. Or, on the Developer and Professional plans, the account's test keys used their monthly credits (MCP `reason` `monthly_exceeded`). `next_steps` says what to do next. | Honor `Retry-After` / `RateLimit-Reset`. At the per-minute limit, REST and MCP both recommend `next_steps.wait`: wait, then send the request again. At the other limits a REST response recommends `next_steps.upgrade` to raise the limit; an MCP result for a key recommends `next_steps.pricing`, the plans page. At the on-demand spending limit both recommend `next_steps.upgrade`, the Billing page. At the test-key limit both recommend `next_steps.get_key`. An MCP keyless wallet limit carries no `next_steps`. |
| <a id="trial-mint-rate-limited"></a>`trial-mint-rate-limited` | 429 | Trial key creation: this IP reached its daily cap on new trial keys. `Retry-After` counts down to UTC midnight. | Reuse the trial key you already created, or follow `next_steps.recommended` (`device_flow`) to get a regular key. |
| <a id="payload-too-large"></a>`payload-too-large` | 413 | The request body exceeded the endpoint's cap (1 MiB on every `/v1` route that takes a body). | Split the request. Do not retry as-is. |
| <a id="conflict"></a>`conflict` | 409 | The write conflicts with current state. On `GET /v1/features/{product_id}`, `reason` `cursor_stale`: the data changed between pages. | Re-read state and retry once if the conflict is stale; for `cursor_stale`, page again from the start (`suggested_call` drops the cursor). |
| <a id="key-already-created"></a>`key-already-created` | 409 | A token from `npx -y @smarterweather/mcp-onboarding@latest login` or the device grant repeated an `Idempotency-Key` that already created an API key. That key still exists and is not shown again. | Send a new `Idempotency-Key` to create another key. You can revoke the earlier one in the dashboard. |
| <a id="query-too-slow"></a>`query-too-slow` | 422 | `GET /v1/features/{product_id}`: the read, a `where` read included, did not finish within its time budget (`reason` `query_too_slow`). | Narrow it: a smaller area or box, fewer `area[feature_ids]`, a `filter`, or a lower `limit` (a `where` read lists no features, so `limit` does not narrow it). Do not retry as-is. |
| <a id="too-many-features"></a>`too-many-features` | 422 | `reason` `too_many_features`: a path crosses more of a product's features than the route reads, or a `GET /v1/features/{product_id}` `where` read matches more features than one read takes. | Send a shorter path, a smaller area or bbox, or a `filter`. Do not retry as-is. |
| <a id="where-no-frame"></a>`where-no-frame` | 422 | `GET /v1/features/{product_id}`: the `where` product has no frame at the read's `at`, or a `where` variable holds none there (the detail names it) (`reason` `where_no_frame`). | Send an `at` inside the product's served range (`GET /v1/catalog/{id}`: its horizon and history), or one at which every `where` variable has a frame. Do not retry as-is. |
| <a id="flag-disabled"></a>`flag-disabled` | 403 | The endpoint exists but is not enabled for this key. | Treat as not available for this key. |
| <a id="client-closed-request"></a>`client-closed-request` | 499 | The client closed the connection before the answer was ready (today on `GET /v1/agriculture/growing-degree-days`). Nobody reads this body; it is in the access log and request metrics, not counted as a server error. | None: it describes a request you already abandoned. Send it again if you still need the answer. |
| <a id="internal"></a>`internal` | 500  | Unhandled server error. Logged with a request id we can look up.                                         | Retry with exponential backoff (max 3); on persistent failure, open a support ticket.  |
| <a id="upstream"></a>`upstream` | 502  | A data source behind the API rejected the request, or has no usable answer for it. A source that is down or failing is a `service-unavailable`. | Retry with exponential backoff. Usually transient.                                    |
| <a id="service-unavailable"></a>`service-unavailable` | 503  | A dependency needed to authorize or serve the request is temporarily unreachable, or the API is at capacity (`Retry-After: 1`). | Honor `Retry-After` when present; otherwise retry with exponential backoff. Never treat as an auth failure. |
| <a id="trial-mint-unavailable"></a>`trial-mint-unavailable` | 503 | Trial key creation: the daily cap on new trial keys across all callers is reached. `Retry-After: 3600`. | Follow `next_steps.recommended` (`device_flow`) for a regular key, or retry after `Retry-After`. |
| <a id="timeout"></a>`timeout` | 504  | The handler deadline elapsed before a downstream response arrived.                                       | Retry with exponential backoff. Usually transient.                                    |

<!-- generated:example coverage -->

Smarter Weather covers the 50 US states and DC only. The US territories (Puerto Rico, the US Virgin Islands, Guam, the Northern Mariana Islands and American Samoa) and other countries are outside it. Every route that takes a point (lat and lon, zip or location) returns 404 outside-coverage for a point outside the 50 states and DC. /v1/alerts and /v1/observations return it for a bounding box that touches no US domain (CONUS, Alaska, Hawaii); a box that touches one may still include area outside the US. /v1/weather/batch reports it per item as outside_coverage, and /v1/point with points and /v1/series/batch mark such points out_of_domain, as they do a point the check could not reach in time (retry it). If the location lookup is unavailable, the check can briefly fail open. Routes keyed by a station, radar site, forecast office or alert id, and lists that cover the whole country, are not filtered by point, so do not treat an empty result as an all-clear. Do not retry a response with type `outside-coverage`.

<!-- /generated -->

Note that **401 is a single type**. The API deliberately does not
distinguish "unknown key" from "revoked key" in the `type` URI, because
doing so would let an unauthenticated caller probe which key strings
were once valid. Branch on `detail` for user-facing copy, never for
control flow.

## Retry guidance

| Error class                                                       | Retry? |
| ----------------------------------------------------------------- | ------ |
| `bad-request`, `unauthorized`, `forbidden`, `trial-ended`, `trial-route-not-allowed`, `not-found` | No |
| `payment-required` | Once, with a payment for one of `accepts`. |
| `invalid-request`, `terms-not-accepted` | No; fix the body first. |
| `idempotency-key-reserved` | Once, with another `Idempotency-Key`. |
| `key-already-created` | Only to create another key, with a new `Idempotency-Key`. |
| `sign-in-required`, `oauth-audience-required` | After signing in as the row says. |
| `oauth-not-allowed` | No |
| `trial-challenge-invalid` | Once, with a fresh challenge. |
| `too-many-requests`, `rate-limit-exceeded`, `trial-mint-rate-limited` | After `Retry-After` (or the `RateLimit-Reset` window), unless `next_steps.recommended` is something other than `wait`. |
| `trial-mint-unavailable` | After `Retry-After`. |
| `payload-too-large`, `flag-disabled`, `query-too-slow`, `too-many-features`, `where-no-frame` | No; `query-too-slow` and `too-many-features` after narrowing the request (a `where` read too), `where-no-frame` with another `at`. |
| `conflict` | Once, after re-reading state. |
| `client-closed-request` | Not applicable; you closed the request. |
| `service-unavailable` | After `Retry-After` when present, otherwise exponential backoff; max 3 retries either way. |
| `internal`, `upstream`, `timeout` | Exponential backoff, max 3 retries. |

Start retries at 250 ms, double the wait each time up to about 2 s, and
stop after 3. Spacing retries this way keeps clients from retrying all at
once after a short upstream outage.

## Rate limits

Limits depend on your plan and apply per key: a per-minute limit and a
daily cap. Both count requests; billing counts credits. Every request
your key makes counts, whatever its status, except one answered `503`
before the key is checked or because it could not be checked, one
answered `403` for a missing scope, and requests to the health, status
and deprecations endpoints (`/v1/health`, `/v1/status` and
`/.well-known/deprecations`), which are not rate limited. Three more
exceptions:

- A request rejected with a `429` uses nothing. A per-minute `429` does
  not use a daily request, and a daily-cap `429` does not use the
  per-minute allowance.
- A trial key's `403` `trial-route-not-allowed` on a route the API
  serves gets its per-minute token back. That refund is itself
  rate-limited per route.
- On the Weather MCP, a trial key's `search_data`, `describe_data`,
  `get_context` and `get_status` calls use a separate shared limit
  first. They count toward the key's per-minute limit only when that is
  used up.

The Free plan also has monthly credits per account, shared by all of
the account's keys (test keys too) across REST and MCP. Once the account
has used them, a request that costs credits returns `429`
`rate-limit-exceeded` until the 1st at 00:00 UTC. That `429` carries
`Retry-After` and no `RateLimit-*` headers; an MCP result's `reason` is
`monthly_exceeded`. Requests that cost 0 credits, such as `/v1/catalog`,
stay open.

A paid account at its on-demand spending limit gets the same `429` on a
request that costs credits. `next_steps.upgrade` is the Billing page,
where you raise the limit. Requests start again about a minute after you
raise it, or when the billing period renews, so `Retry-After` is one
minute. Test keys keep working, within their own monthly credits. Until
then, requests that cost 0 credits stay open, and alerts answer as on the
Free plan: at 0 credits, within the Free plan's daily alert limit per key.
An MCP `get_data` call that selects alerts and other data returns the
alerts and counts against that alert limit instead of the daily cap.

On the Developer and Professional plans, the account's test keys share
monthly credits of their own, as many as the Free plan has. Once they are
used, a test key's request that costs credits returns the same `429` until
the 1st at 00:00 UTC. Live keys are not affected. Requests that cost 0
credits stay open, and alerts, alone or with other data, answer as they do
at the on-demand spending limit.

Alerts are never refused at the monthly credits or the daily cap, on any
plan. An alert read is `/v1/alerts`, `/v1/alerts/{id}`,
`/v1/features/nws_alerts` (and its `/query`), or an MCP `get_data` call
that selects only alerts. On the Free plan an alert read costs 0 credits
and counts against its own daily limit per key instead of the daily cap;
on an alert read the `RateLimit-Daily-*` headers show that limit. Past
it, an alert read returns `429` `rate-limit-exceeded` until 00:00 UTC
(MCP `reason` `alerts_daily_exceeded`). On a paid plan an alert read
costs what any read of its shape costs and has no daily limit, unless
the account is at its on-demand spending limit or the key is a test key
past its monthly credits. The per-minute limit applies to alert reads as
to every request. After the Free credits are used, an MCP `get_data` call
that selects alerts and other data returns the alerts and marks each other
element `monthly_exceeded`, with the plans link in its `notes`. Such a call
still counts against the daily cap, so once the cap is reached it is refused
whole, alerts included: send alerts on their own to keep getting them.
The alert limit is counted on REST and MCP separately, and on REST by
each server, so a key can sometimes make a few more alert reads in a day
than the limit.

Daily caps reset at 00:00 UTC. The `RateLimit-*`
headers on a response show what is left. On a `429`, wait for
`Retry-After` before you send the next request. Each plan's numbers are
in the [rate limits table](https://developers.smarterweather.com/pricing/#rate-limits)
on the pricing page.

## Rate-limit headers

<a id="rate-limit-headers"></a>

<!-- generated:example rate-limit-headers -->

A request with a valid key gets these headers (the `RateLimit-Daily-*` ones only when the key has a daily cap). A response sent before the per-minute limit is checked carries no `RateLimit-*` header: a `401`, a `403` for a missing scope, a `503` before the key is checked or because it could not be checked, or a `429` for used-up monthly credits or the on-demand spending limit. The examples are a free key after its first call; `Retry-After` is from a `429`:

| Header | Example | Meaning |
| ------ | ------- | ------- |
| `RateLimit-Limit` | `30` | Burst size: requests you can send back to back. |
| `RateLimit-Remaining` | `29` | Requests left in the burst right now. |
| `RateLimit-Reset` | `1` | Seconds until the burst is fully refilled. |
| `RateLimit-Policy` | `30;w=30` | Burst and refill window as limit;w=seconds. The sustained rate is limit x 60 / w per minute. |
| `RateLimit-Daily-Limit` | `1000` | Requests per UTC day for this key. |
| `RateLimit-Daily-Remaining` | `999` | Requests left today. |
| `RateLimit-Daily-Reset` | `21600` | Seconds until the daily count resets at UTC midnight. |
| `Retry-After` | `1` (from a 429) | On a 429, and on some 503s: seconds to wait before the next request. |

<!-- /generated -->

## On MCP

<a id="mcp"></a>The Weather MCP (`mcp.smarterweather.com`) uses
this same model. A failed `tools/call` is a result with `isError: true`
whose first text block is one of these `Problem` objects, serialized as
JSON, with the same `type` URIs. It carries no `structuredContent`, with one
exception: on `payment-required` the text block also carries the x402
`PaymentRequired` members and `structuredContent` is the bare
`PaymentRequired`, the two places x402 clients read it. There is no HTTP
status per tool call, so key on `type`, then `status`. Argument, location,
dataset and rate-limit problems add a [`reason`](#reason): `input_validation`,
`location_required`, `location_conflict`,
`coordinates_incomplete`, `coordinates_out_of_range`, `location_not_found`,
`location_ambiguous`, `unknown_dataset`, `superseded_product`, `map_only`, `rpm_exceeded`, `daily_exceeded`, `monthly_exceeded`, `alerts_daily_exceeded`,
`wallet_limited`, or `output_validation` on a `500`. A keyless call refused
with `unauthorized` carries `auth_required` (no key was sent) or
`empty_authorization` (the `Authorization` header is empty). A `payment-required`
quote carries none. A re-quote after settlement failed carries
`settlement_rejected` (the facilitator refused your authorization, for
example a used nonce or low balance) or `settlement_failed` (the
facilitator or chain failed). After `settlement_failed` the payment may
still have settled: check your wallet before paying again.

- Argument errors (a value that fails the tool's input schema, or a
  precondition such as an ambiguous place name) are `bad-request` with the
  reason in `detail`. A tool the server does not serve is not a tool
  result: it is a JSON-RPC error `-32602` whose message lists the server's
  tools and says that `search_data` returns the `get_data` call for a
  question. An ambiguous place
  name adds `candidates`, an array of `{name}` objects to offer the user
  (names only, no coordinates).
- A `get_data` select naming a map layer, which `render` draws and
  `get_data` does not read, is `not-found` with reason `map_only`. It adds
  `map_only`, an array of `{token, product, call}` objects, one per
  distinct `render` call in select order (tokens that draw the same layer
  share one entry, under the first token): `call` draws it (absent when
  the connection does not list `render`; when the layer needs a place and
  the select sent none, `detail` asks you to add `location`), and
  `suggested_call` is the first of them. A bare standard name that only
  map layers draw gets one entry per layer that draws it, so one `token`
  can head several entries and one `product` can appear under several
  tokens: key an entry by its `token` and `product` together. A place in
  one layer's region keeps that layer only, drawn at the place. With no
  place, a place in no layer's region, a place that does not resolve, or
  a `bbox` across the antimeridian, each layer's `call` draws it over its
  own region, and `detail` says why.
  Nothing in the select is read.
- A `400` or `404` problem from the API behind a tool reaches you as the
  API sent it, `next_steps` included (for example `outside-coverage`).
- Every `5xx` carries a fixed, generic `detail`. When the API behind a tool
  answers `503` or `429` with `Retry-After`, the problem carries it as
  `retry_after_seconds`, as `rate-limit-exceeded` does.
- `get_data` withholds a dataset behind a per-caller flag (civic places
  today) when it is not enabled for the caller: that element has `status:
  entitlement_required` and no features, and a call that reads only
  withheld datasets returns `flag-disabled` (`403`, no `next_steps`)
  without calling the API behind it. A second text block tells a model not
  to retry. The `detail` says "this caller" rather than "this API key",
  because an MCP caller may have no key. `get_context` does not fail in that case: it
  returns place and ZIP rows without address or POI rows.
- A tool whose API answers `flag-disabled` itself returns the same `403`
  and stop, not a retryable `503`.
- `next_steps` appears on `401`, `402` (`trial-ended`, `payment-required`),
  `403` (trial keys), `404` (`outside-coverage`, and `not-found` for a
  place), `429` (`rate-limit-exceeded` for a key) and on the `503` a
  keyless x402 call gets while the payment rail is unavailable.
- `rate-limit-exceeded` covers a key over its limit and a keyless x402
  wallet over its per-minute limit; it carries `retry_after_seconds` in
  place of the `Retry-After` header and no `PaymentRequired`, so x402
  clients do not treat it as payable. For a key, `detail` is a message
  you can show a person. It says when the limit resets or how long to
  wait, then links to the plans page and to the
  [`rate-limit-exceeded`](#rate-limit-exceeded) entry. Its `next_steps`
  recommends `pricing` and also carries `errors`; at the per-minute
  limit it recommends `wait`; at the on-demand spending limit it
  recommends `upgrade`, the Billing page; at the test-key limit it
  recommends `get_key`, with no plans link. A wallet over its limit
  (`reason` `wallet_limited`) gets no `next_steps`.
- A result for a call with a key carries `_meta["smarterweather.dev/budget"]`
  holding the [rate-limit header](#rate-limit-headers) values under their
  REST names. On a trial key, `search_data`, `describe_data`,
  `get_context` and `get_status` results carry these values only when the
  call was checked against the key's own limit.

  On a trial key, a served, failed or `trial-ended` result also
  carries `X-Trial-Calls-Remaining` and `X-Trial-Expires-At`. They are
  absent on `rate-limit-exceeded`, `trial-route-not-allowed`,
  `unauthorized` and the `service-unavailable` answered while trial
  enforcement is unavailable, and when the key is no longer a trial key. A trial call that fails,
  including a result that fails the tool's output schema, is not counted
  against the trial, and the count shows it. An argument error from the
  tool's input schema carries no budget and is not counted against the
  trial.
- When one of several sources inside a successful result fails, that entry
  carries `error` (the problem's `detail`) and `error_type` (its `type`)
  instead of failing the call.

Retry by the table above.

## Including errors in support requests

When you email [developers@smarterweather.com](mailto:developers@smarterweather.com),
send the `X-Request-Id` header value and the `instance` path from the
body. We use them to find your request.
