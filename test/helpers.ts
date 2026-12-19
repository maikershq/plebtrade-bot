export const ORIGIN = "https://pleb.trade";
export const TIMESTAMP = "2026-12-19T12:00:00.000Z";
export const MINT = "So11111111111111111111111111111111111111112";
export const POOL = "58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2";
export const OTHER_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

export type RouteHandler = (
  url: URL,
  init?: RequestInit,
) => Response | Promise<Response>;

export type RouteOverrides = Record<string, RouteHandler>;

export function address(seed: number): string {
  return Array.from(
    { length: 44 },
    (_, index) => ALPHABET[(seed * 11 + index * 3) % ALPHABET.length],
  ).join("");
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

export function pumpPoolPayload(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: "pool-1",
    poolAddress: POOL,
    name: "PLEB / SOL",
    tokenAddress: `solana_${MINT}`,
    dexId: "pump-fun",
    poolCreatedAt: TIMESTAMP,
    priceUsd: 0.01234,
    quoteSymbol: "SOL",
    quotePriceUsd: 150,
    fdvUsd: 2_345_678,
    reserveUsd: 500_000,
    priceChangePct: { m5: 0.4, h1: 2.1, h24: 12.5 },
    volumeUsd: { m5: 1200, h1: 20_000, h24: 1_234_567 },
    transactions: {
      m5: { buys: 10, sells: 8 },
      h1: { buys: 22, sells: 20 },
      h24: { buys: 600, sells: 634 },
    },
    h1BuySharePct: 54.2,
    ...overrides,
  };
}

export function pumpRadarPayload(
  pools: Record<string, unknown>[] = Array.from({ length: 6 }, (_, index) =>
    pumpPoolPayload({
      id: `pool-${index + 1}`,
      poolAddress: address(index + 1),
      name: `Pool ${index + 1} / SOL`,
      fdvUsd: 2_000_000 + index * 100_000,
    }),
  ),
): Record<string, unknown> {
  return {
    source: "geckoterminal",
    fetchedAt: TIMESTAMP,
    sampleSize: pools.length,
    pools,
  };
}

export function jupiterTokenPayload(
  index: number,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: index === 0 ? MINT : address(100 + index),
    symbol: index === 0 ? "SOL" : `TOK${index + 1}`,
    name: index === 0 ? "Wrapped SOL" : `Example Token ${index + 1}`,
    iconUrl: null,
    decimals: 9,
    priceUsd: 150 + index,
    mcapUsd: 8_000_000_000 + index * 1_000_000,
    fdvUsd: 8_000_000_000 + index * 1_000_000,
    liquidityUsd: 50_000_000 + index * 1_000_000,
    holderCount: 1000 + index,
    organicScore: 80,
    organicScoreLabel: "High",
    isVerified: true,
    stats1h: {
      priceChangePct: 0.5,
      volumeUsd: 1000,
      buys: 10,
      sells: 9,
    },
    stats24h: {
      priceChangePct: 2.5 + index,
      volumeUsd: 1_234_567 + index * 1000,
      buys: 1000,
      sells: 900,
    },
    firstPoolCreatedAt: TIMESTAMP,
    ...overrides,
  };
}

export function jupiterPayload(query: string | null = null): Record<string, unknown> {
  return {
    source: "jupiter",
    mode: query === null ? "trending" : "search",
    query,
    fetchedAt: TIMESTAMP,
    tokens: Array.from({ length: 6 }, (_, index) => jupiterTokenPayload(index)),
  };
}

export function perpsPayload(): Record<string, unknown> {
  const rows = [
    ["LOW", 10_000_000],
    ["HIGH", 500_000_000],
    ["MID", 100_000_000],
    ["FOURTH", 50_000_000],
    ["FIFTH", 25_000_000],
    ["SIXTH", 5_000_000],
  ] as const;
  const markets = rows.map(([coin, volume], index) => ({
    coin,
    markPx: 100 + index,
    oraclePx: 100 + index,
    prevDayPx: 95 + index,
    change24hPct: 1.25 + index,
    volume24hUsd: volume,
    openInterest: 1000,
    openInterestUsd: 2_000_000 + index,
    fundingHourly: 0.0001,
    fundingHourlyPct: 0.01,
    premiumPct: 0.02,
    maxLeverage: 40,
    szDecimals: 2,
  }));
  return {
    source: "hyperliquid",
    fetchedAt: TIMESTAMP,
    sampleSize: markets.length,
    markets,
    totalVolume24hUsd: 690_000_000,
    totalOpenInterestUsd: 12_000_000,
  };
}

export function evmPayload(network = "base", count = 6): Record<string, unknown> {
  return {
    source: "geckoterminal-evm",
    network,
    fetchedAt: TIMESTAMP,
    sampleSize: count,
    pools: Array.from({ length: count }, (_, index) => ({
      address: `0x${String(index + 1)
        .repeat(40)
        .slice(0, 40)}`,
      name: `EVM Pool ${index + 1}`,
      priceUsd: 1.5 + index,
      change24hPct: 4.2 + index,
      volume24hUsd: 1_000_000 + index * 1000,
      liquidityUsd: 2_000_000 + index * 1000,
      buys24h: 500,
      sells24h: 450,
      dex: index === 0 ? "uniswap-v3" : "aerodrome",
      createdAt: TIMESTAMP,
    })),
  };
}

