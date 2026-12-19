import { isSolanaAddress, type Timeframe } from "./validation";

export type JsonRecord = Record<string, unknown>;

export interface PumpMetricSet {
  m5: number | null;
  h1: number | null;
  h24: number | null;
}

export interface PumpPool {
  poolAddress: string;
  name: string;
  tokenAddress: string | null;
  dexId: string | null;
  priceUsd: number | null;
  priceChangePct: PumpMetricSet;
  volumeUsd: PumpMetricSet;
  transactions: {
    h24: { buys: number | null; sells: number | null };
  };
  h1BuySharePct: number | null;
  fdvUsd: number | null;
  reserveUsd: number | null;
}

export interface PumpRadar {
  fetchedAt: string | null;
  pools: PumpPool[];
}

export interface JupiterToken {
  mint: string;
  symbol: string;
  name: string;
  priceUsd: number | null;
  change24hPct: number | null;
  volume24hUsd: number | null;
  mcapUsd: number | null;
  liquidityUsd: number | null;
}

export interface PerpMarket {
  coin: string;
  markPx: number | null;
  change24hPct: number | null;
  volume24hUsd: number | null;
  fundingHourlyPct: number | null;
  openInterestUsd: number | null;
  maxLeverage: number | null;
}

export interface EvmPool {
  address: string;
  name: string;
  priceUsd: number | null;
  change24hPct: number | null;
  volume24hUsd: number | null;
  liquidityUsd: number | null;
  dex: string | null;
}

export interface Collectible {
  name: string;
  category: string | null;
  grade: string | null;
  gradingCompany: string | null;
  insuredValueUsd: number | null;
  listingPrice: number | null;
  listingCurrency: string | null;
}

export interface FlowRead {
  poolAddress: string;
  timeframe: Timeframe;
  strategyName: string;
  evaluatedAt: string;
  fetchedAt: string;
  verdict: string;
  strengthPct: number;
  score: number;
  evidence: { label: string; value: string }[];
  invalidatedIf: string;
  caveats: string[];
}

export interface IndicatorRow {
  name: string;
  display: string;
  signal: string;
}

export interface IndicatorsRead {
  poolAddress: string;
  timeframe: Timeframe;
  evaluatedAt: string | null;
  fetchedAt: string;
  summary: {
    lean: string;
    text: string;
    available: number;
    bullish: number;
    bearish: number;
    neutral: number;
  };
  indicators: IndicatorRow[];
  caveats: string[];
}

export interface QuoteRead {
  poolAddress: string;
  tokenSymbol: string;
  amountSol: number;
  outAmountHuman: string;
  /**
   * Price impact in percent. Jupiter supplies a decimal ratio, so the contract
   * reader multiplies it by 100 and uses null when no finite percentage exists.
   */
  priceImpactPct: number | null;
  slippageBps: number;
  routeLabels: string[];
  swapUsdValue: number | null;
  fetchedAt: string;
}

export interface SentimentRead {
  value: number;
  classification: string;
  previous: { value: number; classification: string } | null;
  fetchedAt: string;
}

const NUMERIC_TEXT = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

export function record(value: unknown): JsonRecord | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as JsonRecord)
    : null;
}

export function text(value: unknown, maxLength = 1000): string | null {
  return typeof value === "string" ? value.slice(0, maxLength) : null;
}

export function presentText(value: unknown, maxLength = 1000): string | null {
  const result = text(value, maxLength);
  return result !== null && result.trim().length > 0 ? result : null;
}

export function finite(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed.length > 0 && NUMERIC_TEXT.test(trimmed)) {
      const parsed = Number(trimmed);
      return Number.isFinite(parsed) ? parsed : null;
    }
  }
  return null;
}

export function count(value: unknown): number | null {
  const parsed = finite(value);
  return parsed !== null && Number.isInteger(parsed) && parsed >= 0 ? parsed : null;
}

export function timestamp(value: unknown): string | null {
  return typeof value === "string" &&
    value.length > 0 &&
    !Number.isNaN(Date.parse(value))
    ? value
    : null;
}

export function strings(value: unknown, maxItems = 100): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .slice(0, maxItems)
    .map((item) => text(item, 2000))
    .filter((item): item is string => item !== null && item.trim().length > 0);
}

function metricSet(value: unknown): PumpMetricSet {
  const metrics = record(value);
  return {
    m5: finite(metrics?.m5),
    h1: finite(metrics?.h1),
    h24: finite(metrics?.h24),
  };
}

function mintFromTokenAddress(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const mint = value.startsWith("solana_") ? value.slice(7) : value;
  return isSolanaAddress(mint) ? mint : null;
}

export function parsePumpPool(value: unknown): PumpPool | null {
  const row = record(value);
  if (row === null) return null;
  if (!isSolanaAddress(row.poolAddress)) return null;
  const name = presentText(row.name, 300);
  if (name === null) return null;
  const transactions = record(row.transactions);
  const h24 = record(transactions?.h24);
  return {
    poolAddress: row.poolAddress,
    name,
    tokenAddress: mintFromTokenAddress(row.tokenAddress),
    dexId: presentText(row.dexId, 80),
    priceUsd: finite(row.priceUsd),
    priceChangePct: metricSet(row.priceChangePct),
    volumeUsd: metricSet(row.volumeUsd),
    transactions: {
      h24: { buys: count(h24?.buys), sells: count(h24?.sells) },
    },
    h1BuySharePct: finite(row.h1BuySharePct),
    fdvUsd: finite(row.fdvUsd),
    reserveUsd: finite(row.reserveUsd),
  };
}

