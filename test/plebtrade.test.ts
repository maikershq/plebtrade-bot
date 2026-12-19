import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_ORIGIN,
  normalizePlebTradeOrigin,
  PlebTradeApi,
} from "../src/core/plebtrade";
import {
  POOL,
  MINT,
  address,
  flowPayload,
  jupiterPayload,
  jsonResponse,
  pumpPoolPayload,
  pumpRadarPayload,
  quotePayload,
  sentimentPayload,
} from "./helpers";
import { makeTestApi, marketRoute } from "./command-harness";

describe("pleb.trade origin configuration", () => {
  it("uses a fixed https default and accepts http or https origins only", () => {
    expect(DEFAULT_ORIGIN).toBe("https://pleb.trade");
    expect(normalizePlebTradeOrigin(undefined)).toBe(DEFAULT_ORIGIN);
    expect(normalizePlebTradeOrigin("")).toBe(DEFAULT_ORIGIN);
    expect(normalizePlebTradeOrigin("https://staging.example.test/")).toBe(
      "https://staging.example.test",
    );
    expect(normalizePlebTradeOrigin("http://localhost:8787")).toBe(
      "http://localhost:8787",
    );
  });

  it("rejects non-http protocols, credentials, paths, queries, and fragments", () => {
    for (const origin of [
      "ftp://example.test",
      "file:///etc/passwd",
      "javascript:alert(1)",
      "https://user:pass@example.test",
      "https://example.test/base",
      "https://example.test/?a=1",
      "https://example.test/#x",
      "not a url",
    ]) {
      expect(normalizePlebTradeOrigin(origin)).toBeNull();
    }
  });

  it("fails closed without fetching when the configured origin is invalid", async () => {
    const fetchImpl = vi.fn();
    const api = new PlebTradeApi({
      origin: "ftp://evil.example",
      fetchImpl,
    });

    await expect(api.getSentiment()).rejects.toMatchObject({
      kind: "unavailable",
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("defensive API reads", () => {
  it("reads the Pump radar through a fixed-origin GET and keeps valid rows", async () => {
    const { api, fetchImpl } = makeTestApi();
    const radar = await api.getPumpRadar();

    expect(radar.pools).toHaveLength(6);
    expect(radar.pools[0]).toMatchObject({
      name: "Pool 1 / SOL",
      priceUsd: 0.01234,
      h1BuySharePct: 54.2,
      volumeUsd: { h24: 1_234_567 },
    });
    expect(radar.pools[0]?.priceChangePct.h24).toBe(12.5);
    expect(radar.pools[0]?.transactions.h24).toEqual({
      buys: 600,
      sells: 634,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [input, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    const url = new URL(input);
    expect(url.origin).toBe("https://pleb.trade");
    expect(url.pathname).toBe("/api/pump/radar");
    expect(init.method).toBe("GET");
    expect(init.headers).toEqual({ accept: "application/json" });
    expect(init.redirect).toBe("error");
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("skips malformed rows instead of trusting array contents", async () => {
    const handler = marketRoute({
      "/api/pump/radar": () =>
        jsonResponse(
          pumpRadarPayload([
            pumpPoolPayload(),
            { poolAddress: POOL },
            pumpPoolPayload({ poolAddress: address(9), name: null }),
            pumpPoolPayload({ poolAddress: "not-base58", name: "Bad" }),
          ]),
        ),
    });
    const { api } = makeTestApi(handler);
    const radar = await api.getPumpRadar();

    expect(radar.pools).toHaveLength(1);
    expect(radar.pools[0]?.poolAddress).toBe(POOL);
    expect(radar.pools[0]?.name).toBe("PLEB / SOL");
  });

  it("maps missing optional values to null without inventing zeroes", async () => {
    const handler = marketRoute({
      "/api/pump/radar": () =>
        jsonResponse(
          pumpRadarPayload([
            pumpPoolPayload({
              priceUsd: null,
              fdvUsd: "not-a-number",
              h1BuySharePct: null,
              priceChangePct: { h24: null },
              volumeUsd: "bad",
              transactions: { h24: { buys: "x", sells: 2 } },
            }),
          ]),
        ),
    });
    const { api } = makeTestApi(handler);
    const [pool] = (await api.getPumpRadar()).pools;

    expect(pool?.priceUsd).toBeNull();
    expect(pool?.fdvUsd).toBeNull();
    expect(pool?.h1BuySharePct).toBeNull();
    expect(pool?.priceChangePct.h24).toBeNull();
    expect(pool?.volumeUsd.h24).toBeNull();
    expect(pool?.transactions.h24).toEqual({ buys: null, sells: 2 });
  });

  it("rejects unusable top-level payloads as unavailable", async () => {
    const jupiter = makeTestApi(
      marketRoute({
        "/api/jupiter/tokens": () => jsonResponse({ tokens: "nope" }),
      }),
    );
    await expect(jupiter.api.getJupiterTokens()).rejects.toMatchObject({
      kind: "unavailable",
    });

    const sentiment = makeTestApi(
      marketRoute({
        "/api/sentiment/fear-greed": () => jsonResponse({ value: 62 }),
      }),
    );
    await expect(sentiment.api.getSentiment()).rejects.toMatchObject({
      kind: "unavailable",
    });
  });

  it("preserves null quote fields and validates the response belongs to the request", async () => {
    const { api } = makeTestApi();
    const quote = await api.getQuote(POOL, "1");
    expect(quote.priceImpactPct).toBeNull();
    expect(quote.swapUsdValue).toBeNull();
    expect(quote.outAmountHuman).toBe("1234.5");

    const mismatch = makeTestApi(
      marketRoute({
        "/api/pump/flow": () => jsonResponse(flowPayload(address(5), "1h")),
      }),
    );
    await expect(mismatch.api.getFlow(POOL, "1h")).rejects.toMatchObject({
      kind: "unavailable",
    });

    const badQuote = makeTestApi(
      marketRoute({
        "/api/pump/quote": () =>
          jsonResponse(quotePayload(1, { poolAddress: address(5) })),
      }),
    );
    await expect(badQuote.api.getQuote(POOL, "1")).rejects.toMatchObject({
      kind: "unavailable",
    });
  });

  it("encodes query parameters and keeps the request method GET", async () => {
    const seen: { url: URL; init?: RequestInit }[] = [];
    const handler = marketRoute({
      "/api/jupiter/tokens": (url, init) => {
        seen.push({ url, init });
        return jsonResponse(jupiterPayload(url.searchParams.get("q")));
      },
      "/api/pump/quote": (url, init) => {
        seen.push({ url, init });
        return jsonResponse(quotePayload(Number(url.searchParams.get("amountSol"))));
      },
    });
    const { api } = makeTestApi(handler);

    await api.getJupiterTokens("bonk & sol");
    await api.getQuote(POOL, "2.5");

    expect(seen[0]?.url.pathname).toBe("/api/jupiter/tokens");
    expect(seen[0]?.url.searchParams.get("q")).toBe("bonk & sol");
    expect(seen[0]?.init?.method).toBe("GET");
    expect(seen[1]?.url.pathname).toBe("/api/pump/quote");
    expect(seen[1]?.url.searchParams.get("pool")).toBe(POOL);
    expect(seen[1]?.url.searchParams.get("amountSol")).toBe("2.5");
    expect(seen[1]?.init?.method).toBe("GET");
  });
});

describe("pool resolution", () => {
  it("tries pool first and retries with mint only after a 404", async () => {
    const calls: string[] = [];
    const handler = marketRoute({
      "/api/solana/pool": (url) => {
        calls.push(url.search);
        if (url.searchParams.has("pool")) {
          return jsonResponse({ error: "not_found" }, 404);
        }
        return jsonResponse(pumpPoolPayload());
      },
    });
    const { api } = makeTestApi(handler);

    const pool = await api.resolvePool(MINT);

    expect(calls).toEqual([`?pool=${MINT}`, `?mint=${MINT}`]);
    expect(pool.poolAddress).toBe(POOL);
  });

  it("does not retry a successful pool lookup", async () => {
    const calls: string[] = [];
    const handler = marketRoute({
      "/api/solana/pool": (url) => {
        calls.push(url.search);
        return jsonResponse(pumpPoolPayload());
      },
    });
    const { api } = makeTestApi(handler);

    await api.resolvePool(POOL);

    expect(calls).toEqual([`?pool=${POOL}`]);
  });

  it("does not retry by mint after a 5xx pool lookup", async () => {
    const calls: string[] = [];
    const handler = marketRoute({
      "/api/solana/pool": (url) => {
        calls.push(url.search);
        return jsonResponse({ error: "upstream_secret" }, 500);
      },
    });
    const { api } = makeTestApi(handler);

    const error = await api.resolvePool(MINT).catch((caught: unknown) => caught);

    expect(calls).toHaveLength(1);
    expect(error).toMatchObject({ kind: "unavailable" });
    expect((error as Error).message).not.toContain("upstream_secret");
  });

  it("rejects a pool that does not match the lookup address", async () => {
    const handler = marketRoute({
      "/api/solana/pool": () =>
        jsonResponse(pumpPoolPayload({ poolAddress: address(8) })),
    });
    const { api, fetchImpl } = makeTestApi(handler);

    await expect(api.resolvePool(POOL)).rejects.toMatchObject({
      kind: "unavailable",
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe("cache, coalescing, and timeout", () => {
  it("returns a live cached snapshot and refreshes after the TTL", async () => {
    let now = 1_000;
    const { api, fetchImpl } = makeTestApi(marketRoute(), {
      now: () => now,
      cacheTtlMs: 1_000,
    });

    await api.getSentiment();
    await api.getSentiment();
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    now = 1_999;
    await api.getSentiment();
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    now = 2_000;
    await api.getSentiment();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("evicts the oldest entry when the cache is full", async () => {
    const { api, fetchImpl } = makeTestApi(marketRoute(), {
      now: () => 1_000,
      maxCacheEntries: 2,
      cacheTtlMs: 60_000,
    });

    await api.getEvmPools("base");
    await api.getEvmPools("eth");
    await api.getEvmPools("arbitrum");
    await api.getEvmPools("base");

    expect(fetchImpl).toHaveBeenCalledTimes(4);
  });

  it("coalesces identical in-flight requests", async () => {
    let release: ((response: Response) => void) | undefined;
    let fetches = 0;
    const handler = marketRoute({
      "/api/sentiment/fear-greed": () => {
        fetches += 1;
        return new Promise<Response>((resolve) => {
          release = resolve;
        });
      },
    });
    const { api } = makeTestApi(handler);

    const first = api.getSentiment();
    const second = api.getSentiment();
    await vi.waitFor(() => expect(fetches).toBe(1));
    expect(fetches).toBe(1);

    release?.(jsonResponse(sentimentPayload()));
    const [left, right] = await Promise.all([first, second]);

    expect(left.value).toBe(62);
    expect(right.value).toBe(62);
    expect(fetches).toBe(1);
  });

  it("does not cache failures and retries on a later request", async () => {
    let attempts = 0;
    const handler = marketRoute({
      "/api/sentiment/fear-greed": () => {
        attempts += 1;
        return attempts === 1
          ? jsonResponse({ error: "temporary" }, 503)
          : jsonResponse(sentimentPayload());
      },
    });
    const { api } = makeTestApi(handler);

    await expect(api.getSentiment()).rejects.toMatchObject({
      kind: "unavailable",
    });
    await expect(api.getSentiment()).resolves.toMatchObject({ value: 62 });
    expect(attempts).toBe(2);
  });

  it("aborts a hung request at the hard timeout", async () => {
    const handler = marketRoute({
      "/api/sentiment/fear-greed": () =>
        new Promise<Response>(() => {
          // Deliberately never resolves; the client's race must reject it.
        }),
    });
    const { api } = makeTestApi(handler, { timeoutMs: 20 });
    const startedAt = Date.now();

    await expect(api.getSentiment()).rejects.toMatchObject({
      kind: "unavailable",
    });
    expect(Date.now() - startedAt).toBeLessThan(1_000);
  });
});

describe("upstream failures", () => {
  it("maps 400 and 5xx responses to one generic error without the upstream body", async () => {
    let status = 400;
    const handler = marketRoute({
      "/api/sentiment/fear-greed": () =>
        jsonResponse({ error: "upstream-secret-body" }, status),
    });
    const { api } = makeTestApi(handler);

    for (const nextStatus of [400, 500]) {
      status = nextStatus;
      const error = await api.getSentiment().catch((caught: unknown) => caught);
      expect(error).toMatchObject({ kind: "unavailable" });
      expect((error as Error).message).toBe("Market data is unavailable right now.");
      expect((error as Error).message).not.toContain("upstream-secret-body");
    }
  });

  it("maps unreadable JSON to unavailable", async () => {
    const handler = marketRoute({
      "/api/sentiment/fear-greed": () => new Response("not json", { status: 200 }),
    });
    const { api } = makeTestApi(handler);

    await expect(api.getSentiment()).rejects.toMatchObject({
      kind: "unavailable",
    });
  });
});
