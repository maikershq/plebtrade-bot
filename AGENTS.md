# Agent Guide

This repository contains a public, read-only market research bot for Telegram
and Discord. Start with [docs/index.md](./docs/index.md) and the
[market desk specification](./docs/specs/01a28e22c40f7774-telegram-discord-market-desk-bot.md)
before changing behavior.

## Non-negotiable product rules

- Stay read-only. Do not add wallet connections, custody, private keys, key
  handling, signing, transaction building, swap preparation, order placement,
  trade execution, or transaction submission.
- Do not add alerts, background posting, subscriptions, scheduled messages, a
  Telegram/Discord Gateway loop, or an always-on chat process.
- Never promise returns or present output as personalised financial advice.
  Label every reply as data research, not advice.
- Use only fixed-origin `GET` requests to the public pleb.trade API. Never
  accept a user-controlled base URL. Keep the 8 second fetch timeout, bounded
  cache, `redirect: "error"`, address/query/timeframe/board/network/amount
  validation, and `pool`-then-`mint` fallback after a `404` only.
- Treat all API strings as untrusted input. Escape for the destination platform
  and enforce size limits before rendering. Never return upstream bodies,
  stacks, tokens, or configuration to users.
- Keep the Discord request body cap (64 KiB) before signature verification and
  the deferred-work budget (18 seconds plus an 8 second delivery timeout) within
  Cloudflare's 30 second `waitUntil` limit. A timeout or late completion may
  produce only one safe follow-up.
- Normalize Jupiter's decimal quote price-impact ratio to percentage points at
  the contract boundary; do not format the raw ratio directly as percent.
- Never log bot tokens, webhook secrets, interaction tokens, signatures, or
  raw upstream error bodies. Use fixed log events.
- Keep `DISCORD_BOT_TOKEN` and `BOT_PUBLIC_URL` setup-only. The runtime Discord
  flow uses the public key, application id, and interaction token, not a bot
  token.

## Public repository hygiene

- Never commit secrets, real credentials, local `.env` or `.dev.vars` files,
  private keys, tunnel ids, internal hostnames, non-public server addresses,
  local absolute user-home paths, or internal strategy material.
- Reference only public pleb.trade and public GitHub URLs.
- Keep the source-available [LICENSE](./LICENSE); do not relicense this project
  as MIT or another open-source license.
- Before proposing a public commit, scan the working tree and history. Do not
  copy content from sibling repositories or private workspaces.

## Development commands

Node.js 22.19 or newer is required. Install with `npm ci`.

| Command                                   | Use                                                       |
| ----------------------------------------- | --------------------------------------------------------- |
| `npm run dev`                             | Local Wrangler development                                |
| `npm test`                                | Vitest suite with mocked fetch; no network or credentials |
| `npm run typecheck`                       | Strict TypeScript                                         |
| `npm run lint`                            | Typed ESLint with zero warnings allowed                   |
| `npm run format` / `npm run format:check` | Prettier                                                  |
| `npm run build`                           | Typecheck and Wrangler dry-run bundle into `dist/`        |
| `npm run verify`                          | Format, lint, types, tests, then bundle dry-run           |
| `npm run setup:telegram`                  | Validate env, set webhook and bot commands                |
| `npm run setup:discord`                   | Validate env, PUT global application commands             |

Before committing, run `npm run verify`, update tests for any behavior change,
and keep source files under 420 lines. Use mocked fetch in tests; never require
live credentials. Specs come before behavior changes, and user-facing changes
need an evidence-backed story plus README/docs updates.

## Git and deployment

- Local identity: `Soona <code@chainsona.dev>`, signing key
  `460A47CDE08D2F63`.
- Commit messages: conventional, single line, for example
  `feat: add telegram markets command`.
- Stage only explicit paths. Never use broad staging or rewrite unrelated
  changes. Do not commit build output, `dist/`, caches, or local environment
  files.
- Deploy only to an explicitly named staging environment and only when asked.
  Production deployment requires explicit human approval. Never deploy during
  audits or reviews without that instruction.
- Do not state that live Telegram, Discord, or pleb.trade integration has been
  verified unless it actually has been. Local verification is not live
  verification.
