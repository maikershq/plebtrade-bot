import { executeCommand } from "../core/commands";
import type { BotReply } from "../core/model";
import { parseDiscordCommand } from "../core/parser";
import type { FetchLike, PlebTradeApi } from "../core/plebtrade";
import { renderDiscordEmbed, type DiscordEmbed } from "../core/render-discord";
import {
  invalidInputReply,
  unavailableReply,
  unexpectedErrorReply,
} from "../core/replies";
import type { BotEnv } from "../env";

export const MAX_DISCORD_BODY_BYTES = 64 * 1024;
export const DISCORD_COMMAND_BUDGET_MS = 18_000;
export const DISCORD_DELIVERY_TIMEOUT_MS = 8_000;

export interface DiscordWebhookDeps {
  getApi(env: BotEnv): PlebTradeApi;
  fetchImpl: FetchLike;
  timeoutMs?: number;
  commandBudgetMs?: number;
}

export interface DiscordWaitUntil {
  waitUntil(promise: Promise<unknown>): void;
}

const APPLICATION_ID_PATTERN = /^[A-Za-z0-9._-]{1,100}$/;
const INTERACTION_TOKEN_PATTERN = /^[A-Za-z0-9._~-]{1,500}$/;
const HEX_PATTERN = /^[0-9a-f]+$/i;

function json(body: unknown, status = 200): Response {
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

async function cancelRequestBody(body: Request["body"]): Promise<void> {
  if (body === null) return;
  try {
    await body.cancel();
  } catch {
    // The stream may already be closed or errored; rejection is still a 413.
  }
}

async function readBoundedBody(
  body: Request["body"],
  maxBytes: number,
): Promise<string | null> {
  if (body === null) return "";
  const reader = body.getReader() as ReadableStreamDefaultReader<Uint8Array>;
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const result: ReadableStreamReadResult<Uint8Array> = await reader.read();
      if (result.done) break;
      const value = result.value;
      if (value === undefined) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        try {
          await reader.cancel();
        } catch {
          // The stream may already be closed or errored.
        }
        return null;
      }
      chunks.push(value);
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // The reader may already be released after cancellation.
    }
  }
  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

function hasOversizedContentLength(request: Request): boolean {
  const header = request.headers.get("content-length");
  if (header === null) return false;
  const declared = Number(header);
  return Number.isFinite(declared) && declared > MAX_DISCORD_BODY_BYTES;
}

function hexToBytes(
  value: string,
  expectedLength: number,
): Uint8Array<ArrayBuffer> | null {
  if (
    value.length !== expectedLength ||
    value.length % 2 !== 0 ||
    !HEX_PATTERN.test(value)
  ) {
    return null;
  }
  const bytes = new Uint8Array(value.length / 2);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

/**
 * Discord signs `timestamp + rawBody` with Ed25519. Verify with Web Crypto so
 * the same code runs in Workers and Node without Cloudflare-only imports.
 */
export async function verifyDiscordSignature(
  rawBody: string,
  signatureHex: string | null | undefined,
  timestamp: string | null | undefined,
  publicKeyHex: string,
): Promise<boolean> {
  if (
    typeof signatureHex !== "string" ||
    typeof timestamp !== "string" ||
    timestamp.length === 0 ||
    timestamp.length > 64
  ) {
    return false;
  }
  const signature = hexToBytes(signatureHex, 128);
  const publicKey = hexToBytes(publicKeyHex, 64);
  if (signature === null || publicKey === null) return false;
  try {
    const key = await crypto.subtle.importKey(
      "raw",
      publicKey,
      { name: "Ed25519" },
      false,
      ["verify"],
    );
    return await crypto.subtle.verify(
      { name: "Ed25519" },
      key,
      signature,
      new TextEncoder().encode(`${timestamp}${rawBody}`),
    );
  } catch {
    return false;
  }
}

async function sendDiscordFollowup(
  applicationId: string,
  interactionToken: string,
  embed: DiscordEmbed,
  fetchImpl: FetchLike,
  timeoutMs: number,
): Promise<void> {
  const response = await fetchImpl(
    `https://discord.com/api/v10/webhooks/${encodeURIComponent(applicationId)}/${encodeURIComponent(interactionToken)}`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        embeds: [embed],
        allowed_mentions: { parse: [] },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    },
  );
  if (!response.ok) throw new Error("Discord follow-up failed.");
}

interface FollowupTask {
  command: ReturnType<typeof parseDiscordCommand>;
  api: PlebTradeApi;
  applicationId: string;
  interactionToken: string;
  fetchImpl: FetchLike;
  commandBudgetMs: number;
  deliveryTimeoutMs: number;
}

class DiscordCommandTimeoutError extends Error {}

