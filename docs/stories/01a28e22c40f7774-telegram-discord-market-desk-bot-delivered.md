---
date: 2026-12-19
type: success
status: validated
related_specs:
  - ../specs/01a28e22c40f7774-telegram-discord-market-desk-bot.md
evidence_links:
  - ../specs/01a28e22c40f7774-telegram-discord-market-desk-bot.md
  - ../../test/commands.test.ts
  - ../../test/commands-analytics.test.ts
  - ../../test/plebtrade.test.ts
  - ../../test/telegram.test.ts
  - ../../test/discord.test.ts
  - ../../README.md
---

# Telegram and Discord market desk bot delivered

## Context

The repository started empty. The task was to create a public, read-only
pleb.trade market research bot that runs as one Cloudflare Worker and serves
Telegram webhooks and Discord application-command interactions from a shared
command set. The local environment had no live bot credentials and the public
pleb.trade site was behind its release-soon page, so delivery had to be
verifiable without external calls.

## Bet

If both channels are thin adapters over one validated command core, a shared
`BotReply` model, and a fixed-origin read-only data client, then behavior and
safety rules stay consistent while authentication, escaping, and delivery stay
owned by the adapter that understands each platform.

## What was built

- One Hono Worker with `/`, `/health`, `/telegram/webhook`, and
  `/discord/interactions`; see the [Worker](../../src/worker.ts).
- Telegram adapter with fail-closed configuration, constant-time secret-token
  comparison, HTML rendering, disabled previews, safe errors, and a non-2xx
  response when Telegram delivery fails.
- Discord adapter with a 64 KiB bounded body read before Web Crypto Ed25519
  verification, PING handling, deferred type-5 responses, an 18 second command
  budget plus an 8 second delivery timeout, bounded embed follow-ups, disabled
  mentions, safe component fallback, and no runtime bot token.
- Shared commands for help/start, five market boards, token lookup, search,
  flow, indicators, indicative quote, sentiment, and terminal lookup. Jupiter's
  decimal quote price-impact ratio is normalised to percentage points at the
  parse boundary.
- Defensive readers for all documented API shapes, a fixed-origin GET client
  with `redirect: "error"`, an 8 second timeout, a 25 second bounded TTL cache,
  in-flight coalescing, and pool-then-mint fallback only on a 404.
- Telegram HTML and Discord Markdown renderers with escaping, field limits, and
  4096/6000 character budgets.
- Executable Telegram and Discord setup scripts with validated environment
  configuration, token-safe failure messages, and documentation links.
- Public custom-domain route `bot.pleb.trade/*` on the `pleb.trade` zone, with
  `workers_dev = true` retained.
- CI, public-repository docs, the source-available license, a warning-free
  PlantUML SVG, and a Vitest suite using mocked fetch and generated test-only
  Ed25519 keys.

## What worked

1. **Authentication before parsing.** Both routes reject invalid requests before
   application JSON is trusted. Telegram checks its configured secret; Discord
   first bounds and cancels oversized streams at 64 KiB, then verifies
   `timestamp + rawBody` with Ed25519, and only then parses the body. Tests
   cover auth-before-JSON ordering, declared and streaming body limits, and
   cancellation without any API or follow-up fetch.
2. **A shared reply model with platform-owned renderers.** Command code formats
   domain data without HTML or Markdown. Renderers then escape every dynamic
   string, reject unsafe links, clip fields, and enforce total budgets. Oversize
   tests produced valid-length Telegram HTML with balanced tags and Discord
   embeds under 6000 characters.
3. **A narrow read-only client.** The client always builds a fixed `/api/...`
   path from a validated origin and rejects redirects. The same seam makes
   origin rejection, GET-only and `redirect: "error"` behavior, cache expiry and
   eviction, coalescing, timeouts, malformed JSON, upstream failures, lookup
   fallback, and Jupiter ratio-to-percent normalization directly testable.
4. **Deferred Discord work kept off the acknowledgement path.** The handler
   returns `{ "type": 5 }` and schedules command work in `ctx.waitUntil` under
   an 18 second budget. Only the budget race winner can send a follow-up, and
   the follow-up delivery has an 8 second timeout, keeping the default total at
   26 seconds inside Cloudflare's 30 second limit. A deterministic fake-timer
   test proves an immediate acknowledgement, one safe timeout embed, and no
   second follow-up after the late API result arrives.
5. **Inputs are validated before the first request.** Address, query, board,
   network, timeframe, and amount checks return shared usage replies without
   calling fetch. The resolution fallback is the only intentional extra request
   and happens only for a 404.

## Evidence

