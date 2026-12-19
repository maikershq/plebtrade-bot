import { describe, expect, it, vi } from "vitest";
import {
  handleTelegramWebhook,
  type TelegramWebhookDeps,
} from "../src/channels/telegram";
import type { BotEnv } from "../src/env";
import { PlebTradeApi } from "../src/core/plebtrade";
import {
  ORIGIN,
  jsonResponse,
  pumpPoolPayload,
  pumpRadarPayload,
  type RouteHandler,
} from "./helpers";
import { marketRoute, requestBodyText } from "./command-harness";

const TOKEN = "123456789:test-token-value";
const SECRET = "telegram-hook-secret";
const CHAT_ID = 4242;
const ENV: BotEnv = {
  TELEGRAM_BOT_TOKEN: TOKEN,
  TELEGRAM_WEBHOOK_SECRET: SECRET,
};

function telegramRequest(
  body: string | Record<string, unknown>,
  secret: string | null = SECRET,
): Request {
  const headers: Record<string, string> = {
    "content-type": "application/json",
  };
  if (secret !== null) {
    headers["X-Telegram-Bot-Api-Secret-Token"] = secret;
  }
  return new Request("https://bot.example/telegram/webhook", {
    method: "POST",
    headers,
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function update(text: string): Record<string, unknown> {
  return {
    update_id: 1,
    message: {
      message_id: 10,
      date: 1_797_000_000,
      chat: { id: CHAT_ID, type: "private" },
      text,
    },
  };
}

function setup(handler: RouteHandler = marketRoute()): {
  deps: TelegramWebhookDeps;
  sent: { url: string; init?: RequestInit }[];
  apiFetch: ReturnType<typeof vi.fn>;
} {
  const sent: { url: string; init?: RequestInit }[] = [];
  const apiFetch = vi.fn((input: string, init?: RequestInit) =>
    Promise.resolve(handler(new URL(input), init)),
  );
  const fetchImpl = vi.fn((input: string, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith("https://api.telegram.org/")) {
      sent.push({ url, init });
      return Promise.resolve(jsonResponse({ ok: true }));
    }
    return apiFetch(input, init);
  });
  const api = new PlebTradeApi({
    origin: ORIGIN,
    fetchImpl,
    timeoutMs: 500,
  });
  return {
    deps: { getApi: () => api, fetchImpl, timeoutMs: 500 },
    sent,
    apiFetch,
  };
}

function sentBody(sent: { init?: RequestInit }[]): Record<string, unknown> {
  return JSON.parse(requestBodyText(sent[0]?.init)) as Record<string, unknown>;
}

describe("Telegram webhook authentication and request parsing", () => {
  it("fails closed when the bot token or webhook secret is missing", async () => {
    for (const env of [
      {},
      { TELEGRAM_WEBHOOK_SECRET: SECRET },
      { TELEGRAM_BOT_TOKEN: TOKEN },
    ] satisfies BotEnv[]) {
      const { deps, apiFetch } = setup();
      const response = await handleTelegramWebhook(
        telegramRequest(update("/help")),
        env,
        deps,
      );
      expect(response.status).toBe(503);
      await expect(response.json()).resolves.toEqual({
        ok: false,
        error: "telegram_not_configured",
      });
      expect(apiFetch).not.toHaveBeenCalled();
    }
  });

  it("rejects a missing or incorrect secret-token header", async () => {
    for (const secret of [null, "wrong-secret", ""]) {
      const { deps, apiFetch } = setup();
      const response = await handleTelegramWebhook(
        telegramRequest(update("/help"), secret),
        ENV,
        deps,
      );
      expect(response.status).toBe(401);
      await expect(response.json()).resolves.toEqual({
        ok: false,
        error: "unauthorized",
      });
      expect(apiFetch).not.toHaveBeenCalled();
    }
  });

  it("authenticates before returning a generic malformed JSON error", async () => {
    const { deps } = setup();
    const unauthorized = await handleTelegramWebhook(
      telegramRequest("{not json", "wrong-secret"),
      ENV,
      deps,
    );
    expect(unauthorized.status).toBe(401);

    const malformed = await handleTelegramWebhook(
      telegramRequest("{not json"),
      ENV,
      deps,
    );
    expect(malformed.status).toBe(400);
    await expect(malformed.json()).resolves.toEqual({
      ok: false,
      error: "invalid_json",
    });
  });

  it("acknowledges updates without text and never crashes on malformed updates", async () => {
    const { deps, sent } = setup();
    for (const body of [
      { update_id: 1 },
      {
        update_id: 1,
        message: { message_id: 1, chat: { id: CHAT_ID }, photo: [] },
      },
      { update_id: 1, edited_message: { text: "/help" } },
      "null",
    ]) {
      const response = await handleTelegramWebhook(telegramRequest(body), ENV, deps);
      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toEqual({
        ok: true,
        ignored: true,
      });
    }
    expect(sent).toHaveLength(0);
  });
});

describe("Telegram command delivery", () => {
  it("sends /help as platform-safe HTML with previews disabled", async () => {
    const { deps, sent, apiFetch } = setup();
    const response = await handleTelegramWebhook(
      telegramRequest(update("/help")),
      ENV,
      deps,
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true });
    expect(apiFetch).not.toHaveBeenCalled();
    expect(sent).toHaveLength(1);
    expect(sent[0]?.url).toBe(`https://api.telegram.org/bot${TOKEN}/sendMessage`);
    expect(sent[0]?.init?.method).toBe("POST");
    const body = sentBody(sent);
    expect(body.chat_id).toBe(CHAT_ID);
    expect(body.parse_mode).toBe("HTML");
    expect(body.disable_web_page_preview).toBe(true);
    expect(body.link_preview_options).toEqual({ is_disabled: true });
    expect(String(body.text)).toContain("<b>pleb.trade Market Desk</b>");
    expect(String(body.text)).toContain("/markets");
    expect(String(body.text)).toContain("not financial or investment advice");
  });

  it("treats /start as an alias for /help", async () => {
    const { deps, sent } = setup();
    const response = await handleTelegramWebhook(
      telegramRequest(update("/start")),
      ENV,
      deps,
    );

    expect(response.status).toBe(200);
    expect(String(sentBody(sent).text)).toContain("pleb.trade Market Desk");
  });

  it("guides plain non-command text to /help", async () => {
    const { deps, sent, apiFetch } = setup();
    const response = await handleTelegramWebhook(
      telegramRequest(update("what is the market doing?")),
      ENV,
      deps,
    );

    expect(response.status).toBe(200);
    expect(apiFetch).not.toHaveBeenCalled();
    const text = String(sentBody(sent).text);
    expect(text).toContain("/help");
    expect(text).not.toContain("Unknown command");
  });

  it("uses safe usage for an unknown command", async () => {
    const { deps, sent, apiFetch } = setup();
    const response = await handleTelegramWebhook(
      telegramRequest(update("/bogus")),
      ENV,
      deps,
    );

    expect(response.status).toBe(200);
    expect(apiFetch).not.toHaveBeenCalled();
    expect(String(sentBody(sent).text)).toContain("Unknown command");
    expect(String(sentBody(sent).text)).toContain("/help");
  });

  it("escapes untrusted API strings in the outbound HTML", async () => {
    const handler = marketRoute({
      "/api/pump/radar": () =>
        jsonResponse(
          pumpRadarPayload([
            pumpPoolPayload({
              poolAddress: "58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2",
              name: "<b>evil</b> & *bold*",
            }),
          ]),
        ),
    });
    const { deps, sent } = setup(handler);
    const response = await handleTelegramWebhook(
      telegramRequest(update("/markets")),
      ENV,
      deps,
    );

    expect(response.status).toBe(200);
    const text = String(sentBody(sent).text);
    expect(text).toContain("&lt;b&gt;evil&lt;/b&gt; &amp; *bold*");
    expect(text).not.toContain("<b>evil</b>");
  });
});

describe("Telegram failure handling", () => {
  it("returns 502 when the Telegram send fails without echoing the token or body", async () => {
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    const apiFetch = vi.fn();
    const fetchImpl = vi.fn(() =>
      Promise.resolve(new Response(`UPSTREAM-BODY ${TOKEN}`, { status: 500 })),
    );
    const api = new PlebTradeApi({ origin: ORIGIN, fetchImpl: apiFetch });
    const response = await handleTelegramWebhook(
      telegramRequest(update("/help")),
      ENV,
      { getApi: () => api, fetchImpl, timeoutMs: 500 },
    );
    const body = await response.text();

    expect(response.status).toBe(502);
    expect(body).not.toContain(TOKEN);
    expect(body).not.toContain("UPSTREAM-BODY");
    expect(body).not.toContain(SECRET);
    expect(JSON.parse(body)).toEqual({
      ok: false,
      error: "telegram_delivery_failed",
    });
    expect(errorLog).toHaveBeenCalledWith("telegram_delivery_failed");
  });

  it("sends one generic unavailable reply when pleb.trade fails and hides its body", async () => {
    const handler = marketRoute({
      "/api/pump/radar": () => jsonResponse({ error: "UPSTREAM-SECRET-BODY" }, 503),
    });
    const { deps, sent } = setup(handler);
    const response = await handleTelegramWebhook(
      telegramRequest(update("/markets")),
      ENV,
      deps,
    );
    const text = String(sentBody(sent).text);

    expect(response.status).toBe(200);
    expect(text).toContain("Data unavailable");
    expect(text).toMatch(/try again later/i);
    expect(text).not.toContain("UPSTREAM-SECRET-BODY");
    expect(text).not.toContain("503");
    expect(text).not.toContain(TOKEN);
  });
});
