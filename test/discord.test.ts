import { beforeAll, describe, expect, it, vi } from "vitest";
import { handleDiscordWebhook, verifyDiscordSignature } from "../src/channels/discord";
import type { BotEnv } from "../src/env";
import { PlebTradeApi } from "../src/core/plebtrade";
import { ORIGIN, jsonResponse } from "./helpers";
import { marketRoute } from "./command-harness";
import {
  APPLICATION_ID,
  INTERACTION_TOKEN,
  TIMESTAMP,
  commandPayload,
  envFor,
  followupBody,
  initializeSigner,
  pingPayload,
  rawRequest,
  signRaw,
  signedRequest,
  setupDiscord,
  testPublicKeyHex,
} from "./discord-harness";

beforeAll(async () => {
  await initializeSigner();
});

describe("Discord Ed25519 verification", () => {
  it("accepts a signature over timestamp plus raw body", async () => {
    const raw = JSON.stringify(pingPayload());
    const signature = await signRaw(raw, TIMESTAMP);
    await expect(
      verifyDiscordSignature(raw, signature, TIMESTAMP, testPublicKeyHex()),
    ).resolves.toBe(true);
  });

  it("rejects a tampered body, wrong signature, bad hex, or missing timestamp", async () => {
    const raw = JSON.stringify(pingPayload());
    const signature = await signRaw(raw, TIMESTAMP);
    await expect(
      verifyDiscordSignature(`${raw} `, signature, TIMESTAMP, testPublicKeyHex()),
    ).resolves.toBe(false);
    await expect(
      verifyDiscordSignature(raw, "00".repeat(64), TIMESTAMP, testPublicKeyHex()),
    ).resolves.toBe(false);
    await expect(
      verifyDiscordSignature(raw, "not-hex", TIMESTAMP, testPublicKeyHex()),
    ).resolves.toBe(false);
    await expect(
      verifyDiscordSignature(raw, signature, null, testPublicKeyHex()),
    ).resolves.toBe(false);
  });
});

