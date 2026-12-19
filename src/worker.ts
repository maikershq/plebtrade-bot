import { Hono } from "hono";
import { handleDiscordWebhook } from "./channels/discord";
import { handleTelegramWebhook } from "./channels/telegram";
import { PlebTradeApi, type FetchLike } from "./core/plebtrade";
import type { BotEnv } from "./env";

const REPOSITORY_URL = "https://github.com/MaikersHQ/plebtrade-bot";
const MAX_CACHED_ORIGINS = 8;

export interface WorkerDependencies {
  fetchImpl?: FetchLike;
  now?: () => number;
  cacheTtlMs?: number;
  maxCacheEntries?: number;
  timeoutMs?: number;
  commandBudgetMs?: number;
}

/**
 * Build one Worker fetch handler. API clients (and therefore their bounded
 * caches) are retained per validated origin for the lifetime of the isolate.
 */
export function createWorker(
  dependencies: WorkerDependencies = {},
): Hono<{ Bindings: BotEnv }> {
  const app = new Hono<{ Bindings: BotEnv }>();
  const clients = new Map<string, PlebTradeApi>();
  const fetchImpl: FetchLike =
    dependencies.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));

  const apiFor = (env: BotEnv): PlebTradeApi => {
    const key = env.PLEBTRADE_ORIGIN ?? "";
    const existing = clients.get(key);
    if (existing !== undefined) return existing;
    const api = new PlebTradeApi({
      origin: env.PLEBTRADE_ORIGIN,
      fetchImpl,
      now: dependencies.now,
      cacheTtlMs: dependencies.cacheTtlMs,
      maxCacheEntries: dependencies.maxCacheEntries,
      timeoutMs: dependencies.timeoutMs,
    });
    if (clients.size >= MAX_CACHED_ORIGINS) {
      const oldest = clients.keys().next().value;
      if (oldest !== undefined) clients.delete(oldest);
    }
    clients.set(key, api);
    return api;
  };

  app.use("*", async (context, next) => {
    await next();
    context.header("X-Content-Type-Options", "nosniff");
    context.header("Cache-Control", "no-store");
  });

  app.get("/", (context) =>
    context.json({
      name: "plebtrade-bot",
      version: "1.0.0",
      description:
        "Public, read-only pleb.trade market research bot for Telegram and Discord.",
      docs: `${REPOSITORY_URL}#readme`,
      github: REPOSITORY_URL,
      health: "/health",
    }),
  );

  app.get("/health", (context) => context.json({ ok: true, service: "plebtrade-bot" }));

  app.post("/telegram/webhook", (context) =>
    handleTelegramWebhook(context.req.raw, context.env, {
      getApi: apiFor,
      fetchImpl,
      timeoutMs: dependencies.timeoutMs,
    }),
  );

  app.post("/discord/interactions", (context) =>
    handleDiscordWebhook(context.req.raw, context.env, context.executionCtx, {
      getApi: apiFor,
      fetchImpl,
      timeoutMs: dependencies.timeoutMs,
      commandBudgetMs: dependencies.commandBudgetMs,
    }),
  );

  app.notFound((context) => context.json({ ok: false, error: "not_found" }, 404));

  app.onError((_error, context) => {
    console.error("worker_request_failed");
    return context.json({ ok: false, error: "internal_error" }, 500);
  });

  return app;
}

export default createWorker();