function boundedDuration(
  value: number | undefined,
  fallback: number,
  maximum: number,
): number {
  if (value === undefined || !Number.isFinite(value)) return fallback;
  return Math.min(maximum, Math.max(1, Math.floor(value)));
}

async function executeWithBudget(
  operation: Promise<BotReply>,
  budgetMs: number,
): Promise<BotReply> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expiry = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new DiscordCommandTimeoutError());
    }, budgetMs);
  });
  try {
    return await Promise.race([operation, expiry]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

async function processDiscordCommand(task: FollowupTask): Promise<void> {
  let reply: BotReply;
  try {
    if (task.command === null) {
      reply = invalidInputReply(
        task.api.origin,
        "The application command payload was malformed.",
      );
    } else {
      reply = await executeWithBudget(
        executeCommand(task.command, {
          api: task.api,
          origin: task.api.origin,
        }),
        task.commandBudgetMs,
      );
    }
  } catch (error) {
    if (error instanceof DiscordCommandTimeoutError) {
      console.error("discord_command_timeout");
      reply = unavailableReply(task.api.origin);
    } else {
      console.error("discord_command_failed");
      reply = unexpectedErrorReply(task.api.origin);
    }
  }

  let embed: DiscordEmbed;
  try {
    embed = renderDiscordEmbed(reply);
  } catch {
    console.error("discord_render_failed");
    embed = renderDiscordEmbed(unexpectedErrorReply(task.api.origin));
  }

  try {
    await sendDiscordFollowup(
      task.applicationId,
      task.interactionToken,
      embed,
      task.fetchImpl,
      task.deliveryTimeoutMs,
    );
  } catch {
    console.error("discord_followup_failed");
  }
}

export async function handleDiscordWebhook(
  request: Request,
  env: BotEnv,
  ctx: DiscordWaitUntil,
  deps: DiscordWebhookDeps,
): Promise<Response> {
  const publicKey = env.DISCORD_PUBLIC_KEY;
  const applicationId = env.DISCORD_APPLICATION_ID;
  if (
    typeof publicKey !== "string" ||
    publicKey.length === 0 ||
    typeof applicationId !== "string" ||
    applicationId.length === 0
  ) {
    return json({ ok: false, error: "discord_not_configured" }, 503);
  }

  const body = request.body;
  if (hasOversizedContentLength(request)) {
    await cancelRequestBody(body);
    return json({ ok: false, error: "payload_too_large" }, 413);
  }
  let rawBody: string;
  try {
    const boundedBody = await readBoundedBody(body, MAX_DISCORD_BODY_BYTES);
    if (boundedBody === null) {
      return json({ ok: false, error: "payload_too_large" }, 413);
    }
    rawBody = boundedBody;
  } catch {
    return json({ ok: false, error: "invalid_json" }, 400);
  }
  const signature = request.headers.get("X-Signature-Ed25519");
  const timestamp = request.headers.get("X-Signature-Timestamp");
  if (!(await verifyDiscordSignature(rawBody, signature, timestamp, publicKey))) {
    return json({ ok: false, error: "unauthorized" }, 401);
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody) as unknown;
  } catch {
    return json({ ok: false, error: "invalid_json" }, 400);
  }
  const interaction = record(payload);
  if (interaction === null || typeof interaction.type !== "number") {
    return json({ ok: false, error: "invalid_interaction" }, 400);
  }

  if (interaction.type === 1) return json({ type: 1 });
  if (interaction.type === 2) {
    const interactionToken = interaction.token;
    if (
      (interaction.application_id !== undefined &&
        interaction.application_id !== applicationId) ||
      !APPLICATION_ID_PATTERN.test(applicationId) ||
      typeof interactionToken !== "string" ||
      !INTERACTION_TOKEN_PATTERN.test(interactionToken)
    ) {
      return json({ ok: false, error: "invalid_interaction" }, 400);
    }
    const api = deps.getApi(env);
    const command = parseDiscordCommand(interaction.data);
    const commandBudgetMs = boundedDuration(
      deps.commandBudgetMs,
      DISCORD_COMMAND_BUDGET_MS,
      DISCORD_COMMAND_BUDGET_MS,
    );
    const deliveryTimeoutMs = boundedDuration(
      deps.timeoutMs,
      DISCORD_DELIVERY_TIMEOUT_MS,
      DISCORD_DELIVERY_TIMEOUT_MS,
    );
    ctx.waitUntil(
      processDiscordCommand({
        command,
        api,
        applicationId,
        interactionToken,
        fetchImpl: deps.fetchImpl,
        commandBudgetMs,
        deliveryTimeoutMs,
      }),
    );
    return json({ type: 5 });
  }

  return json({
    type: 4,
    data: {
      content:
        "This bot only handles slash commands. Use /help for the read-only command list.",
      flags: 64,
    },
  });
}
