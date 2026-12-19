---
date: 2026-12-19
status: implemented
---

# Telegram and Discord market desk bot

## Problem

pleb.trade exposes read-only market research through same-origin JSON endpoints,
but chat users need a safe, low-friction way to look up those boards without a
wallet or a trading workflow. A chat bot also introduces untrusted input, public
webhook endpoints, secret handling, and an execution boundary that must be
explicit.

The goal is one public Cloudflare Worker with Telegram and Discord webhook
adapters, one shared command core, and no capability beyond read-only market
research.

## Outcomes

- A user can run the same market commands in Telegram and Discord.
- Every reply is compact, platform-safe, and labelled as data research rather
  than advice.
- Requests use only fixed-origin `GET` calls to the public pleb.trade API.
- A missing channel secret fails closed, an invalid signature or webhook secret
  is rejected, and an upstream failure produces one generic, safe response.
- Local tests exercise commands, authentication, rendering, caching, timeouts,
  and webhook delivery without credentials or external network access.

## Scope

### In scope

- Telegram slash commands and text-message guidance through
  `POST /telegram/webhook`.
- Discord application commands and component-interaction fallback through
  `POST /discord/interactions`, using deferred responses and follow-up
  webhooks.
- Shared `/help`, `/markets`, `/token`, `/search`, `/flow`, `/indicators`,
  `/quote`, `/sentiment`, and `/terminal` commands. Telegram also accepts
  `/start` as an alias for `/help`.
- Defensive readers for the pleb.trade market JSON, a bounded in-memory TTL
  cache, in-flight request coalescing, and an 8 second fetch timeout.
- A service card, health endpoint, setup scripts, CI, and public repository
  documentation.

### Non-goals

- No wallet connection, custody, key handling, signing, order building, swap
  preparation, trade execution, or transaction submission.
- No background alerts, scheduled posting, price notifications, Gateway
  connection, or always-on chat bot process.
- No personalised financial advice, return promises, strategy recommendation,
  or profitability claim.
- No write endpoints, user accounts, persistence, analytics, or admin surface.
- No runtime use of `DISCORD_BOT_TOKEN`; it is a setup-only secret.

## Product contract

Commands use a positional argument grammar shared by both channels. Telegram
accepts extra spaces and normalises control characters. Discord maps its named
options to the same argument order.

| Command           | Arguments                        | Result                                        |
| ----------------- | -------------------------------- | --------------------------------------------- |
| `/help`, `/start` | none                             | Overview, command list, scope boundary        |
| `/markets`        | optional board and EVM network   | Top 5 rows from the selected board            |
| `/token`          | Solana mint or pool address      | Resolved pool statistics                      |
| `/search`         | query, 1–64 characters           | Top 5 Jupiter token matches                   |
| `/flow`           | pool or mint; optional timeframe | Deterministic rule-based flow read            |
| `/indicators`     | pool or mint; optional timeframe | Eight technical rows and summary              |
| `/quote`          | pool or mint; amount in SOL      | Indicative quote, 0.01–1000 SOL               |
| `/sentiment`      | none                             | Broad-market Fear & Greed reading             |
| `/terminal`       | mint or pool address             | Resolved pool name, address, and terminal URL |

Boards are `pump` (default), `jupiter`, `perps`, `evm`, and `collectibles`.
The EVM network is `base` (default), `eth`, `arbitrum`, or `optimism`; it is
only valid with the EVM board. Timeframes are `5m` (default), `15m`, `1h`, and
`4h`.

The default origin is `https://pleb.trade`. It may be replaced only by a
deployment variable with an `http` or `https` origin, without credentials,
query, fragment, or base path. Users never supply an origin.

## Architecture

![Request path for the Telegram and Discord adapters](./diagrams/01a28e22c40f7774/architecture.svg)

This diagram shows the single Worker's read path and is the starting point for
reviewing channel authentication, command ownership, and data access. Open it
when changing the boundary between a channel adapter, the shared command core,
or the pleb.trade data reader.

- The Telegram and Discord routes terminate at channel adapters. The Telegram
  adapter verifies the configured secret-token header with a constant-time
  comparison. The Discord adapter bounds the raw body to 64 KiB, then verifies
  the Ed25519 signature over the timestamp and body before parsing JSON.