The committed verification path is `npm ci` followed by `npm run verify`.
The delivery verification was run locally with Node 22.24.0:

- `npm ci` completed with a lockfile-backed install of 233 packages.
- `npm run format:check` reported all matched files use Prettier style.
- `npm run lint` completed with zero warnings.
- `npm run typecheck` completed with no diagnostics.
- `npm test` reported 12 passing test files and 130 passing tests.
- `npm run build` typechecked and ran Wrangler 4.176.0
  `deploy --dry-run --outdir dist`; the bundle was 136.18 KiB (33.56 KiB gzip)
  with only the configured `PLEBTRADE_ORIGIN` binding.
- The documentation checker reported `OK: docs valid with 0 warning(s)`.
- The public hygiene scan found no local user-home paths, private network
  addresses, or credential-like prefixes. `.env.example` is tracked-eligible,
  while `.dev.vars`, `.env`, `dist/`, and `.wrangler/` are ignored.
- The diagram was rendered with PlantUML and scanned clean for
  `FFFFCC`, `Please use`, and `This syntax is deprecated`.
- The setup scripts with missing environment values exited 1 with fixed,
  token-free messages pointing to the README anchors.
- A local `wrangler dev --local` smoke check returned `200` for `/health` and
  `/`, the fixed `404` JSON for an unknown route, and the fixed `503`
  `telegram_not_configured` body for a POST to the unconfigured Telegram
  webhook.
- Deployment evidence (2026-12-19): the Worker is live at
  `https://bot.pleb.trade/` and `https://bot.pleb.trade/health` returned `200`
  for service `plebtrade-bot`. Telegram and Discord credentials are not
  configured yet, so `/telegram/webhook` and `/discord/interactions` returned
  `503`; live chat-channel delivery remains pending operator setup of the four
  runtime secrets and both setup scripts.

The detailed scenarios live in:

- [Command tests](../../test/commands.test.ts) and
  [analytics command tests](../../test/commands-analytics.test.ts) for all
  commands, usage, not-found, nullable quote fields, bounded evidence, and
  unavailable handling, including the normalized percentage quote impact.
- [Data client tests](../../test/plebtrade.test.ts) for defensive readers,
  origin validation, lookup fallback, cache TTL and eviction, in-flight
  coalescing, timeout, and sanitized upstream errors; and
  [contract tests](../../test/plebtrade-contract.test.ts) for percentage
  normalization and redirect rejection.
- [Telegram tests](../../test/telegram.test.ts) and
  [Discord tests](../../test/discord.test.ts) for authentication, PING,
  deferred follow-ups, escaping, component fallback, unknown commands, and
  delivery failure. [Discord hardening tests](../../test/discord-hardening.test.ts)
  cover the 64 KiB limit, stream cancellation, and deferred-work budget.
- [Rendering tests](../../test/rendering.test.ts) for HTML/Markdown escaping,
  unsafe links, field limits, and size budgets.
- [CI workflow](../../.github/workflows/ci.yml) and the
  [delivery specification](../specs/01a28e22c40f7774-telegram-discord-market-desk-bot.md).

## Reusable pattern

Use this shape when one read-only service must serve several chat platforms:

1. Separate transport authentication from application parsing.
2. Normalize platform input into one small command request and validate it
   before any dependency is called.
3. Return a platform-neutral reply model; let each renderer own its escaping
   and hard limits.
4. Keep outbound URL construction, timeouts, caching, and response-shape
   reading in one dependency that accepts an injected fetch.
5. Test through public seams with generated test keys and routed mock responses;
   never make credential-dependent tests the only evidence.
6. Put the CLI and optional setup credentials outside the Worker runtime.

## Limits

- The Worker is deployed, but Telegram and Discord credentials remain
  unconfigured. Real webhook registration, real platform signatures, live chat
  delivery, rate limiting, and live API responses were not exercised here.
- pleb.trade was behind its release-soon page. The endpoint shapes came from
  the documented contract and were encoded as defensive readers; recheck them
  when the live public API opens.
- The TTL cache is per Worker isolate and best-effort. It is not a global rate
  limiter or a durable store.
- No wallets, signing, trading, alerts, persistence, or write APIs were added;
  those remain explicit non-goals.

## Follow-up check

After the public API and credentials are available, run a staged smoke test:
deploy the Worker, set the four runtime secrets, register the Telegram webhook
and Discord commands with the setup scripts, then exercise `/help`, one board,
one pool lookup, and one quote in each channel. Confirm that the live JSON
shapes still match the narrow readers. Keep `npm run verify` green on Node 22
and re-audit logs/responses for secrets, upstream bodies, personal paths, and
stale live-verification claims before publishing.
