import { assertArgumentCount, inputError } from "./command-helpers";
import type { CommandContext } from "./context";
import { cleanDynamic, formatPercent, formatUsd } from "./format";
import type { BotReply, CommandRequest } from "./model";
import { isSolanaAddress, normalizeQuery } from "./validation";

function requireAddress(command: string, raw: string | undefined): string {
  if (!isSolanaAddress(raw)) {
    inputError(
      command,
      "That is not a valid Solana address. Use a base58 mint or pool address (32-44 characters).",
    );
  }
  return raw;
}

function terminalLink(origin: string, poolAddress: string): string {
  return `${origin}/terminal?pool=${encodeURIComponent(poolAddress)}`;
}

export async function runToken(
  request: CommandRequest,
  context: CommandContext,
): Promise<BotReply> {
  assertArgumentCount("token", request.args, 1, 1);
  const identifier = requireAddress("token", request.args[0]);
  const pool = await context.api.resolvePool(identifier);
  const url = terminalLink(context.origin, pool.poolAddress);

  return {
    title: cleanDynamic(pool.name, 140) || "Token pool",
    summary:
      "Read-only pool statistics for the resolved Solana pool. Data research, not advice.",
    fields: [
      { name: "Price", value: formatUsd(pool.priceUsd) },
      { name: "24h change", value: formatPercent(pool.priceChangePct.h24) },
      { name: "24h volume", value: formatUsd(pool.volumeUsd.h24) },
      { name: "Liquidity", value: formatUsd(pool.reserveUsd) },
      { name: "FDV", value: formatUsd(pool.fdvUsd) },
      {
        name: "1h buy share",
        value: formatPercent(pool.h1BuySharePct, { sign: false }),
      },
      { name: "DEX", value: cleanDynamic(pool.dexId, 80) || "n/a" },
    ],
    footer: `Pool ${pool.poolAddress}. Research data, not advice.`,
    url,
  };
}

export async function runTerminal(
  request: CommandRequest,
  context: CommandContext,
): Promise<BotReply> {
  assertArgumentCount("terminal", request.args, 1, 1);
  const identifier = requireAddress("terminal", request.args[0]);
  const pool = await context.api.resolvePool(identifier);
  const url = terminalLink(context.origin, pool.poolAddress);

  return {
    title: `Terminal · ${cleanDynamic(pool.name, 90) || "Solana pool"}`,
    summary:
      "Open the read-only pleb.trade terminal for this resolved pool. Data research, not advice.",
    fields: [
      { name: "Name", value: cleanDynamic(pool.name, 140) || "n/a" },
      { name: "Pool address", value: pool.poolAddress },
    ],
    footer:
      "Research data, not advice. No order, signing, or execution path is provided.",
    url,
  };
}

export async function runSearch(
  request: CommandRequest,
  context: CommandContext,
): Promise<BotReply> {
  if (request.args.length === 0) {
    inputError("search", "Provide a token symbol, name, or mint to search for.");
  }
  const query = normalizeQuery(request.args.join(" "));
  if (query === null) {
    inputError("search", "Use a search query of 1-64 characters.");
  }
  const url = `${context.origin}/jupiter?q=${encodeURIComponent(query)}`;
  const tokens = (await context.api.getJupiterTokens(query)).slice(0, 5);
  if (tokens.length === 0) {
    return {
      title: "No tokens found",
      summary: `No Jupiter tokens matched "${cleanDynamic(query, 64)}" on the pleb.trade search. Try a shorter symbol or name. Research data, not advice.`,
      footer: "Research data, not advice.",
      url,
    };
  }

  return {
    title: "Jupiter token search · top 5",
    summary: `Top 5 Jupiter token matches for "${cleanDynamic(query, 64)}". Data research, not advice.`,
    fields: tokens.map((token, index) => ({
      name: `${index + 1}. ${cleanDynamic(token.symbol, 30)} · ${cleanDynamic(token.name, 70)}`,
      value: [
        `Price ${formatUsd(token.priceUsd)} · 24h ${formatPercent(token.change24hPct)}`,
        `Liq ${formatUsd(token.liquidityUsd)} · MCap ${formatUsd(token.mcapUsd)}`,
        `Mint: ${token.mint}`,
      ].join("\n"),
      url: `${context.origin}/terminal?mint=${encodeURIComponent(token.mint)}`,
    })),
    footer: "Research data, not advice. Each result links to its terminal.",
    url,
  };
}