- Each adapter turns platform-specific input into a shared `CommandRequest`.
  The command core validates arguments, resolves a pool when needed, calls the
  fixed-origin API client, and returns a shared `BotReply`.
- The API client uses a small bounded TTL cache (25 seconds by default) with
  in-flight coalescing and an 8 second hard timeout. It caches successful raw
  JSON only; failures and 404 responses are not cached. API GETs set
  `redirect: "error"` so a 3xx cannot leave the fixed origin.
- Renderers own platform escaping and size limits. Telegram receives HTML with
  previews disabled. Discord receives one deferred acknowledgement and then a
  follow-up webhook with embeds and mentions disabled.
- A solid arrow is an HTTP request or response. The Discord note is the only
  asynchronous path: the Worker returns `{ "type": 5 }` immediately and passes
  the follow-up work to `ctx.waitUntil` under an 18 second command budget and an
  8 second follow-up delivery timeout.

### Source modules

- [Worker routes](../../src/worker.ts) own service discovery, configuration
  lookup, and dispatch to the channel adapters.
- [Telegram adapter](../../src/channels/telegram.ts) authenticates, parses
  updates, sends HTML messages, and maps delivery failure to a non-2xx Worker
  response.
- [Discord adapter](../../src/channels/discord.ts) verifies signatures, handles
  PING, schedules deferred follow-ups, and never logs interaction tokens.
- [Command core](../../src/core/commands.ts) validates and dispatches to
  [market boards](../../src/core/markets.ts),
  [lookup commands](../../src/core/inspect.ts), and
  [analytics commands](../../src/core/analytics.ts).
- [pleb.trade data reader](../../src/core/plebtrade.ts) owns fixed-origin GET
  requests, defensive readers, caching, timeout handling, and not-found
  fallback.
- [Telegram renderer](../../src/core/render-telegram.ts) and
  [Discord renderer](../../src/core/render-discord.ts) enforce platform limits.

### Data flow

1. A platform route checks that the channel's required configuration exists.
   Missing configuration returns `503` with a fixed JSON body.
2. The adapter authenticates the request before reading application JSON.
   Unauthorised requests return `401`; malformed authenticated JSON returns
   `400`. For Discord, a 64 KiB body cap runs before signature verification:
   an oversized declared `Content-Length` is rejected immediately, and a
   streaming byte-limited reader cancels the stream when a missing or lying
   header would otherwise exceed the cap. Both return a fixed `413` JSON body.
3. Telegram parses slash commands into positional arguments. Discord extracts
   named options into the same argument order. A non-command Telegram message
   gets a short `/help` note; an unknown command gets safe usage.
4. The shared core validates every user-controlled value before the first
   request. Addresses use the base58 32–44 character rule, the search query is
   limited to 64 characters after control-character normalisation, and board,
   network, timeframe, and SOL amount use explicit whitelists or range checks.
5. Pool resolution calls `/api/solana/pool?pool=<address>` first. Only a `404`
   triggers one retry with `/api/solana/pool?mint=<address>`. Other failures
   stop immediately. The resolved pool is checked against the lookup address.
6. The API client constructs a URL from the validated origin and fixed path,
   coalesces an identical in-flight request, returns a live cached value when
   present, or performs one `GET` with `redirect: "error"` and an aborting 8
   second timeout. A `404` becomes a friendly not-found reply. Any `400`, `5xx`,
   timeout, network failure, redirected fetch, or unreadable payload becomes one
   generic unavailable reply.
7. The command core formats API values through bounded readers and formatters,
   labels the response as research rather than advice, and attaches a link.
   The platform renderer escapes dynamic text, bounds content, and produces
   Telegram HTML or a Discord embed.

