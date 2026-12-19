import type { CommandContext } from "./context";
import type { BotReply, CommandRequest, ReplyField } from "./model";
import type {
  Collectible,
  EvmPool,
  JupiterToken,
  PerpMarket,
  PumpPool,
} from "./plebtrade";
import {
  cleanDynamic,
  formatInteger,
  formatNumber,
  formatPercent,
  formatUsd,
} from "./format";
import { inputError } from "./command-helpers";
import {
  EVM_NETWORK_LABELS,
  normalizeInput,
  parseBoard,
  parseNetwork,
  type EvmNetwork,
  type MarketBoard,
} from "./validation";

function boardLink(board: MarketBoard, network: EvmNetwork, origin: string): string {
  switch (board) {
    case "pump":
      return `${origin}/pump`;
    case "jupiter":
      return `${origin}/jupiter`;
    case "perps":
      return `${origin}/hyperliquid`;
    case "evm":
      return `${origin}/evm?network=${encodeURIComponent(network)}`;
    case "collectibles":
      return `${origin}/collectorcrypt`;
  }
}

function txSummary(pool: PumpPool): string {
  const buys = pool.transactions.h24.buys;
  const sells = pool.transactions.h24.sells;
  if (buys === null || sells === null) return "n/a";
  return `${formatInteger(buys + sells)} (B ${formatInteger(buys)} / S ${formatInteger(sells)})`;
}

function pumpFields(pools: readonly PumpPool[]): ReplyField[] {
  return pools.slice(0, 5).map((pool, index) => ({
    name: `${index + 1}. ${cleanDynamic(pool.name, 80)}`,
    value: [
      `Price ${formatUsd(pool.priceUsd)} · 24h ${formatPercent(pool.priceChangePct.h24)}`,
      `Vol ${formatUsd(pool.volumeUsd.h24)} · tx ${txSummary(pool)}`,
      `1h buys ${formatPercent(pool.h1BuySharePct, { sign: false })} · FDV ${formatUsd(pool.fdvUsd)} · Liq ${formatUsd(pool.reserveUsd)}`,
    ].join("\n"),
  }));
}

function jupiterFields(tokens: readonly JupiterToken[]): ReplyField[] {
  return tokens.slice(0, 5).map((token, index) => ({
    name: `${index + 1}. ${cleanDynamic(token.symbol, 30)} · ${cleanDynamic(token.name, 70)}`,
    value: [
      `Price ${formatUsd(token.priceUsd)} · 24h ${formatPercent(token.change24hPct)}`,
      `Vol ${formatUsd(token.volume24hUsd)} · MCap ${formatUsd(token.mcapUsd)} · Liq ${formatUsd(token.liquidityUsd)}`,
      `Mint: ${token.mint}`,
    ].join("\n"),
  }));
}

function comparePerpsByVolume(left: PerpMarket, right: PerpMarket): number {
  const leftVolume = left.volume24hUsd;
  const rightVolume = right.volume24hUsd;
  if (leftVolume === rightVolume) return left.coin.localeCompare(right.coin);
  if (leftVolume === null) return 1;
  if (rightVolume === null) return -1;
  return rightVolume - leftVolume;
}

function perpFields(markets: readonly PerpMarket[]): ReplyField[] {
  return [...markets]
    .sort(comparePerpsByVolume)
    .slice(0, 5)
    .map((market, index) => ({
      name: `${index + 1}. ${cleanDynamic(market.coin, 40)}`,
      value: [
        `Mark ${formatUsd(market.markPx)} · 24h ${formatPercent(market.change24hPct)} · Vol ${formatUsd(market.volume24hUsd)}`,
        `Funding (1h) ${formatPercent(market.fundingHourlyPct, { digits: 4 })} · OI ${formatUsd(market.openInterestUsd)} · Max ${market.maxLeverage === null ? "n/a" : `${formatNumber(market.maxLeverage, 0)}x`}`,
      ].join("\n"),
    }));
}

function evmFields(pools: readonly EvmPool[]): ReplyField[] {
  return pools.slice(0, 5).map((pool, index) => ({
    name: `${index + 1}. ${cleanDynamic(pool.name, 80)}`,
    value: [
      `Price ${formatUsd(pool.priceUsd)} · 24h ${formatPercent(pool.change24hPct)} · DEX ${cleanDynamic(pool.dex, 60) || "n/a"}`,
      `Vol ${formatUsd(pool.volume24hUsd)} · Liq ${formatUsd(pool.liquidityUsd)}`,
    ].join("\n"),
  }));
}