describe("Discord webhook authentication and lifecycle", () => {
  it("fails closed when public key or application id is missing", async () => {
    for (const env of [
      {},
      { DISCORD_PUBLIC_KEY: testPublicKeyHex() },
      { DISCORD_APPLICATION_ID: APPLICATION_ID },
    ] satisfies BotEnv[]) {
      const { deps, ctx, apiFetch, tasks } = setupDiscord();
      const response = await handleDiscordWebhook(
        await signedRequest(pingPayload()),
        env,
        ctx,
        deps,
      );
      expect(response.status).toBe(503);
      await expect(response.json()).resolves.toEqual({
        ok: false,
        error: "discord_not_configured",
      });
      expect(apiFetch).not.toHaveBeenCalled();
      expect(tasks).toHaveLength(0);
    }
  });

  it("authenticates before parsing JSON and rejects an invalid signature", async () => {
    const { deps, ctx, tasks, apiFetch } = setupDiscord();
    const badSignature = await handleDiscordWebhook(
      rawRequest("{not json", "00".repeat(64)),
      envFor(),
      ctx,
      deps,
    );
    expect(badSignature.status).toBe(401);
    await expect(badSignature.json()).resolves.toEqual({
      ok: false,
      error: "unauthorized",
    });

    const raw = "{not json";
    const validSignature = await signRaw(raw, TIMESTAMP);
    const malformed = await handleDiscordWebhook(
      rawRequest(raw, validSignature),
      envFor(),
      ctx,
      deps,
    );
    expect(malformed.status).toBe(400);
    await expect(malformed.json()).resolves.toEqual({
      ok: false,
      error: "invalid_json",
    });
    expect(tasks).toHaveLength(0);
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it("answers a signed type 1 PING without work or follow-up", async () => {
    const { deps, ctx, tasks, followups, apiFetch } = setupDiscord();
    const response = await handleDiscordWebhook(
      await signedRequest(pingPayload()),
      envFor(),
      ctx,
      deps,
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ type: 1 });
    expect(tasks).toHaveLength(0);
    expect(followups).toHaveLength(0);
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it("returns type 5 immediately and sends a safe embed follow-up for /help", async () => {
    const { deps, ctx, tasks, followups } = setupDiscord();
    const response = await handleDiscordWebhook(
      await signedRequest(commandPayload("help")),
      envFor(),
      ctx,
      deps,
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ type: 5 });
    expect(tasks).toHaveLength(1);
    await Promise.all(tasks);

    expect(followups).toHaveLength(1);
    expect(followups[0]?.url).toBe(
      `https://discord.com/api/v10/webhooks/${APPLICATION_ID}/${INTERACTION_TOKEN}`,
    );
    expect(followups[0]?.init?.method).toBe("POST");
    expect(followups[0]?.init?.headers).toEqual({
      "content-type": "application/json",
    });
    const body = followupBody(followups);
    expect(body.allowed_mentions).toEqual({ parse: [] });
    expect(body.embeds).toHaveLength(1);
    expect(body.embeds[0]?.title).toBe("pleb.trade Market Desk");
    expect(String(body.embeds[0]?.description)).toContain(
      "not financial or investment advice",
    );
    expect(JSON.stringify(body)).not.toContain(INTERACTION_TOKEN);
    expect(JSON.stringify(body)).not.toContain(testPublicKeyHex());
  });

  it("sends safe usage after a deferred unknown Discord command", async () => {
    const { deps, ctx, tasks, followups, apiFetch } = setupDiscord();
    const response = await handleDiscordWebhook(
      await signedRequest(commandPayload("bogus")),
      envFor(),
      ctx,
      deps,
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ type: 5 });
    await Promise.all(tasks);
    expect(apiFetch).not.toHaveBeenCalled();
    const embed = followupBody(followups).embeds[0];
    expect(embed?.title).toBe("Unknown command");
    expect(String(embed?.description)).toContain("/help");
  });

  it("maps a market data failure to a generic embed in the follow-up", async () => {
    const handler = marketRoute({
      "/api/pump/radar": () => jsonResponse({ error: "DISCORD-UPSTREAM-SECRET" }, 503),
    });
    const { deps, ctx, tasks, followups } = setupDiscord(handler);
    const response = await handleDiscordWebhook(
      await signedRequest(commandPayload("markets")),
      envFor(),
      ctx,
      deps,
    );

    expect(response.status).toBe(200);
    await Promise.all(tasks);
    const serialized = JSON.stringify(followupBody(followups));
    expect(serialized).toContain("Data unavailable");
    expect(serialized).toContain("try again later");
    expect(serialized).not.toContain("DISCORD-UPSTREAM-SECRET");
    expect(serialized).not.toContain("503");
  });

  it("handles component interactions with an ephemeral safe response", async () => {
    const { deps, ctx, tasks, followups, apiFetch } = setupDiscord();
    const response = await handleDiscordWebhook(
      await signedRequest({
        type: 3,
        application_id: APPLICATION_ID,
        token: INTERACTION_TOKEN,
        data: { custom_id: "button-1", component_type: 2 },
      }),
      envFor(),
      ctx,
      deps,
    );
    const body = await response.json<{
      type: number;
      data: { flags: number; content: string };
    }>();

    expect(response.status).toBe(200);
    expect(body.type).toBe(4);
    expect(body.data.flags).toBe(64);
    expect(body.data.content).toContain("/help");
    expect(tasks).toHaveLength(0);
    expect(followups).toHaveLength(0);
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it("rejects an application mismatch or unsafe interaction token before scheduling", async () => {
    const { deps, ctx, tasks, followups } = setupDiscord();
    for (const payload of [
      { ...commandPayload("help"), application_id: "999999999999999999" },
      { ...commandPayload("help"), token: "../../outside" },
    ]) {
      const response = await handleDiscordWebhook(
        await signedRequest(payload),
        envFor(),
        ctx,
        deps,
      );
      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toEqual({
        ok: false,
        error: "invalid_interaction",
      });
    }
    expect(tasks).toHaveLength(0);
    expect(followups).toHaveLength(0);
  });

  it("does not leak a follow-up delivery failure or leave an unhandled rejection", async () => {
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchImpl = vi.fn(() =>
      Promise.resolve(new Response("discord failure body", { status: 500 })),
    );
    const api = new PlebTradeApi({ origin: ORIGIN, fetchImpl });
    const tasks: Promise<unknown>[] = [];
    const ctx = {
      waitUntil: (promise: Promise<unknown>) => {
        tasks.push(promise);
      },
      passThroughOnException: () => {},
    } as unknown as ExecutionContext;
    const response = await handleDiscordWebhook(
      await signedRequest(commandPayload("help")),
      envFor(),
      ctx,
      { getApi: () => api, fetchImpl, timeoutMs: 500 },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ type: 5 });
    await expect(Promise.all(tasks)).resolves.toBeDefined();
    expect(errorLog).toHaveBeenCalledWith("discord_followup_failed");
    for (const [, message] of errorLog.mock.calls) {
      expect(String(message)).not.toContain(INTERACTION_TOKEN);
      expect(String(message)).not.toContain(testPublicKeyHex());
    }
  });
});
