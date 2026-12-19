# pleb.trade Bot

[![CI](https://github.com/MaikersHQ/plebtrade-bot/actions/workflows/ci.yml/badge.svg)](https://github.com/MaikersHQ/plebtrade-bot/actions/workflows/ci.yml)
[![Node](https://img.shields.io/badge/node-%3E%3D22.19-339933)](https://nodejs.org/)
[![License](https://img.shields.io/badge/license-source--available-475569)](./LICENSE)

pleb.trade Bot is a public, read-only market research desk for Telegram and
Discord. One Cloudflare Worker serves both webhooks, shares one command core,
and reads only same-origin pleb.trade `GET` endpoints. It has no wallet, order,
signing, or trade-execution path.

Data research only. Nothing this bot returns is financial or investment advice.

## Live service

The Worker is deployed at [https://bot.pleb.trade/](https://bot.pleb.trade/),
with health at
[https://bot.pleb.trade/health](https://bot.pleb.trade/health). Telegram and
Discord bot credentials are not configured yet, so both webhook routes
deliberately return `503` until an operator sets the four runtime secrets
(`TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `DISCORD_PUBLIC_KEY`, and
`DISCORD_APPLICATION_ID`) and runs the
[Telegram](#telegram-webhook) and [Discord](#discord-commands) setup scripts.
Live chat-channel delivery is not verified yet.

## Features

- Shared commands for Telegram slash commands and Discord application commands.
- Read-only pleb.trade data: Pump radar, Jupiter tokens, Hyperliquid perps,
  EVM pools, CollectorCrypt, pool statistics, token search, flow reads,
  technical indicators, indicative quotes, Fear & Greed, and terminal links.
- Fixed-origin `GET` requests with strict input validation and an 8 second
  timeout.
- Bounded, per-isolate 25 second TTL cache with in-flight request coalescing.
- Fail-closed webhook authentication: constant-time Telegram secret comparison
  and Web Crypto Ed25519 verification for Discord.
- Platform-specific escape and size-limit enforcement before delivery.
- Discord deferred acknowledgements with follow-up webhook embeds and disabled
  mentions.
- Local execution and tests without credentials or external network access.

## Commands

Telegram accepts slash commands; `/start` is an alias for `/help`. Discord
exposes the same commands as global application commands. Telegram messages
that are not commands receive a short note to use `/help`.

| Command           | Arguments                                                                           | Result                                                                         |
| ----------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `/help`, `/start` | none                                                                                | Overview, command list, and disclaimer                                         |
| `/markets`        | optional `pump`, `jupiter`, `perps`, `evm`, or `collectibles`; optional EVM network | Top 5 rows from the selected board                                             |
| `/token`          | Solana mint or pool address                                                         | Resolved pool price, 24h change, volume, liquidity, FDV, 1h buy share, and DEX |
| `/search`         | query, 1–64 characters                                                              | Top 5 Jupiter token matches with mints and terminal links                      |
| `/flow`           | pool or mint; optional timeframe                                                    | Deterministic rule-based flow read                                             |
| `/indicators`     | pool or mint; optional timeframe                                                    | Summary, counts, and all eight technical indicator rows                        |
| `/quote`          | pool or mint; amount in SOL                                                         | Indicative quote for 0.01–1000 SOL                                             |
| `/sentiment`      | none                                                                                | Broad-market Crypto Fear & Greed                                               |
| `/terminal`       | mint or pool address                                                                | Resolved pool name, address, and terminal URL                                  |

Defaults and valid values:

- Market board: `pump` by default.
- EVM network: `base`, `eth`, `arbitrum`, or `optimism`; defaults to `base` and
  is valid only for the EVM board.
- Timeframe for `/flow` and `/indicators`: `5m`, `15m`, `1h`, or `4h`;
  defaults to `5m`.
- Quote amount: a finite numeric value from `0.01` through `1000` SOL. The
  displayed quote is indicative only; no order, signing, or execution path
  exists.
- Jupiter returns quote price impact as a decimal ratio. The data client
  normalises it to percentage points at the contract boundary (`ratio * 100`)
  and reports `Unavailable` when the result is non-finite.

Each board reply links to its public board: `/pump`, `/jupiter`,
`/hyperliquid`, `/evm?network=<network>`, or `/collectorcrypt`. Pool-specific
replies link to `/terminal?pool=<poolAddress>`. Search result fields link to
`/terminal?mint=<mint>`.

The public API contract is documented by pleb.trade at
[https://pleb.trade/llms.txt](https://pleb.trade/llms.txt). The site was behind
its release-soon page when this repository was built. Until the public JSON
endpoints are live, the bot returns a generic unavailable reply instead of
leaking a page, stack trace, or upstream body. Use `PLEBTRADE_ORIGIN` only for a
compatible `http` or `https` origin deployment.

## Safety boundary

- No wallet connection, custody, private keys, signing, transaction
  construction, swap preparation, order placement, or trade execution.
- No alerting, subscriptions, background posting, scheduler, or Telegram/Discord
  Gateway process.
- No user-supplied base URL. Requests go only to the configured origin and fixed
  `/api/...` paths, and redirects are rejected with `redirect: "error"`.
- No upstream HTML, stack trace, error body, or secret is returned to chat.
- Discord request bodies are capped at 64 KiB before signature verification.
  Declared and streamed overflow both return a fixed `413` response.
- API strings are untrusted data. Telegram receives escaped HTML; Discord
  receives Markdown-escaped embed text. Rendering has hard message limits.
- Inputs are validated before the first outbound request. Pool resolution tries
  `pool` first and retries `mint` only after a `404`.
- The Worker never needs `DISCORD_BOT_TOKEN`. That token is used only by the
  local command-registration script.

## Architecture

```text
Telegram webhook ─┐
                  ├─ channel adapter ─ shared command core ─ pleb.trade API client
Discord webhook ──┘                         │                        │
                                             └─ BotReply renderers   └─ bounded TTL cache
```

`src/worker.ts` is the single Hono Worker. The channel adapters authenticate
and parse platform input, then call the shared command core. The core validates
arguments, resolves a pool when required, reads normalized data through the
pleb.trade client, and returns a shared `BotReply`. Telegram and Discord
renderers own escaping and size limits.

The full contract, failure matrix, and PlantUML diagram are in the
[market desk specification](./docs/specs/01a28e22c40f7774-telegram-discord-market-desk-bot.md).
For a file-by-file map, start at [docs/index.md](./docs/index.md).

## Quick start

Requirements: Node.js 22.19 or newer and npm.

```bash
npm ci
cp .env.example .dev.vars
npm run dev
```

Edit `.dev.vars` with local values. `wrangler dev` loads that file. The
service card is at `http://localhost:8787/`; health is at `/health`. Without
webhook credentials those routes still work, while the webhook routes fail
closed with `503`.

Run the test suite without credentials or external network access:

```bash
npm test
```

## Configuration

| Name                      | Used by                           | Notes                                                                                                                               |
| ------------------------- | --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `PLEBTRADE_ORIGIN`        | Worker variable                   | Optional override; default `https://pleb.trade`. Must be an `http` or `https` origin with no path, query, fragment, or credentials. |
| `TELEGRAM_BOT_TOKEN`      | Telegram adapter and setup script | BotFather token. Store as a Wrangler secret at runtime.                                                                             |
| `TELEGRAM_WEBHOOK_SECRET` | Telegram adapter and setup script | Random 1–256 character value using letters, digits, `_`, or `-`. Sent by Telegram in the secret-token header.                       |
| `DISCORD_PUBLIC_KEY`      | Discord adapter                   | Hex Ed25519 public key from the Discord Developer Portal. Store as a Wrangler secret.                                               |
| `DISCORD_APPLICATION_ID`  | Discord adapter and setup script  | Discord application id. Store with `wrangler secret put`.                                                                           |
| `DISCORD_BOT_TOKEN`       | Discord setup script only         | Never deployed or read by the Worker. Do not add it as a Worker secret.                                                             |
| `BOT_PUBLIC_URL`          | Telegram setup script only        | Public HTTPS origin of the deployed Worker, without a path, query, or credentials.                                                  |

The non-secret default is already set in `wrangler.toml`:

```toml
[vars]
PLEBTRADE_ORIGIN = "https://pleb.trade"
```

Set the runtime secrets after authentication with Wrangler:

```bash
npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler secret put TELEGRAM_WEBHOOK_SECRET
npx wrangler secret put DISCORD_PUBLIC_KEY
npx wrangler secret put DISCORD_APPLICATION_ID
```

Never commit `.dev.vars`, `.env`, real tokens, or signing material. The
placeholder file [.env.example](./.env.example) is tracked; `.dev.vars` and
other environment files are ignored.

## Telegram webhook

Create the bot with BotFather, deploy the Worker, and choose a strong random
webhook secret. The Worker secret and the setup script value must match.

```bash
export TELEGRAM_BOT_TOKEN="<botfather-token>"
export TELEGRAM_WEBHOOK_SECRET="<random-webhook-secret>"
export BOT_PUBLIC_URL="https://bot.pleb.trade"
npm run setup:telegram
```

`scripts/set-telegram-webhook.ts` validates all three variables, calls
Telegram's `setWebhook` with `https://<origin>/telegram/webhook` and
`allowed_updates: ["message"]`, then calls `setMyCommands`. It registers
`/start`, `/help`, `/markets`, `/token`, `/search`, `/flow`, `/indicators`,
`/quote`, `/sentiment`, and `/terminal`. The script never prints the bot token
or webhook secret. Rotate the secret by changing it in the Worker and rerunning
the script. Setup scripts read exported process environment variables; they do
not load `.dev.vars` automatically.

The Worker route is `POST /telegram/webhook`. It returns `503` when the token or
secret is missing, `401` for an invalid secret-token header, `400` for malformed
authenticated JSON, and `502` if Telegram rejects the outgoing message so the
platform can retry.

## Discord commands

In the Discord Developer Portal, copy the application id, public key, and bot
token. Store only the application id and public key in the Worker. Set the
Interactions Endpoint URL to `https://bot.pleb.trade/discord/interactions` and
register the global commands:

```bash
export DISCORD_BOT_TOKEN="<developer-portal-bot-token>"
export DISCORD_APPLICATION_ID="<application-id>"
npm run setup:discord
```

The setup script sends one `PUT` to
`https://discord.com/api/v10/applications/<application-id>/commands`. It never
prints the bot token. The Worker route verifies every signed interaction,
answers a valid `PING` with `{ "type": 1 }`, returns `{ "type": 5 }` immediately
for application commands, and uses `ctx.waitUntil` to post one follow-up embed
to the interaction webhook. Follow-ups set `allowed_mentions.parse` to an empty
array. Component and unsupported interactions receive a safe ephemeral message.

Discord request bodies are limited to 64 KiB before signature verification or
JSON parsing. A `Content-Length` check rejects a declared oversized body early,
and a streaming byte counter enforces the same cap when the header is missing or
lies; both paths cancel the stream and return a fixed `413` JSON response.
Deferred command work is bounded to an 18 second budget plus an 8 second
follow-up delivery timeout, staying within Cloudflare's 30 second `waitUntil`
limit. A command timeout logs `discord_command_timeout` and sends exactly one
generic unavailable embed; late work cannot send another follow-up.

No Discord Gateway connection or always-on bot process is required, and the
Discord bot token is not a runtime secret.

## Testing and verification

```bash
npm run format:check
npm run lint
npm run typecheck
npm test
npm run build
npm run verify
```

`npm run verify` runs formatting, typed ESLint, strict TypeScript, all Vitest
tests, and the Worker dry-run bundle. `npm run build` typechecks and runs
`wrangler deploy --dry-run --outdir dist`, which exercises the Worker bundle
without publishing it.

Tests use mocked `fetch` and generated test-only Ed25519 keys. They cover
Telegram and Discord parsing, rendering limits, all commands, validation,
defensive API readers, pool fallback, cache and timeout behavior, webhook
authentication, deferred Discord follow-ups, setup scripts, and service routes.
No live credentials or external API calls are used.

CI in [.github/workflows/ci.yml](./.github/workflows/ci.yml) runs `npm ci` and
`npm run verify` on Node 22 with `contents: read` permission.

## Deploy

```bash
npm ci
npm run verify
npx wrangler deploy
```

The Worker is named `plebtrade-bot`. It serves the custom-domain route
`bot.pleb.trade/*` on the `pleb.trade` zone, keeps `workers_dev = true`, and has
observability enabled in [wrangler.toml](./wrangler.toml). Wrangler 4.176.0 is
pinned. In a fork or separate deployment, use your own public Worker origin in
the setup examples. After the first deploy, set the runtime secrets and run the
Telegram and Discord setup steps above. Only deploy to a production destination
when that action has been explicitly authorised.

## Project layout

```text
src/
  worker.ts                    Hono routes, service card, health
  channels/
    telegram.ts                Telegram auth, update parsing, sendMessage
    discord.ts                 Ed25519 verification, PING, deferred follow-ups
  core/
    commands.ts                Shared dispatch
    markets.ts                 Market board commands
    inspect.ts                 Token, search, terminal commands
    analytics.ts               Flow, indicators, quote, sentiment
    plebtrade.ts               Fixed-origin GET client and cache
    contracts.ts               Defensive market readers
    analysis-contracts.ts      Defensive flow and indicator readers
    format.ts                  Escaping and number formatting
    render-telegram.ts         Telegram HTML renderer
    render-discord.ts          Discord embed renderer
    model.ts                   Shared BotReply model
scripts/                       Telegram and Discord setup scripts
test/                          Vitest suite with mocked fetch
docs/                          Spec, diagram, story, and browsing index
```

## Security

Please report vulnerabilities privately through GitHub Security Advisories. Do
not open a public issue containing a token, secret, or exploit detail. See
[SECURITY.md](./SECURITY.md) for the reporting guidance and security boundary.

## License

[All Rights Reserved (Source-Available)](./LICENSE). This is not an MIT or
open-source license.