For Discord application commands, the Worker acknowledges with `{ "type": 5 }`
immediately. Command work runs in `ctx.waitUntil` under an 18 second default
budget. Rendering and the single follow-up delivery then get at most an 8 second
timeout, so the default worst case is 26 seconds, below Cloudflare's 30 second
`waitUntil` limit. If the budget expires, the adapter logs the fixed event
`discord_command_timeout` and sends one generic unavailable embed. Only the
budget race winner reaches the follow-up path, so late command completion or
failure cannot send a second follow-up. If the follow-up delivery itself fails,
the adapter logs `discord_followup_failed` once and does not retry it.

### pleb.trade endpoints

All requests are `GET` with `Accept: application/json`. No request carries a
wallet, user identifier, bot token, or credential.

| Command                          | Endpoint                                                  |
| -------------------------------- | --------------------------------------------------------- |
| `/markets pump`                  | `/api/pump/radar`                                         |
| `/markets jupiter`               | `/api/jupiter/tokens`                                     |
| `/markets perps`                 | `/api/hyperliquid/markets`                                |
| `/markets evm [network]`         | `/api/evm/pools?network=<network>`                        |
| `/markets collectibles`          | `/api/collectorcrypt/market?sort=price`                   |
| `/token`, `/terminal` resolution | `/api/solana/pool?pool=<addr>` then `?mint=<addr>` on 404 |
| `/search`                        | `/api/jupiter/tokens?q=<encoded query>`                   |
| `/flow`                          | `/api/pump/flow?pool=<pool>&tf=<timeframe>`               |
| `/indicators`                    | `/api/pump/indicators?pool=<pool>&tf=<timeframe>`         |
| `/quote`                         | `/api/pump/quote?pool=<pool>&amountSol=<amount>`          |
| `/sentiment`                     | `/api/sentiment/fear-greed`                               |

The public API was behind a release-soon page when this contract was written.
The readers therefore accept the documented normalized shapes defensively, map
missing optional values to `n/a` (or `Unavailable` where the distinction
matters), and return a generic unavailable result when the top-level shape is
unusable. The reader is intentionally narrow: it does not copy the upstream
service's parser or write paths.

Jupiter's quote `priceImpactPct` is a decimal ratio. `parseQuote` multiplies it
by 100 at the contract boundary and stores percentage points in `QuoteRead`;
if the ratio is missing or the percentage result is non-finite, the field is
`null` and the quote formatter shows `Unavailable`. This prevents understating
price impact by two orders of magnitude.

## Presentation contract

`BotReply` is the shared model: a title, optional summary, at most eight fields
with optional field links, optional footer, optional URL, and optional accent
colour. Each platform renderer re-normalises dynamic strings, collapses
horizontal whitespace, removes control characters, and enforces a maximum
length.

Telegram HTML escapes `&`, `<`, `>`, quotes, and apostrophes. It includes a
plain-text-safe link for the reply URL and optional field links. The final HTML
string is bounded to 4096 characters without cutting through an entity or tag.
The outbound Bot API payload sets `parse_mode: "HTML"` and disables link
preview.

Discord embeds escape Markdown metacharacters in all dynamic text. Titles are
limited to 256 characters, descriptions to 4096, field names to 256, field
values to 1024, and at most 8 fields are used. The renderer budgets the total
embed length to Discord's 6000-character limit. Follow-up payloads set
`allowed_mentions: { "parse": [] }`.

Quote price impact is rendered from the normalized percentage value described
above. A decimal raw ratio of `0.0001283759` therefore displays as `0.0128%`.

Every normal command reply carries a public pleb.trade link. Market replies
deep-link the matching board: `/pump`, `/jupiter`, `/hyperliquid`,
`/evm?network=<network>`, or `/collectorcrypt`. Pool-specific replies link to
`/terminal?pool=<pool>`. Search result fields link to
`/terminal?mint=<mint>`. A flow and indicator reply describe the underlying
output as a deterministic rule-based read. A quote makes clear it is
indicative only and there is no order, signing, or execution path.

## Security and failure behaviour

