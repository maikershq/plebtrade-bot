import { describe, expect, it } from "vitest";
import { OTHER_MINT, MINT, ORIGIN, POOL, jsonResponse } from "./helpers";
import { fieldText, marketRoute, replyText, runCommand } from "./command-harness";

function calls(fetchImpl: { mock: { calls: unknown[][] } }): URL[] {
  return fetchImpl.mock.calls.map(([input]) => new URL(String(input)));
}

describe("help and guidance", () => {
  it("returns the command overview, alias, disclaimer, and public link", async () => {
    for (const name of ["help", "start"]) {
      const { reply, fetchImpl } = await runCommand(name, []);
      const text = replyText(reply);

      expect(reply.title).toBe("pleb.trade Market Desk");
      expect(fetchImpl).not.toHaveBeenCalled();
      expect(reply.summary).toMatch(/read-only market research/i);
      expect(text).toMatch(/not financial or investment advice/i);
      for (const command of [
        "/help",
        "/start",
        "/markets",
        "/token",
        "/search",
        "/flow",
        "/indicators",
        "/quote",
        "/sentiment",
        "/terminal",
      ]) {
        expect(text).toContain(command);
      }
      expect(reply.url).toBe(`${ORIGIN}/`);
      expect(reply.fields).toHaveLength(8);
    }
  });

  it("returns safe usage for an unknown command without touching the network", async () => {
    const { reply, fetchImpl } = await runCommand("bogus", []);

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(reply.title).toBe("Unknown command");
    expect(replyText(reply)).toContain("/help");
  });

  it("rejects extra help arguments as usage without touching the network", async () => {
    const { reply, fetchImpl } = await runCommand("help", ["extra"]);

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(reply.title).toBe("Invalid input");
    expect(replyText(reply)).toContain("/help");
  });
});

