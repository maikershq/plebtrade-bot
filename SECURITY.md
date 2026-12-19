# Security Policy

## Reporting a vulnerability

Report vulnerabilities privately through GitHub Security Advisories for this
repository:
[https://github.com/MaikersHQ/plebtrade-bot/security/advisories/new](https://github.com/MaikersHQ/plebtrade-bot/security/advisories/new).

Do not open a public issue with a token, secret, webhook credential, exploitable
detail, or private infrastructure information. Include the affected route or
command, impact, a minimal reproduction, and any suggested mitigation in the
private advisory. Please allow time for triage and a fix before public
disclosure.

This is a small public research project with no bug bounty or guaranteed
response window.

## Supported version

Only the current `main` branch and the latest deployed Worker configuration
are supported. There are no maintained release branches.

## Security boundary

- The Worker is read-only. It has no wallet, private-key, signing, order,
  transaction-submission, or trade-execution capability.
- pleb.trade data is fetched only with fixed-origin `GET` requests. Users
  cannot select the origin. Requests have an 8 second timeout, reject redirects
  with `redirect: "error"`, use a bounded TTL cache, and never cache failures.
- Telegram webhook calls require both a configured bot token and webhook secret.
  The secret-token header is compared in constant time. A missing token or
  secret makes the route fail closed with `503`.
- Discord interactions require a valid Web Crypto Ed25519 signature over the
  timestamp and raw request body before JSON is parsed. Missing key or
  application-id configuration fails closed. Application id and interaction
  token values are validated before building a follow-up URL. Request bodies are
  capped at 64 KiB using an early `Content-Length` check and a streaming
  byte-limited reader; overflow cancels the stream and returns a fixed `413`.
- Discord deferred command work uses an 18 second default budget plus an 8
  second follow-up delivery timeout, keeping the default path below
  Cloudflare's 30 second `waitUntil` limit. A timeout produces exactly one
  generic follow-up; late work cannot send another. Follow-up delivery failures
  are logged once and not retried.
- Malformed JSON, invalid input, upstream `400`/`5xx`, timeouts, unreadable
  payloads, timed-out Discord work, and unexpected errors never expose an
  upstream body, stack trace, token, or configuration value to chat.
- API and Telegram/Discord text is escaped for the receiving platform. Telegram
  messages and Discord embeds are length-bounded. Discord follow-ups set
  `allowed_mentions.parse` to an empty array.
- Secrets are runtime deployment configuration. No token or secret belongs in
  the repository, tests, logs, issue reports, or documentation.

## Out of scope

- Vulnerabilities in Telegram, Discord, pleb.trade, or other third-party
  services. Report those to the relevant provider.
- Social engineering, denial-of-service against third-party services, and
  issues that require a compromised operator account or already-leaked secret.
- Financial losses from relying on research data as advice. The bot is not a
  trading system and provides no financial advice.