export function parsePumpRadar(value: unknown): PumpRadar | null {
  const row = record(value);
  if (row === null || !Array.isArray(row.pools)) return null;
  const pools = row.pools
    .map(parsePumpPool)
    .filter((pool): pool is PumpPool => pool !== null);
  return { fetchedAt: timestamp(row.fetchedAt), pools };
}

export function parseJupiterTokens(value: unknown): JupiterToken[] | null {
  const row = record(value);
  if (row === null || !Array.isArray(row.tokens)) return null;
  const tokens: JupiterToken[] = [];
  for (const rawToken of row.tokens) {
    const token = record(rawToken);
    if (token === null || !isSolanaAddress(token.id)) continue;
    const symbol = presentText(token.symbol, 64);
    if (symbol === null) continue;
    const stats = record(token.stats24h);
    tokens.push({
      mint: token.id,
      symbol,
      name: presentText(token.name, 160) ?? symbol,
      priceUsd: finite(token.priceUsd),
      change24hPct: finite(stats?.priceChangePct),
      volume24hUsd: finite(stats?.volumeUsd),
      mcapUsd: finite(token.mcapUsd),
      liquidityUsd: finite(token.liquidityUsd),
    });
  }
  return tokens;
}

export function parsePerpMarkets(value: unknown): PerpMarket[] | null {
  const row = record(value);
  if (row === null || !Array.isArray(row.markets)) return null;
  const markets: PerpMarket[] = [];
  for (const rawMarket of row.markets) {
    const market = record(rawMarket);
    if (market === null) continue;
    const coin = presentText(market.coin, 64);
    if (coin === null) continue;
    markets.push({
      coin,
      markPx: finite(market.markPx),
      change24hPct: finite(market.change24hPct),
      volume24hUsd: finite(market.volume24hUsd),
      fundingHourlyPct: finite(market.fundingHourlyPct),
      openInterestUsd: finite(market.openInterestUsd),
      maxLeverage: finite(market.maxLeverage),
    });
  }
  return markets;
}

export function parseEvmPools(value: unknown): EvmPool[] | null {
  const row = record(value);
  if (row === null || !Array.isArray(row.pools)) return null;
  const pools: EvmPool[] = [];
  for (const rawPool of row.pools) {
    const pool = record(rawPool);
    if (pool === null) continue;
    const address = presentText(pool.address, 128);
    if (address === null) continue;
    pools.push({
      address,
      name: presentText(pool.name, 160) ?? address,
      priceUsd: finite(pool.priceUsd),
      change24hPct: finite(pool.change24hPct),
      volume24hUsd: finite(pool.volume24hUsd),
      liquidityUsd: finite(pool.liquidityUsd),
      dex: presentText(pool.dex, 80),
    });
  }
  return pools;
}

export function parseCollectibles(value: unknown): Collectible[] | null {
  const row = record(value);
  if (row === null || !Array.isArray(row.items)) return null;
  const items: Collectible[] = [];
  for (const rawItem of row.items) {
    const item = record(rawItem);
    if (item === null) continue;
    const name = presentText(item.name, 240);
    if (name === null) continue;
    items.push({
      name,
      category: presentText(item.category, 80),
      grade: presentText(item.grade, 80),
      gradingCompany: presentText(item.gradingCompany, 80),
      insuredValueUsd: finite(item.insuredValueUsd),
      listingPrice: finite(item.listingPrice),
      listingCurrency: presentText(item.listingCurrency, 24),
    });
  }
  return items;
}

export function parseQuote(value: unknown, poolAddress: string): QuoteRead | null {
  const row = record(value);
  if (row === null || row.poolAddress !== poolAddress) return null;
  const tokenSymbol = presentText(row.tokenSymbol, 80);
  const outAmountHuman = presentText(row.outAmountHuman, 200);
  const fetchedAt = timestamp(row.fetchedAt);
  const amountSol = finite(row.amountSol);
  const slippageBps = finite(row.slippageBps);
  if (
    tokenSymbol === null ||
    outAmountHuman === null ||
    fetchedAt === null ||
    amountSol === null ||
    slippageBps === null
  ) {
    return null;
  }
  const priceImpactRatio = finite(row.priceImpactPct);
  const priceImpactPct = priceImpactRatio === null ? null : priceImpactRatio * 100;
  return {
    poolAddress,
    tokenSymbol,
    amountSol,
    outAmountHuman,
    priceImpactPct:
      priceImpactPct !== null && Number.isFinite(priceImpactPct)
        ? priceImpactPct
        : null,
    slippageBps,
    routeLabels: strings(row.routeLabels, 20),
    swapUsdValue: finite(row.swapUsdValue),
    fetchedAt,
  };
}

export function parseSentiment(value: unknown): SentimentRead | null {
  const row = record(value);
  if (row === null) return null;
  const sentimentValue = finite(row.value);
  const classification = presentText(row.classification, 64);
  const fetchedAt = timestamp(row.fetchedAt);
  if (
    sentimentValue === null ||
    sentimentValue < 0 ||
    sentimentValue > 100 ||
    classification === null ||
    fetchedAt === null
  ) {
    return null;
  }
  const previous = record(row.previous);
  const previousValue = finite(previous?.value);
  const previousClassification = presentText(previous?.classification, 64);
  return {
    value: sentimentValue,
    classification,
    previous:
      previousValue !== null && previousClassification !== null
        ? { value: previousValue, classification: previousClassification }
        : null,
    fetchedAt,
  };
}
