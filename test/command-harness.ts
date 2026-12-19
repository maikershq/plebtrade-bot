import { vi } from "vitest";
import { executeCommand } from "../src/core/commands";
import type { CommandRequest } from "../src/core/model";
import { PlebTradeApi, type PlebTradeApiOptions } from "../src/core/plebtrade";
import {
  MINT,
  ORIGIN,
  POOL,
  collectiblesPayload,
  evmPayload,
  flowPayload,
  indicatorsPayload,
  jupiterPayload,
  jsonResponse,
  perpsPayload,
  pumpPoolPayload,
  pumpRadarPayload,
  quotePayload,
  sentimentPayload,
  type RouteHandler,
  type RouteOverrides,
} from "./helpers";

export function requestBodyText(init?: RequestInit): string {
  const body = init?.body;
  if (typeof body !== "string") {
    throw new Error("Expected a JSON string request body.");
  }
  return body;
}

const defaultHandler = marketRoute();

export function marketRoute(overrides: RouteOverrides = {}): RouteHandler {
  return (url, init) => {
    const override = overrides[url.pathname];
    if (override) return override(url, init);
    switch (url.pathname) {
      case "/api/pump/radar":
        return jsonResponse(pumpRadarPayload());
      case "/api/jupiter/tokens":
        return jsonResponse(jupiterPayload(url.searchParams.get("q")));
      case "/api/hyperliquid/markets":
        return jsonResponse(perpsPayload());
      case "/api/evm/pools":
        return jsonResponse(evmPayload(url.searchParams.get("network") ?? "base"));
      case "/api/collectorcrypt/market":
        return jsonResponse(collectiblesPayload());
      case "/api/solana/pool": {
        const matches =
          url.searchParams.get("pool") === POOL ||
          url.searchParams.get("mint") === MINT;
        return matches
          ? jsonResponse(pumpPoolPayload())
          : jsonResponse({ error: "solana_pool_not_found" }, 404);
      }
      case "/api/pump/flow":
        return jsonResponse(
          flowPayload(
            url.searchParams.get("pool") ?? POOL,
            url.searchParams.get("tf") ?? "5m",
          ),
        );
      case "/api/pump/indicators":
        return jsonResponse(
          indicatorsPayload(
            url.searchParams.get("pool") ?? POOL,
            url.searchParams.get("tf") ?? "5m",
          ),
        );
      case "/api/pump/quote":
        return jsonResponse(
          quotePayload(Number(url.searchParams.get("amountSol") ?? "1")),
        );
      case "/api/sentiment/fear-greed":
        return jsonResponse(sentimentPayload());
      default:
        return jsonResponse({ error: "not_found" }, 404);
    }
  };
}

export function makeTestApi(
  handler: RouteHandler = defaultHandler,
  options: Partial<PlebTradeApiOptions> = {},
): { api: PlebTradeApi; fetchImpl: ReturnType<typeof vi.fn> } {
  const fetchImpl = vi.fn((input: string, init?: RequestInit) =>
    Promise.resolve(handler(new URL(input), init)),
  );
  const api = new PlebTradeApi({
    origin: ORIGIN,
    fetchImpl,
    ...options,
  });
  return { api, fetchImpl };
}

export async function runCommand(
  name: string,
  args: string[],
  handler: RouteHandler = defaultHandler,
  options: Partial<PlebTradeApiOptions> = {},
): Promise<{
  reply: Awaited<ReturnType<typeof executeCommand>>;
  fetchImpl: ReturnType<typeof vi.fn>;
}> {
  const { api, fetchImpl } = makeTestApi(handler, options);
  const request: CommandRequest = { name, args };
  const reply = await executeCommand(request, { api, origin: ORIGIN });
  return { reply, fetchImpl };
}

export function fieldText(reply: {
  fields?: { name: string; value: string }[];
}): string {
  return (reply.fields ?? [])
    .map((field) => `${field.name}\n${field.value}`)
    .join("\n");
}

export function replyText(reply: {
  title: string;
  summary?: string;
  fields?: { name: string; value: string }[];
  footer?: string;
}): string {
  return [reply.title, reply.summary ?? "", fieldText(reply), reply.footer ?? ""].join(
    "\n",
  );
}
