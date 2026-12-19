import { executeCommand } from "../core/commands";
import type { BotReply } from "../core/model";
import { parseTelegramText } from "../core/parser";
import {
  DEFAULT_ORIGIN,
  normalizePlebTradeOrigin,
  type FetchLike,
  type PlebTradeApi,
} from "../core/plebtrade";
import { renderTelegramHtml } from "../core/render-telegram";
import { plainMessageReply, unexpectedErrorReply } from "../core/replies";
import type { BotEnv } from "../env";

const DEFAULT_DELIVERY_TIMEOUT_MS = 8_000;

export interface TelegramWebhookDeps {
  getApi(env: BotEnv): PlebTradeApi;
  fetchImpl: FetchLike;
  timeoutMs?: number;
}

interface TelegramMessage {
  chatId: number;
  text: string;
}

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/**
 * Compare two text values without returning early on a content mismatch.
 * Length is folded into the accumulator rather than used as an early exit.
 */
export function timingSafeEqualText(left: string, right: string): boolean {
  const encoder = new TextEncoder();
  const leftBytes = encoder.encode(left);
  const rightBytes = encoder.encode(right);
  const maximum = Math.max(leftBytes.length, rightBytes.length);
  let difference = leftBytes.length ^ rightBytes.length;
  for (let index = 0; index < maximum; index += 1) {
    difference |= (leftBytes[index] ?? 0) ^ (rightBytes[index] ?? 0);
  }
  return difference === 0;
}

function readTelegramMessage(payload: unknown): TelegramMessage | null {
  const update = record(payload);
  const message = record(update?.message);
  if (message === null || typeof message.text !== "string") return null;
  const chat = record(message.chat);
  const chatId = chat?.id;
  if (typeof chatId !== "number" || !Number.isSafeInteger(chatId)) return null;
  return { chatId, text: message.text };
}

async function sendTelegramMessage(
  token: string,
  chatId: number,
  reply: BotReply,
  fetchImpl: FetchLike,
  timeoutMs: number,
): Promise<void> {
  const payload = {
    chat_id: chatId,
    text: renderTelegramHtml(reply),
    parse_mode: "HTML",
    disable_web_page_preview: true,
    link_preview_options: { is_disabled: true },
  };
  const response = await fetchImpl(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error("Telegram delivery failed.");
}

export async function handleTelegramWebhook(
  request: Request,
  env: BotEnv,
  deps: TelegramWebhookDeps,
): Promise<Response> {
  const token = env.TELEGRAM_BOT_TOKEN;
  const secret = env.TELEGRAM_WEBHOOK_SECRET;
  if (
    typeof token !== "string" ||
    token.length === 0 ||
    typeof secret !== "string" ||
    secret.length === 0
  ) {
    return json({ ok: false, error: "telegram_not_configured" }, 503);
  }

  const providedSecret = request.headers.get("X-Telegram-Bot-Api-Secret-Token");
  if (providedSecret === null || !timingSafeEqualText(providedSecret, secret)) {
    return json({ ok: false, error: "unauthorized" }, 401);
  }

  let rawBody: string;
  try {
    rawBody = await request.text();
  } catch {
    return json({ ok: false, error: "invalid_json" }, 400);
  }
  let payload: unknown;
  try {
    payload = JSON.parse(rawBody) as unknown;
  } catch {
    return json({ ok: false, error: "invalid_json" }, 400);
  }

  const message = readTelegramMessage(payload);
  if (message === null) return json({ ok: true, ignored: true }, 200);

  let reply: BotReply;
  let origin = normalizePlebTradeOrigin(env.PLEBTRADE_ORIGIN) ?? DEFAULT_ORIGIN;
  try {
    const api = deps.getApi(env);
    origin = api.origin;
    const parsed = parseTelegramText(message.text);
    if (parsed.kind === "empty") return json({ ok: true, ignored: true }, 200);
    reply =
      parsed.kind === "plain"
        ? plainMessageReply(origin)
        : await executeCommand(parsed.request, { api, origin });
  } catch {
    console.error("telegram_command_failed");
    reply = unexpectedErrorReply(origin);
  }

  try {
    await sendTelegramMessage(
      token,
      message.chatId,
      reply,
      deps.fetchImpl,
      deps.timeoutMs ?? DEFAULT_DELIVERY_TIMEOUT_MS,
    );
  } catch {
    console.error("telegram_delivery_failed");
    return json({ ok: false, error: "telegram_delivery_failed" }, 502);
  }
  return json({ ok: true }, 200);
}
