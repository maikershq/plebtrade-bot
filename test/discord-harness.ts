import { vi } from "vitest";
import type { DiscordWebhookDeps } from "../src/channels/discord";
import type { BotEnv } from "../src/env";
import { PlebTradeApi } from "../src/core/plebtrade";
import { ORIGIN, type RouteHandler } from "./helpers";
import { marketRoute, requestBodyText } from "./command-harness";

export const APPLICATION_ID = "123456789012345678";
export const INTERACTION_TOKEN = "interaction-token_abc.123";
export const TIMESTAMP = "1797000000";

export interface Signer {
  pair: CryptoKeyPair;
  publicKeyHex: string;
}

let signer: Signer | null = null;

function bufferToHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

async function createSigner(): Promise<Signer> {
  const pair = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, [
    "sign",
    "verify",
  ])) as CryptoKeyPair;
  const raw = await crypto.subtle.exportKey("raw", pair.publicKey);
  if (!(raw instanceof ArrayBuffer)) {
    throw new Error("Expected a raw Ed25519 public key.");
  }
  return { pair, publicKeyHex: bufferToHex(raw) };
}

export async function initializeSigner(): Promise<void> {
  signer = await createSigner();
}

export function requireSigner(): Signer {
  if (signer === null) {
    throw new Error("Discord test signer has not been initialized.");
  }
  return signer;
}

export function testPublicKeyHex(): string {
  return requireSigner().publicKeyHex;
}

export async function signRaw(raw: string, timestamp: string): Promise<string> {
  const signature = await crypto.subtle.sign(
    { name: "Ed25519" },
    requireSigner().pair.privateKey,
    new TextEncoder().encode(`${timestamp}${raw}`),
  );
  return bufferToHex(signature);
}

export function rawRequest(
  raw: string,
  signature: string,
  timestamp = TIMESTAMP,
): Request {
  return new Request("https://bot.example/discord/interactions", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "X-Signature-Ed25519": signature,
      "X-Signature-Timestamp": timestamp,
    },
    body: raw,
  });
}

export async function signedRequest(payload: unknown): Promise<Request> {
  const raw = JSON.stringify(payload);
  return rawRequest(raw, await signRaw(raw, TIMESTAMP));
}

export function envFor(overrides: Partial<BotEnv> = {}): BotEnv {
  return {
    DISCORD_PUBLIC_KEY: testPublicKeyHex(),
    DISCORD_APPLICATION_ID: APPLICATION_ID,
    ...overrides,
  };
}

export function pingPayload(): Record<string, unknown> {
  return { type: 1 };
}

export function commandPayload(
  name: string,
  options?: Record<string, unknown>[],
): Record<string, unknown> {
  return {
    id: "interaction-id",
    application_id: APPLICATION_ID,
    type: 2,
    token: INTERACTION_TOKEN,
    data: {
      id: "command-id",
      name,
      type: 1,
      ...(options === undefined ? {} : { options }),
    },
  };
}

export interface DiscordSetupOptions {
  commandBudgetMs?: number;
}

export function setupDiscord(
  handler: RouteHandler = marketRoute(),
  options: DiscordSetupOptions = {},
): {
  deps: DiscordWebhookDeps;
  ctx: ExecutionContext;
  tasks: Promise<unknown>[];
  followups: { url: string; init?: RequestInit }[];
  apiFetch: ReturnType<typeof vi.fn>;
} {
  const followups: { url: string; init?: RequestInit }[] = [];
  const apiFetch = vi.fn((input: string, init?: RequestInit) =>
    Promise.resolve(handler(new URL(input), init)),
  );
  const fetchImpl = vi.fn((input: string, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith("https://discord.com/api/v10/webhooks/")) {
      followups.push({ url, init });
      return Promise.resolve(new Response(null, { status: 204 }));
    }
    return apiFetch(input, init);
  });
  const api = new PlebTradeApi({
    origin: ORIGIN,
    fetchImpl,
    timeoutMs: 500,
  });
  const tasks: Promise<unknown>[] = [];
  const ctx = {
    waitUntil: (promise: Promise<unknown>) => {
      tasks.push(promise);
    },
    passThroughOnException: () => {},
  } as unknown as ExecutionContext;
  const deps: DiscordWebhookDeps = {
    getApi: () => api,
    fetchImpl,
    timeoutMs: 500,
    ...(options.commandBudgetMs === undefined
      ? {}
      : { commandBudgetMs: options.commandBudgetMs }),
  };
  return { deps, ctx, tasks, followups, apiFetch };
}

export function followupBody(followups: { init?: RequestInit }[]): {
  embeds: Record<string, unknown>[];
  allowed_mentions: unknown;
} {
  return JSON.parse(requestBodyText(followups[0]?.init)) as {
    embeds: Record<string, unknown>[];
    allowed_mentions: unknown;
  };
}