| Condition                                                                              | Worker behaviour                                                                          |
| -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Telegram token or webhook secret missing; Discord public key or application id missing | `503` fixed JSON, no outbound request                                                     |
| Telegram secret header missing or unequal                                              | `401` fixed JSON                                                                          |
| Discord signature missing, malformed, or invalid                                       | `401` fixed JSON                                                                          |
| Discord body larger than 64 KiB, by Content-Length or actual bytes                     | `413` fixed JSON; stream cancelled before authentication or JSON parsing                  |
| Authenticated body is not valid JSON                                                   | `400` fixed JSON                                                                          |
| Discord PING (`type: 1`) with a valid signature                                        | `200` with `{ "type": 1 }`                                                                |
| Discord application command (`type: 2`)                                                | Immediate `200` `{ "type": 5 }`; follow-up in `ctx.waitUntil`                             |
| Discord component or unsupported interaction                                           | Safe ephemeral `type: 4` message                                                          |
| Unknown Discord command                                                                | Deferred acknowledgement, then safe usage embed                                           |
| Non-command Telegram text                                                              | Brief note to use `/help`, delivered as a normal message                                  |
| Telegram Bot API send failure                                                          | Non-2xx (`502`), fixed body, retry-friendly; no token or upstream body echoed             |
| Discord deferred command work exceeds the 18 second budget                             | `discord_command_timeout` fixed log; one generic unavailable embed; no late second send   |
| Discord follow-up delivery failure                                                     | Single `discord_followup_failed` fixed log; no retry; no token/body logging               |
| Invalid address, query, board, network, timeframe, or amount                           | Usage reply; no API request                                                               |
| pleb.trade `404`                                                                       | Friendly not-found reply; only pool resolution retries by mint                            |
| pleb.trade `400`, `5xx`, timeout, network error, or malformed payload                  | Generic unavailable reply; no upstream body, stack, URL secret, or exception text exposed |
| Unexpected adapter failure                                                             | Safe generic reply where the platform still permits a response                            |

Secrets never enter responses or log messages. Log events are fixed strings
only. Telegram's secret comparison is constant-time over equal-length text.
Discord verification uses Web Crypto Ed25519 with the hex-decoded public key
over `timestamp + rawBody`, requiring a 64-byte signature and 32-byte key.
Discord reads a 64 KiB maximum request body before verification, using both an
early `Content-Length` check and a streaming byte counter that cancels the
stream on overflow. Telegram and Discord outbound calls also use abortable
timeouts.

There are no `POST` calls to pleb.trade, no wallet code, no signing dependencies,
no user-controlled base URL, and no redirect-following API GETs. Discord
interaction tokens and application ids are validated as URL path segments
before a follow-up URL is built. The Discord follow-up URL is assembled from
the configured application id, not from an arbitrary URL in the payload.

## Deployment and configuration

The Worker is a Hono application with default export in
[`src/worker.ts`](../../src/worker.ts). Wrangler configuration is in
[`wrangler.toml`](../../wrangler.toml): worker name `plebtrade-bot`, main
`src/worker.ts`, compatibility date `2026-12-19`, `workers_dev = true`,
observability enabled, and the non-secret `PLEBTRADE_ORIGIN` variable set to
`https://pleb.trade`. The Worker also has the custom-domain route
`bot.pleb.trade/*` on the `pleb.trade` zone, configured as
`routes = [{ pattern = "bot.pleb.trade/*", zone_name = "pleb.trade" }]`, while
`workers_dev = true` keeps the Workers.dev hostname.

