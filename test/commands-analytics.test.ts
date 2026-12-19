import { describe, expect, it } from "vitest";
import {
  ORIGIN,
  POOL,
  address,
  flowPayload,
  jsonResponse,
  quotePayload,
  sentimentPayload,
} from "./helpers";
import { fieldText, marketRoute, replyText, runCommand } from "./command-harness";

function calls(fetchImpl: { mock: { calls: unknown[][] } }): URL[] {
  return fetchImpl.mock.calls.map(([input]) => new URL(String(input)));
}

describe("flow and indicators", () => {
  it("renders a bounded deterministic flow read with all required evidence", async () => {
    const { reply, fetchImpl } = await runCommand("flow", [POOL]);
    const text = fieldText(reply);

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(calls(fetchImpl)[0]?.pathname).toBe("/api/solana/pool");
    expect(calls(fetchImpl)[1]?.pathname).toBe("/api/pump/flow");
    expect(calls(fetchImpl)[1]?.searchParams.get("pool")).toBe(POOL);
    expect(calls(fetchImpl)[1]?.searchParams.get("tf")).toBe("5m");
    expect(reply.title).toMatch(/Flow read/i);
    expect(reply.title).toContain("PLEB / SOL");
    expect(reply.summary).toMatch(/deterministic rule-based read/i);
    expect(reply.summary).toMatch(/not advice/i);
    for (const label of [
      "Verdict",
      "Strategy",
      "Evidence",
      "Invalidated if",
      "Caveats",
      "Evaluated at",
      "Fetched at",
    ]) {
      expect(text).toContain(label);
    }
    expect(text).toContain("hold");
    expect(text).toContain("66%");
    expect(text).toContain("Score 0.25");
    expect(text).toContain("Pump flow read");
    expect(text).toContain("Evidence 5");
    expect(text).not.toContain("Evidence 6");
    expect(text).toMatch(/1 more/);
    expect(text).toContain("0.0100");
    expect(text).toContain("A rule-based summary of recent candles and trades.");
    expect(text).toContain("Evaluated at");
    expect(text).toContain("2026-12-19T11:55:00.000Z");
    expect(text).toContain("2026-12-19T11:56:00.000Z");
    expect(reply.fields?.length).toBeLessThanOrEqual(8);
    expect(reply.url).toBe(`${ORIGIN}/terminal?pool=${POOL}`);
  });

  it("uses the requested timeframe for flow and validates the whitelist", async () => {
    const { reply, fetchImpl } = await runCommand("flow", [POOL, "4H"]);
    expect(calls(fetchImpl)[1]?.searchParams.get("tf")).toBe("4h");
    expect(reply.title).toContain("4h");

    for (const args of [[POOL, "1d"], [POOL, "5m", "extra"], []]) {
      const invalid = await runCommand("flow", args);
      expect(invalid.fetchImpl).not.toHaveBeenCalled();
      expect(invalid.reply.title).toBe("Invalid input");
    }
  });

  it("renders indicator summary, counts, all eight rows, caveat, timeframe, and terminal link", async () => {
    const { reply, fetchImpl } = await runCommand("indicators", [POOL, "1h"]);
    const text = fieldText(reply);
    const summary = reply.summary ?? "";

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(calls(fetchImpl)[1]?.searchParams.get("tf")).toBe("1h");
    expect(reply.fields).toHaveLength(8);
    for (const row of [
      "RSI",
      "MACD",
      "Bollinger Bands",
      "Stochastic",
      "ATR",
      "VWAP",
      "OBV",
      "EMA trend",
    ]) {
      expect(text).toContain(row);
    }
    expect(text).toContain("60 points · bullish");
    expect(text).toContain("66 points · neutral");
    expect(text).toContain("67 points · bearish");
    expect(summary).toMatch(/mixed/i);
    expect(summary).toContain("Momentum is mixed across the observed indicators.");
    expect(summary).toContain("8 available");
    expect(summary).toContain("3 bullish");
    expect(summary).toContain("2 bearish");
    expect(summary).toContain("3 neutral");
    expect(reply.footer).toContain("Timeframe 1h");
    expect(reply.footer).toContain("Lagging arithmetic on past candles");
    expect(reply.footer).toContain("Evaluated at 2026-12-19T11:55:00.000Z");
    expect(reply.url).toBe(`${ORIGIN}/terminal?pool=${POOL}`);
  });

  it("uses default 5m and rejects invalid indicator arguments", async () => {
    const { fetchImpl } = await runCommand("indicators", [POOL]);
    expect(calls(fetchImpl)[1]?.searchParams.get("tf")).toBe("5m");

    for (const args of [[POOL, "1d"], ["bad"], [POOL, "5m", "extra"]]) {
      const invalid = await runCommand("indicators", args);
      expect(invalid.fetchImpl).not.toHaveBeenCalled();
      expect(invalid.reply.title).toBe("Invalid input");
    }
  });

  it("maps a missing flow or indicator read to a friendly not-found reply", async () => {
    for (const name of ["flow", "indicators"]) {
      const handler = marketRoute({
        [`/api/pump/${name}`]: () => jsonResponse({ error: "not_found" }, 404),
      });
      const { reply } = await runCommand(name, [POOL], handler);

      expect(reply.title).toBe("Not found");
      expect(reply.summary).toMatch(/no .*read is available/i);
    }
  });
});