export function collectiblesPayload(): Record<string, unknown> {
  const items = Array.from({ length: 6 }, (_, index) => ({
    id: `item-${index + 1}`,
    name: `Collectible ${index + 1}`,
    category: index === 0 ? "Pokemon" : "One Piece",
    grade: "10",
    gradingCompany: index === 0 ? "PSA" : "CGC",
    insuredValueUsd: 5_000 + index * 100,
    listingPrice: 1_234.56 + index,
    listingCurrency: "USD",
    blockchain: "solana",
    listedAt: TIMESTAMP,
  }));
  return {
    source: "collectorcrypt",
    fetchedAt: TIMESTAMP,
    query: null,
    sort: "price",
    cursor: null,
    nextCursor: null,
    total: 100,
    sampleSize: items.length,
    items,
  };
}

export function flowPayload(
  poolAddress = POOL,
  timeframe = "5m",
): Record<string, unknown> {
  const read = {
    strategyId: "pump-flow-v0",
    strategyName: "Pump flow read",
    poolAddress,
    timeframe,
    evaluatedAt: "2026-12-19T11:55:00.000Z",
    verdict: "hold",
    strengthPct: 66,
    score: 0.25,
    metrics: {
      h1BuySharePct: 54.2,
      tradeFlowPct: 3.4,
      fiveBarReturnPct: 1.2,
      windowDistancePct: -0.8,
    },
    evidence: Array.from({ length: 6 }, (_, index) => ({
      label: `Evidence ${index + 1}`,
      value: `Observed value ${index + 1}`,
    })),
    invalidatedIf: "A close below 0.0100 on rising sell volume.",
    caveats: [
      "A rule-based summary of recent candles and trades.",
      "Past flow does not predict future returns.",
      "A short window can miss a larger trend.",
      "Thin liquidity can distort every metric.",
    ],
    sample: { candles: 100, trades: 234, windowStart: TIMESTAMP },
  };
  return {
    source: "plebtrade-pump-flow",
    version: 1,
    poolAddress,
    timeframe,
    fetchedAt: "2026-12-19T11:56:00.000Z",
    read,
  };
}

export function indicatorsPayload(
  poolAddress = POOL,
  timeframe = "5m",
): Record<string, unknown> {
  const names = [
    "RSI",
    "MACD",
    "Bollinger Bands",
    "Stochastic",
    "ATR",
    "VWAP",
    "OBV",
    "EMA trend",
  ];
  const groups = [
    "momentum",
    "momentum",
    "volatility",
    "momentum",
    "volatility",
    "trend",
    "volume",
    "trend",
  ];
  const indicators = names.map((name, index) => ({
    id: `indicator-${index}`,
    name,
    group: groups[index],
    value: 50 + index,
    display: `${60 + index} points`,
    signal: index < 3 ? "bullish" : index % 2 === 0 ? "neutral" : "bearish",
    detail: "Detail read",
    values: { primary: 50 + index },
  }));
  return {
    source: "plebtrade-pump-indicators",
    version: 1,
    poolAddress,
    timeframe,
    fetchedAt: "2026-12-19T11:56:00.000Z",
    read: {
      strategyId: "pump-indicators-v0",
      strategyName: "Technical indicator read",
      evaluatedAt: "2026-12-19T11:55:00.000Z",
      sample: { candles: 100, windowStart: TIMESTAMP },
      indicators,
      summary: {
        available: 8,
        bullish: 3,
        bearish: 2,
        neutral: 3,
        lean: "mixed",
        text: "Momentum is mixed across the observed indicators.",
      },
      caveats: [
        "Lagging arithmetic on past candles; research, not advice.",
        "An unavailable indicator is not guessed.",
      ],
    },
  };
}

export function quotePayload(
  amountSol = 1,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    poolAddress: POOL,
    tokenAddress: MINT,
    tokenSymbol: "PLEB",
    tokenDecimals: 9,
    side: "buy",
    amountSol,
    amountLamports: String(Math.round(amountSol * 1_000_000_000)),
    inAmount: String(Math.round(amountSol * 1_000_000_000)),
    outAmount: "1234500000000",
    outAmountHuman: "1234.5",
    minOutAmount: "1228.3275",
    priceImpactPct: null,
    slippageBps: 50,
    routeLabels: ["Pump.fun", "Jupiter"],
    routePercents: [100],
    swapUsdValue: null,
    fetchedAt: "2026-12-19T11:56:00.000Z",
    ...overrides,
  };
}

export function sentimentPayload(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    source: "alternative.me",
    value: 62,
    classification: "Greed",
    timestamp: TIMESTAMP,
    fetchedAt: "2026-12-19T11:56:00.000Z",
    previous: {
      value: 50,
      classification: "Neutral",
      timestamp: "2026-12-18T00:00:00.000Z",
    },
    ...overrides,
  };
}
