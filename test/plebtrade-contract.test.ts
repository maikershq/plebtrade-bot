import { describe, expect, it, vi } from "vitest";
import { PlebTradeApi } from "../src/core/plebtrade";
import { POOL, jsonResponse, quotePayload } from "./helpers";
import { makeTestApi, marketRoute } from "./command-harness";

describe("quote percentage normalization", () => {
  it("converts Jupiter's decimal price-impact ratio to percent at the contract boundary", async () => {
    const { api } = makeTestApi(
      marketRoute({
        "/api/pump/quote": () =>
          jsonResponse(quotePayload(1, { priceImpactPct: 0.0001283759 })),
      }),
    );

    const quote = await api.getQuote(POOL, "1");

    expect(quote.priceImpactPct).toBeCloseTo(0.01283759, 8);
  });

  it("turns a non-finite percentage result into unavailable instead of forwarding it", async () => {
    const { api } = makeTestApi(
      marketRoute({
        "/api/pump/quote": () =>
          jsonResponse(quotePayload(1, { priceImpactPct: 1e308 })),
      }),
    );

    const quote = await api.getQuote(POOL, "1");

    expect(quote.priceImpactPct).toBeNull();
  });
});

describe("redirect containment", () => {
  it("sets redirect:error on the API GET and maps a blocked redirect to unavailable", async () => {
    let seenInit: RequestInit | undefined;
    const fetchImpl = vi.fn((_input: string, init?: RequestInit) => {
      seenInit = init;
      return Promise.reject(new TypeError("redirect blocked"));
    });
    const api = new PlebTradeApi({ origin: "https://pleb.trade", fetchImpl });

    await expect(api.getSentiment()).rejects.toMatchObject({
      kind: "unavailable",
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(seenInit?.redirect).toBe("error");
  });
});