describe("indicative quote", () => {
  it("renders a quote with nullable fields marked unavailable and an explicit no-order boundary", async () => {
    const { reply, fetchImpl } = await runCommand("quote", [POOL, "1"]);
    const text = fieldText(reply);

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(calls(fetchImpl)[1]?.pathname).toBe("/api/pump/quote");
    expect(calls(fetchImpl)[1]?.searchParams.get("pool")).toBe(POOL);
    expect(calls(fetchImpl)[1]?.searchParams.get("amountSol")).toBe("1");
    expect(reply.title).toMatch(/Indicative quote/i);
    expect(reply.title).toContain("PLEB");
    expect(reply.summary).toMatch(/indicative quote only/i);
    expect(reply.summary).toMatch(/no order, signing, or execution path/i);
    expect(reply.fields).toHaveLength(7);
    for (const label of [
      "Input",
      "Indicative output",
      "Price impact",
      "Slippage",
      "Route",
      "Swap USD value",
      "Fetched at",
    ]) {
      expect(text).toContain(label);
    }
    expect(text).toContain("1 SOL");
    expect(text).toContain("1234.5 PLEB");
    expect(text).toContain("50 bps");
    expect(text).toContain("Pump.fun → Jupiter");
    expect(reply.fields?.find((field) => field.name === "Price impact")?.value).toBe(
      "Unavailable",
    );
    expect(reply.fields?.find((field) => field.name === "Swap USD value")?.value).toBe(
      "Unavailable",
    );
    expect(text).toContain("2026-12-19T11:56:00.000Z");
    expect(reply.url).toBe(`${ORIGIN}/terminal?pool=${POOL}`);
  });

  it("normalises Jupiter's decimal price-impact ratio when rendering the quote", async () => {
    const handler = marketRoute({
      "/api/pump/quote": (url) =>
        jsonResponse(
          quotePayload(Number(url.searchParams.get("amountSol")), {
            priceImpactPct: 0.0001283759,
            swapUsdValue: 150.5,
            routeLabels: ["Raydium"],
          }),
        ),
    });
    const { reply } = await runCommand("quote", [POOL, "2.5"], handler);
    const text = fieldText(reply);

    expect(text).toContain("Price impact\n0.0128%");
    expect(text).toContain("Swap USD value\n$150.5");
    expect(text).toContain("Raydium");
    expect(text).toContain("2.5 SOL");
  });

  it("validates amount range and address before any request", async () => {
    for (const args of [
      [POOL, "0"],
      [POOL, "1000.01"],
      [POOL, "abc"],
      [POOL, "Infinity"],
      [POOL, "1", "extra"],
      ["bad", "1"],
      [POOL],
    ]) {
      const { reply, fetchImpl } = await runCommand("quote", args);
      expect(fetchImpl).not.toHaveBeenCalled();
      expect(reply.title).toBe("Invalid input");
    }
  });
});

describe("sentiment and safe failures", () => {
  it("renders broad-market Fear & Greed with previous reading and fetched time", async () => {
    const { reply } = await runCommand("sentiment", []);
    const text = fieldText(reply);

    expect(reply.title).toBe("Crypto Fear & Greed");
    expect(reply.summary).toMatch(/broad-market third-party sentiment/i);
    expect(reply.summary).toMatch(/not token-specific advice/i);
    expect(text).toContain("62 / 100");
    expect(text).toContain("Classification\nGreed");
    expect(text).toContain("Previous\n50 / 100 · Neutral");
    expect(text).toContain("2026-12-19T11:56:00.000Z");
    expect(reply.url).toBe(`${ORIGIN}/`);
  });

  it("omits the previous field when the provider has no previous reading", async () => {
    const handler = marketRoute({
      "/api/sentiment/fear-greed": () =>
        jsonResponse(sentimentPayload({ previous: null })),
    });
    const { reply } = await runCommand("sentiment", [], handler);

    expect(reply.fields?.some((field) => field.name === "Previous")).toBe(false);
    expect(fieldText(reply)).toContain("62 / 100");
  });

  it("rejects extra sentiment arguments without fetching", async () => {
    const { reply, fetchImpl } = await runCommand("sentiment", ["extra"]);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(reply.title).toBe("Invalid input");
  });

  it("maps an address with no matching pool to a friendly not-found reply", async () => {
    const { reply } = await runCommand("token", [address(77)]);

    expect(reply.title).toBe("Not found");
    expect(reply.summary).toMatch(/no matching token or pool/i);
    expect(replyText(reply)).not.toContain("solana_pool_not_found");
  });

  it("maps API 400/5xx to one generic unavailable reply without the upstream body", async () => {
    let status = 400;
    const handler = marketRoute({
      "/api/pump/radar": () => jsonResponse({ error: "SECRET-UPSTREAM-BODY" }, status),
    });
    status = 502;
    const { reply } = await runCommand("markets", ["pump"], handler);
    const text = replyText(reply);

    expect(reply.title).toBe("Data unavailable");
    expect(reply.summary).toMatch(/try again later/i);
    expect(text).not.toContain("SECRET-UPSTREAM-BODY");
    expect(text).not.toContain("502");
  });

  it("shows n/a for missing optional flow values rather than a number", async () => {
    const payload = flowPayload();
    const read = payload.read as Record<string, unknown>;
    read.score = null;
    const handler = marketRoute({
      "/api/pump/flow": () => jsonResponse(payload),
    });
    const { reply } = await runCommand("flow", [POOL], handler);

    expect(reply.title).toBe("Data unavailable");
  });
});
