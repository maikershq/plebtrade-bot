import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  DISCORD_COMMAND_BUDGET_MS,
  DISCORD_DELIVERY_TIMEOUT_MS,
  handleDiscordWebhook,
  MAX_DISCORD_BODY_BYTES,
} from "../src/channels/discord";
import { jsonResponse, pumpRadarPayload } from "./helpers";
import { marketRoute } from "./command-harness";
import {
  commandPayload,
  envFor,
  followupBody,
  initializeSigner,
  pingPayload,
  setupDiscord,
  signedRequest,
} from "./discord-harness";

function streamRequest(
  byteLength: number,
  headers: Record<string, string> = {},
): { request: Request; wasCancelled: () => boolean } {
  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(byteLength));
    },
    cancel() {
      cancelled = true;
    },
  });
  const request = new Request("https://bot.example/discord/interactions", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: stream,
    duplex: "half",
  } as RequestInit & { duplex: "half" });
  return { request, wasCancelled: () => cancelled };
}

beforeAll(async () => {
  await initializeSigner();
});

describe("Discord deferred work budget", () => {
  it("keeps the default waitUntil budget within Cloudflare's 30 second cap", () => {
    expect(DISCORD_COMMAND_BUDGET_MS).toBe(18_000);
    expect(DISCORD_DELIVERY_TIMEOUT_MS).toBe(8_000);
    expect(DISCORD_COMMAND_BUDGET_MS + DISCORD_DELIVERY_TIMEOUT_MS).toBeLessThan(
      30_000,
    );
  });

  it("acknowledges immediately and sends one safe follow-up when command work exceeds its budget", async () => {
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.useFakeTimers();
    try {
      let releaseApi: (response: Response) => void = () => {};
      const handler = marketRoute({
        "/api/pump/radar": () =>
          new Promise<Response>((resolve) => {
            releaseApi = resolve;
          }),
      });
      const { deps, ctx, tasks, followups, apiFetch } = setupDiscord(handler, {
        commandBudgetMs: 25,
      });

      const response = await handleDiscordWebhook(
        await signedRequest(commandPayload("markets")),
        envFor(),
        ctx,
        deps,
      );

      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toEqual({ type: 5 });
      expect(tasks).toHaveLength(1);
      expect(followups).toHaveLength(0);

      await vi.advanceTimersByTimeAsync(25);
      await Promise.all(tasks);

      expect(followups).toHaveLength(1);
      expect(errorLog).toHaveBeenCalledWith("discord_command_timeout");
      const timeoutBody = followupBody(followups);
      expect(timeoutBody.embeds[0]?.title).toBe("Data unavailable");
      expect(JSON.stringify(timeoutBody)).toContain("try again later");

      releaseApi(jsonResponse(pumpRadarPayload()));
      await vi.advanceTimersByTimeAsync(0);
      await Promise.resolve();
      await Promise.resolve();

      expect(apiFetch).toHaveBeenCalledTimes(1);
      expect(followups).toHaveLength(1);
      expect(errorLog).toHaveBeenCalledTimes(1);
    } finally {
      vi.clearAllTimers();
      vi.useRealTimers();
    }
  });
});

describe("Discord bounded request body", () => {
  it("rejects a declared oversized body with 413 before reading or authenticating", async () => {
    const { deps, ctx, tasks, followups, apiFetch } = setupDiscord();
    const { request, wasCancelled } = streamRequest(MAX_DISCORD_BODY_BYTES + 1, {
      "content-length": String(MAX_DISCORD_BODY_BYTES + 1),
    });

    const response = await handleDiscordWebhook(request, envFor(), ctx, deps);

    expect(response.status).toBe(413);
    await expect(response.json()).resolves.toEqual({
      ok: false,
      error: "payload_too_large",
    });
    expect(wasCancelled()).toBe(true);
    expect(tasks).toHaveLength(0);
    expect(followups).toHaveLength(0);
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it("rejects an oversized body without Content-Length and cancels its stream", async () => {
    const { deps, ctx, tasks, followups, apiFetch } = setupDiscord();
    const { request, wasCancelled } = streamRequest(MAX_DISCORD_BODY_BYTES + 1);

    const response = await handleDiscordWebhook(request, envFor(), ctx, deps);

    expect(response.status).toBe(413);
    await expect(response.json()).resolves.toEqual({
      ok: false,
      error: "payload_too_large",
    });
    expect(wasCancelled()).toBe(true);
    expect(tasks).toHaveLength(0);
    expect(followups).toHaveLength(0);
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it("does not trust a smaller lying Content-Length header", async () => {
    const { deps, ctx, tasks, followups, apiFetch } = setupDiscord();
    const { request, wasCancelled } = streamRequest(MAX_DISCORD_BODY_BYTES + 1, {
      "content-length": "10",
    });

    const response = await handleDiscordWebhook(request, envFor(), ctx, deps);

    expect(response.status).toBe(413);
    await expect(response.json()).resolves.toEqual({
      ok: false,
      error: "payload_too_large",
    });
    expect(wasCancelled()).toBe(true);
    expect(tasks).toHaveLength(0);
    expect(followups).toHaveLength(0);
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it("accepts a normal signed request below the cap", async () => {
    const { deps, ctx, tasks, apiFetch } = setupDiscord();
    const response = await handleDiscordWebhook(
      await signedRequest(pingPayload()),
      envFor(),
      ctx,
      deps,
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ type: 1 });
    expect(tasks).toHaveLength(0);
    expect(apiFetch).not.toHaveBeenCalled();
  });
});