function collectibleFields(items: readonly Collectible[]): ReplyField[] {
  return items.slice(0, 5).map((item, index) => ({
    name: `${index + 1}. ${cleanDynamic(item.name, 80)}`,
    value: [
      `List ${formatNumber(item.listingPrice, 2)} ${cleanDynamic(item.listingCurrency, 16) || "n/a"}`,
      `Insured ${formatUsd(item.insuredValueUsd)}`,
      `Grade ${cleanDynamic(item.grade, 30) || "n/a"} · ${cleanDynamic(item.gradingCompany, 30) || "n/a"}`,
      `Category ${cleanDynamic(item.category, 40) || "n/a"}`,
    ].join("\n"),
  }));
}

function emptyBoardReply(
  board: MarketBoard,
  network: EvmNetwork,
  origin: string,
  title: string,
): BotReply {
  return {
    title,
    summary:
      "No rows are available on this board right now. Data research, not advice.",
    footer: "Data research, not advice.",
    url: boardLink(board, network, origin),
  };
}

export async function runMarkets(
  request: CommandRequest,
  context: CommandContext,
): Promise<BotReply> {
  const rawArgs = request.args.map((arg) => normalizeInput(arg));
  if (rawArgs.length > 2) {
    inputError(
      "markets",
      "Too many arguments. Provide at most a board and an EVM network.",
    );
  }
  const firstArg = rawArgs[0];
  const board = parseBoard(firstArg);
  if (board === null) {
    inputError("markets", "Board must be pump, jupiter, perps, evm, or collectibles.");
  }
  if (board !== "evm" && rawArgs[1] !== undefined) {
    inputError("markets", "The network option is only valid with the evm board.");
  }
  const network = board === "evm" ? parseNetwork(rawArgs[1]) : "base";
  if (network === null) {
    inputError("markets", "Network must be base, eth, arbitrum, or optimism.");
  }

  const origin = context.origin;
  const link = boardLink(board, network, origin);
  const description = "Data research, not advice.";

  if (board === "pump") {
    const radar = await context.api.getPumpRadar();
    const fields = pumpFields(radar.pools);
    if (fields.length === 0) {
      return emptyBoardReply(board, network, origin, "Pump radar · top 5");
    }
    return {
      title: "Pump radar · top 5",
      summary: `Top 5 pools from the pleb.trade Pump radar. ${description}`,
      fields,
      footer: "Research data, not advice. Missing fields are shown as n/a.",
      url: link,
    };
  }

  if (board === "jupiter") {
    const tokens = await context.api.getJupiterTokens();
    const fields = jupiterFields(tokens);
    if (fields.length === 0) {
      return emptyBoardReply(board, network, origin, "Jupiter tokens · top 5");
    }
    return {
      title: "Jupiter tokens · top 5",
      summary: `Top 5 Jupiter tokens from the pleb.trade trending board. ${description}`,
      fields,
      footer: "Research data, not advice. Missing fields are shown as n/a.",
      url: link,
    };
  }

  if (board === "perps") {
    const markets = await context.api.getPerpMarkets();
    const fields = perpFields(markets);
    if (fields.length === 0) {
      return emptyBoardReply(
        board,
        network,
        origin,
        "Hyperliquid perps · top 5 by 24h volume",
      );
    }
    return {
      title: "Hyperliquid perps · top 5 by 24h volume",
      summary: `Top 5 Hyperliquid perps markets by 24h volume from pleb.trade. ${description}`,
      fields,
      footer: "Research data, not advice. Missing fields are shown as n/a.",
      url: link,
    };
  }

  if (board === "evm") {
    const pools = await context.api.getEvmPools(network);
    const fields = evmFields(pools);
    const label = EVM_NETWORK_LABELS[network];
    if (fields.length === 0) {
      return emptyBoardReply(board, network, origin, `EVM pools · ${label} · top 5`);
    }
    return {
      title: `EVM pools · ${label} · top 5`,
      summary: `Top 5 ${label} pools from the pleb.trade EVM board. ${description}`,
      fields,
      footer: "Research data, not advice. Missing fields are shown as n/a.",
      url: link,
    };
  }

  const items = await context.api.getCollectibles();
  const fields = collectibleFields(items);
  if (fields.length === 0) {
    return emptyBoardReply(
      board,
      network,
      origin,
      "CollectorCrypt · top 5 by listing price",
    );
  }
  return {
    title: "CollectorCrypt · top 5 by listing price",
    summary: `Top 5 CollectorCrypt collectibles from the pleb.trade board. ${description}`,
    fields,
    footer: "Research data, not advice. Missing fields are shown as n/a.",
    url: link,
  };
}