describe("market boards", () => {
  it("shows five Pump rows with all requested metrics and a Pump deep link", async () => {
    const { reply, fetchImpl } = await runCommand("markets", []);
    const text = replyText(reply);

    expect(reply.title).toMatch(/Pump radar/i);
    expect(reply.fields).toHaveLength(5);
    expect(reply.url).toBe(`${ORIGIN}/pump`);
    expect(text).toContain("Pool 1 / SOL");
    expect(text).not.toContain("Pool 6 / SOL");
    expect(text).toMatch(/Price \$0\.01234/);
    expect(text).toContain("24h +12.5%");
    expect(text).toContain("Vol $1.23M");
    expect(text).toMatch(/tx 1,234/i);
    expect(text).toContain("1h buys 54.2%");
    expect(text).toMatch(/FDV \$2\.00M/);
    expect(text).toContain("Liq $500,000");
    expect(text).toMatch(/research data, not advice/i);
    expect(calls(fetchImpl).map((url) => url.pathname)).toEqual(["/api/pump/radar"]);
  });

  it("shows five Jupiter trending tokens with price, 24h change, volume, market cap, and mint", async () => {
    const { reply, fetchImpl } = await runCommand("markets", ["jupiter"]);
    const text = fieldText(reply);

    expect(reply.title).toMatch(/Jupiter/i);
    expect(reply.fields).toHaveLength(5);
    expect(reply.url).toBe(`${ORIGIN}/jupiter`);
    expect(text).toContain("SOL · Wrapped SOL");
    expect(text).toContain("24h +2.5%");
    expect(text).toContain("Vol $1.23M");
    expect(text).toContain("MCap $8.00B");
    expect(text).toContain(`Mint: ${MINT}`);
    expect(text).not.toContain("Example Token 6");
    expect(calls(fetchImpl)[0]?.searchParams.has("q")).toBe(false);
  });

  it("shows the five highest-volume perps markets in descending volume order", async () => {
    const { reply } = await runCommand("markets", ["perps"]);
    const text = fieldText(reply);

    expect(reply.title).toMatch(/perps/i);
    expect(reply.fields).toHaveLength(5);
    expect(reply.url).toBe(`${ORIGIN}/hyperliquid`);
    expect(reply.fields?.[0]?.name).toContain("HIGH");
    expect(text).not.toContain("1. LOW");
    expect(text).toContain("Mark $101");
    expect(text).toContain("24h +2.25%");
    expect(text).toContain("Funding (1h) +0.01%");
    expect(text).toContain("OI $2.00M");
    expect(text).toContain("Max 40x");
    expect(text).toContain("Vol $500.00M");
  });

  it("defaults EVM to Base and links the network board with all requested fields", async () => {
    const base = await runCommand("markets", ["evm"]);
    expect(base.reply.url).toBe(`${ORIGIN}/evm?network=base`);
    expect(base.reply.fields).toHaveLength(5);
    expect(fieldText(base.reply)).toContain("EVM Pool 1");
    expect(fieldText(base.reply)).toContain("DEX uniswap-v3");
    expect(fieldText(base.reply)).toContain("Price $1.5");
    expect(fieldText(base.reply)).toContain("24h +4.2%");
    expect(fieldText(base.reply)).toContain("Vol $1.00M");
    expect(fieldText(base.reply)).toContain("Liq $2.00M");
    expect(calls(base.fetchImpl)[0]?.searchParams.get("network")).toBe("base");

    const eth = await runCommand("markets", ["evm", "ETH"]);
    expect(eth.reply.url).toBe(`${ORIGIN}/evm?network=eth`);
    expect(eth.reply.title).toMatch(/Ethereum/);
    expect(calls(eth.fetchImpl)[0]?.searchParams.get("network")).toBe("eth");
  });

  it("shows five CollectorCrypt collectibles sorted by price with the requested fields", async () => {
    const { reply, fetchImpl } = await runCommand("markets", ["collectibles"]);
    const text = fieldText(reply);

    expect(reply.title).toMatch(/CollectorCrypt/i);
    expect(reply.fields).toHaveLength(5);
    expect(reply.url).toBe(`${ORIGIN}/collectorcrypt`);
    expect(text).toContain("List 1,234.56 USD");
    expect(text).toContain("Insured $5,000");
    expect(text).toContain("Grade 10 · PSA");
    expect(text).toContain("Category Pokemon");
    expect(text).not.toContain("Collectible 6");
    expect(calls(fetchImpl)[0]?.searchParams.get("sort")).toBe("price");
  });

  it("reports an empty board gracefully with its deep link", async () => {
    const handler = marketRoute({
      "/api/collectorcrypt/market": () =>
        jsonResponse({
          source: "collectorcrypt",
          fetchedAt: "2026-12-19T12:00:00.000Z",
          items: [],
        }),
    });
    const { reply } = await runCommand("markets", ["collectibles"], handler);

    expect(reply.fields ?? []).toHaveLength(0);
    expect(reply.summary).toMatch(/no .* available/i);
    expect(reply.url).toBe(`${ORIGIN}/collectorcrypt`);
  });

  it("validates board, network pairing, and network whitelist before any request", async () => {
    for (const args of [
      ["stocks"],
      ["pump", "base"],
      ["evm", "polygon"],
      ["evm", "base", "extra"],
    ]) {
      const { reply, fetchImpl } = await runCommand("markets", args);
      expect(fetchImpl).not.toHaveBeenCalled();
      expect(reply.title).toBe("Invalid input");
    }
  });
});

