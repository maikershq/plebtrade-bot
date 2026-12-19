import { describe, expect, it, vi } from "vitest";
import worker, { createWorker } from "../src/worker";

function executionContext(): {
  ctx: ExecutionContext;
  tasks: Promise<unknown>[];
} {
  const tasks: Promise<unknown>[] = [];
  return {
    tasks,
    ctx: {
      waitUntil: (promise: Promise<unknown>) => {
        tasks.push(promise);
      },
      passThroughOnException: () => {},
    } as unknown as ExecutionContext,
  };
}

describe("service discovery", () => {
  it("returns a small public service card without leaking env values", async () => {
    const { ctx } = executionContext();
    const response = await worker.fetch(
      new Request("https://bot.example/"),
      {
        TELEGRAM_BOT_TOKEN: "do-not-leak",
        TELEGRAM_WEBHOOK_SECRET: "do-not-leak-either",
        DISCORD_PUBLIC_KEY: "also-secret-config",
      },
      ctx,
    );
    const body = await response.json<Record<string, unknown>>();
    const serialized = JSON.stringify(body);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(body.name).toBe("plebtrade-bot");
    expect(String(body.description)).toMatch(/read-only/i);
    expect(body.health).toBe("/health");
    expect(String(body.github)).toContain("https://github.com/MaikersHQ/plebtrade-bot");
    expect(String(body.docs)).toContain(
      "https://github.com/MaikersHQ/plebtrade-bot#readme",
    );
    expect(serialized).not.toContain("do-not-leak");
    expect(serialized).not.toContain("also-secret-config");
  });

  it("returns the exact health payload", async () => {
    const { ctx } = executionContext();
    const response = await worker.fetch(
      new Request("https://bot.example/health"),
      {},
      ctx,
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      ok: true,
      service: "plebtrade-bot",
    });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("returns a fixed safe 404 for unknown routes", async () => {
    const { ctx } = executionContext();
    for (const request of [
      new Request("https://bot.example/missing"),
      new Request("https://bot.example/missing", { method: "POST" }),
    ]) {
      const response = await worker.fetch(request, {}, ctx);
      expect(response.status).toBe(404);
      await expect(response.json()).resolves.toEqual({
        ok: false,
        error: "not_found",
      });
    }
  });
});

describe("fail-closed webhook configuration", () => {
  it("returns 503 for an unconfigured Telegram webhook without making any fetch", async () => {
    const fetchImpl = vi.fn();
    const app = createWorker({ fetchImpl });
    const { ctx } = executionContext();
    const response = await app.fetch(
      new Request("https://bot.example/telegram/webhook", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      }),
      {},
      ctx,
    );

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      ok: false,
      error: "telegram_not_configured",
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("returns 503 for an unconfigured Discord webhook without making any fetch", async () => {
    const fetchImpl = vi.fn();
    const app = createWorker({ fetchImpl });
    const { ctx } = executionContext();
    const response = await app.fetch(
      new Request("https://bot.example/discord/interactions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      }),
      {},
      ctx,
    );

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      ok: false,
      error: "discord_not_configured",
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