As of deployment on 2026-12-19, the Worker is live at
`https://bot.pleb.trade/` and `https://bot.pleb.trade/health` returned `200`.
The four runtime bot secrets are not configured yet, so the Telegram and
Discord webhook routes deliberately return `503` until an operator sets
`TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `DISCORD_PUBLIC_KEY`, and
`DISCORD_APPLICATION_ID` and runs both setup scripts. Live chat-channel
delivery is not verified.

Runtime secrets are `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`,
`DISCORD_PUBLIC_KEY`, and `DISCORD_APPLICATION_ID`. Setup-only values are
`DISCORD_BOT_TOKEN` and `BOT_PUBLIC_URL`. No secret is committed.
`scripts/set-telegram-webhook.ts` validates its inputs, calls `setWebhook` and
`setMyCommands`, and does not print the bot token. The Discord registration
script PUTs the global command definitions and never prints its token. Both
setup scripts read exported process environment variables; they do not load
`.dev.vars` automatically.

## Acceptance criteria

- `GET /` returns a small public service card linking docs, source, and health;
  `GET /health` returns exactly `{ "ok": true, "service": "plebtrade-bot" }`.
- Both channel routes fail closed when their required config is absent and
  reject invalid authentication with `401`.
- A valid Telegram command reaches the Bot API with `parse_mode: "HTML"`,
  previews disabled, and safe content; send failure returns non-2xx.
- A valid Discord PING returns PING; a valid application command returns a
  deferred response first and schedules an embed follow-up with mentions
  disabled. Oversized bodies return `413`; timed-out deferred work produces one
  safe follow-up; malformed payloads and unsupported interaction types do not
  crash.
- Every supported command has a happy-path test using mocked pleb.trade data.
- Pool resolution tries `pool` first and retries `mint` only on `404`.
- Invalid user inputs cause no network request. API 400/5xx responses never
  leak upstream bodies.
- API GETs set `redirect: "error"`; blocked redirects map to unavailable.
- Quote price impact is converted from Jupiter's decimal ratio to percentage
  points, and non-finite conversions display as unavailable.
- Cache hit, TTL expiry, bound eviction, in-flight coalescing, and hard timeout
  have direct tests.
- Telegram escaping, Discord Markdown escaping, field count, per-field, and
  total-size limits are covered.
- `npm ci` and `npm run verify` pass on Node 22 with no live credentials.
- Public repository hygiene checks find no secrets, personal paths, private
  infrastructure details, or live tokens.

## Test plan

The suite is Vitest with mocked `fetch` and no network. Seams are public:
command parsing, the command executor, the pleb.trade client, the two webhook
handlers, the Worker fetch handler, and setup-script entry points.

- [`test/validation.test.ts`](../../test/validation.test.ts): address length and
  alphabet, query normalisation, whitelists, and SOL amount boundaries.
- [`test/parsing.test.ts`](../../test/parsing.test.ts): Telegram text parsing
  and Discord named-option mapping.
- [`test/rendering.test.ts`](../../test/rendering.test.ts): HTML/Markdown
  escaping, link safety, field caps, and 4096/6000 character limits.
- [`test/plebtrade.test.ts`](../../test/plebtrade.test.ts): defensive readers,
  origin validation, pool lookup fallback, cache, coalescing, timeout, and
  error mapping. [`test/plebtrade-contract.test.ts`](../../test/plebtrade-contract.test.ts)
  covers quote percentage normalization and redirect rejection.
- [`test/commands.test.ts`](../../test/commands.test.ts) and
  [`test/commands-analytics.test.ts`](../../test/commands-analytics.test.ts):
  all command happy paths plus usage, not-found, unavailable, and evidence
  bounding.
- [`test/telegram.test.ts`](../../test/telegram.test.ts): webhook auth, malformed
  bodies, reply delivery, plain-text guidance, and send failure.
- [`test/discord.test.ts`](../../test/discord.test.ts): Ed25519 verify/reject,
  PING, deferred follow-up, unknown commands, safe failures, and components.
  [`test/discord-hardening.test.ts`](../../test/discord-hardening.test.ts) covers
  the 64 KiB body cap, stream cancellation, and the deferred-work budget.
- [`test/worker.test.ts`](../../test/worker.test.ts): service card, health,
  404, and fail-closed routes.
- [`test/scripts.test.ts`](../../test/scripts.test.ts): setup config validation
  and outbound setup calls without token logging.

## Known limits and follow-up

- The Worker is deployed as of 2026-12-19, but Telegram and Discord credentials
  remain unconfigured. Live webhook registration, real signatures, live chat
  delivery, real API responses, and uptime/rate-limit behaviour remain
  deployment checks.
- Cache state is per Worker isolate. It is deliberately best-effort, not a
  global rate limiter.
- No alerting, subscriptions, history, or persistence is in scope. A future
  change that adds any order or signing capability must start a new security
  review rather than extend this read path silently.
- The API contract may change while pleb.trade is behind its release-soon
  page. Recheck the public `/llms.txt` and endpoint shapes after launch and
  update the narrow readers and fixtures together.