describe("token, search, and terminal lookup", () => {
  it("renders resolved pool statistics with a terminal deep link", async () => {
    const { reply, fetchImpl } = await runCommand("token", [POOL]);
    const text = fieldText(reply);

    expect(reply.title).toBe("PLEB / SOL");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    for (const label of [
      "Price",
      "24h change",
      "24h volume",
      "Liquidity",
      "FDV",
      "1h buy share",
      "DEX",
    ]) {
      expect(text).toContain(label);
    }
    expect(text).toContain("$0.01234");
    expect(text).toContain("+12.5%");
    expect(text).toContain("$1.23M");
    expect(text).toContain("$500,000");
    expect(text).toContain("$2.35M");
    expect(text).toContain("54.2%");
    expect(text).toContain("pump-fun");
    expect(reply.url).toBe(`${ORIGIN}/terminal?pool=${POOL}`);
    expect(reply.footer).toContain(POOL);
    expect(replyText(reply)).toMatch(/not advice/i);
  });

  it("resolves a mint after a pool 404 and still shows the terminal link", async () => {
    const { reply, fetchImpl } = await runCommand("token", [MINT]);
    const requested = calls(fetchImpl);

    expect(requested).toHaveLength(2);
    expect(requested[0]?.searchParams.get("pool")).toBe(MINT);
    expect(requested[1]?.searchParams.get("mint")).toBe(MINT);
    expect(reply.url).toBe(`${ORIGIN}/terminal?pool=${POOL}`);
  });

  it("shows five search results with mint values and per-result terminal links", async () => {
    const { reply, fetchImpl } = await runCommand("search", ["bonk", "sol"]);
    const text = fieldText(reply);

    expect(reply.fields).toHaveLength(5);
    expect(reply.fields?.[0]?.name).toContain("SOL · Wrapped SOL");
    expect(reply.fields?.[0]?.url).toBe(`${ORIGIN}/terminal?mint=${MINT}`);
    expect(text).toContain(`Mint: ${MINT}`);
    expect(text).toContain("Price $150");
    expect(text).toContain("24h +2.5%");
    expect(text).toContain("Liq $50.00M");
    expect(text).toContain("MCap $8.00B");
    expect(reply.url).toBe(`${ORIGIN}/jupiter?q=bonk%20sol`);
    const request = calls(fetchImpl)[0];
    expect(request?.pathname).toBe("/api/jupiter/tokens");
    expect(request?.searchParams.get("q")).toBe("bonk sol");
  });

  it("normalises direct search arguments and reports an empty search gracefully", async () => {
    const handler = marketRoute({
      "/api/jupiter/tokens": () =>
        jsonResponse({
          source: "jupiter",
          mode: "search",
          query: "bonk sol",
          fetchedAt: "2026-12-19T12:00:00.000Z",
          tokens: [],
        }),
    });
    const { reply, fetchImpl } = await runCommand(
      "search",
      ["  bonk\u0000", "sol  "],
      handler,
    );

    expect(reply.title).toBe("No tokens found");
    expect(reply.fields ?? []).toHaveLength(0);
    expect(reply.url).toBe(`${ORIGIN}/jupiter?q=bonk%20sol`);
    expect(calls(fetchImpl)[0]?.searchParams.get("q")).toBe("bonk sol");
  });

  it("rejects bad search queries without a request", async () => {
    for (const args of [[], ["a".repeat(65)], ["\u0000"]]) {
      const { reply, fetchImpl } = await runCommand("search", args);
      expect(fetchImpl).not.toHaveBeenCalled();
      expect(reply.title).toBe("Invalid input");
    }
  });

  it("returns pool name, address, and terminal URL without extra network calls", async () => {
    const { reply, fetchImpl } = await runCommand("terminal", [POOL]);
    const text = fieldText(reply);

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(reply.title).toContain("PLEB / SOL");
    expect(text).toContain("PLEB / SOL");
    expect(text).toContain(POOL);
    expect(reply.url).toBe(`${ORIGIN}/terminal?pool=${POOL}`);
    expect(calls(fetchImpl)[0]?.pathname).toBe("/api/solana/pool");
  });

  it("rejects invalid lookup addresses and extra lookup arguments before fetching", async () => {
    for (const [name, args] of [
      ["token", ["not-an-address"]],
      ["token", []],
      ["terminal", [OTHER_MINT, "extra"]],
      ["terminal", ["1".repeat(31)]],
    ] as const) {
      const { reply, fetchImpl } = await runCommand(name, [...args]);
      expect(fetchImpl).not.toHaveBeenCalled();
      expect(reply.title).toBe("Invalid input");
    }
  });
});
