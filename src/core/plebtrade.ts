import { parseFlow, parseIndicators } from "./analysis-contracts";
import {
  parseCollectibles,
  parseEvmPools,
  parseJupiterTokens,
  parsePerpMarkets,
  parsePumpPool,
  parsePumpRadar,
  parseQuote,
  parseSentiment,
  type Collectible,
  type EvmPool,
  type FlowRead,
  type IndicatorsRead,
  type JupiterToken,
  type PerpMarket,
  type PumpPool,
  type PumpRadar,
  type QuoteRead,
  type SentimentRead,
} from "./contracts";
import type { EvmNetwork, Timeframe } from "./validation";

export type { Collectible, EvmPool, FlowRead, IndicatorsRead, JupiterToken };
export type { PerpMarket, PumpPool, PumpRadar, QuoteRead, SentimentRead };

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export type PlebTradeErrorKind = "not_found" | "unavailable";

export const DEFAULT_ORIGIN = "https://pleb.trade";
export const REQUEST_TIMEOUT_MS = 8_000;
export const CACHE_TTL_MS = 25_000;
export const CACHE_MAX_ENTRIES = 100;

const NOT_FOUND_MESSAGE = "No matching data was found.";
const UNAVAILABLE_MESSAGE = "Market data is unavailable right now.";
const POOL_NOT_FOUND_MESSAGE = "No matching token or pool was found for that address.";
const FLOW_NOT_FOUND_MESSAGE =
  "No flow read is available for that pool and timeframe yet.";
const INDICATORS_NOT_FOUND_MESSAGE =
  "No indicator read is available for that pool and timeframe yet.";
const QUOTE_NOT_FOUND_MESSAGE =
  "No indicative quote is available for that pool and amount right now.";

export class PlebTradeError extends Error {
  constructor(
    public readonly kind: PlebTradeErrorKind,
    message: string,
  ) {
    super(message);
    this.name = "PlebTradeError";
  }
}

export interface PlebTradeApiOptions {
  origin?: string;
  fetchImpl?: FetchLike;
  now?: () => number;
  cacheTtlMs?: number;
  maxCacheEntries?: number;
  timeoutMs?: number;
}

export function normalizePlebTradeOrigin(raw: string | undefined): string | null {
  if (raw === undefined || raw.trim() === "") return DEFAULT_ORIGIN;
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.username !== "" || url.password !== "") return null;
    if (url.pathname !== "/" || url.search !== "" || url.hash !== "") return null;
    return url.origin;
  } catch {
    return null;
  }
}

interface CacheEntry {
  value: unknown;
  expiresAt: number;
}

/**
 * Read-only client for the public same-origin pleb.trade API. It never uses a
 * user-supplied origin, only issues GET requests, and bounds cache memory.
 */
export class PlebTradeApi {
  readonly origin: string;
  private readonly originConfigured: boolean;
  private readonly fetchImpl: FetchLike;
  private readonly now: () => number;
  private readonly cacheTtlMs: number;
  private readonly maxCacheEntries: number;
  private readonly timeoutMs: number;
  private readonly cache = new Map<string, CacheEntry>();
  private readonly inFlight = new Map<string, Promise<unknown>>();

  constructor(options: PlebTradeApiOptions = {}) {
    const origin = normalizePlebTradeOrigin(options.origin);
    this.originConfigured = origin !== null;
    this.origin = origin ?? DEFAULT_ORIGIN;
    this.fetchImpl =
      options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
    this.now = options.now ?? (() => Date.now());
    this.cacheTtlMs = Math.max(0, options.cacheTtlMs ?? CACHE_TTL_MS);
    this.maxCacheEntries = Math.max(
      1,
      Math.floor(options.maxCacheEntries ?? CACHE_MAX_ENTRIES),
    );
    this.timeoutMs = Math.max(1, options.timeoutMs ?? REQUEST_TIMEOUT_MS);
  }

  private buildUrl(path: string, params?: Readonly<Record<string, string>>): string {
    const url = new URL(path, this.origin);
    if (params !== undefined) {
      for (const [key, value] of Object.entries(params)) {
        url.searchParams.set(key, value);
      }
    }
    return url.toString();
  }

  private async requestJson(url: string, notFoundMessage: string): Promise<unknown> {
    if (!this.originConfigured) {
      throw new PlebTradeError("unavailable", UNAVAILABLE_MESSAGE);
    }
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new PlebTradeError("unavailable", UNAVAILABLE_MESSAGE));
      }, this.timeoutMs);
    });
    try {
      let response: Response;
      try {
        response = await Promise.race([
          this.fetchImpl(url, {
            method: "GET",
            redirect: "error",
            headers: { accept: "application/json" },
            signal: controller.signal,
          }),
          timeout,
        ]);
      } catch (error) {
        if (error instanceof PlebTradeError) throw error;
        throw new PlebTradeError("unavailable", UNAVAILABLE_MESSAGE);
      }
      if (response.status === 404) {
        throw new PlebTradeError("not_found", notFoundMessage);
      }
      if (!response.ok) {
        throw new PlebTradeError("unavailable", UNAVAILABLE_MESSAGE);
      }
      try {
        return await Promise.race([response.json(), timeout]);
      } catch (error) {
        if (error instanceof PlebTradeError) throw error;
        throw new PlebTradeError("unavailable", UNAVAILABLE_MESSAGE);
      }
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  private async cachedJson(
    path: string,
    params: Readonly<Record<string, string>> | undefined,
    notFoundMessage: string,
  ): Promise<unknown> {
    const url = this.buildUrl(path, params);
    const now = this.now();
    const cached = this.cache.get(url);
    if (cached !== undefined && cached.expiresAt > now) {
      this.cache.delete(url);
      this.cache.set(url, cached);
      return cached.value;
    }
    if (cached !== undefined) this.cache.delete(url);

    const pending = this.inFlight.get(url);
    if (pending !== undefined) return pending;

    const request = this.requestJson(url, notFoundMessage)
      .then((value) => {
        this.cache.set(url, { value, expiresAt: now + this.cacheTtlMs });
        while (this.cache.size > this.maxCacheEntries) {
          const oldest = this.cache.keys().next().value;
          if (oldest === undefined) break;
          this.cache.delete(oldest);
        }
        return value;
      })
      .finally(() => {
        this.inFlight.delete(url);
      });
    this.inFlight.set(url, request);
    return request;
  }

  private failUnavailable(): never {
    throw new PlebTradeError("unavailable", UNAVAILABLE_MESSAGE);
  }

  async getPumpRadar(): Promise<PumpRadar> {
    const payload = await this.cachedJson(
      "/api/pump/radar",
      undefined,
      NOT_FOUND_MESSAGE,
    );
    return parsePumpRadar(payload) ?? this.failUnavailable();
  }

  async getJupiterTokens(query?: string): Promise<JupiterToken[]> {
    const payload = await this.cachedJson(
      "/api/jupiter/tokens",
      query === undefined ? undefined : { q: query },
      NOT_FOUND_MESSAGE,
    );
    return parseJupiterTokens(payload) ?? this.failUnavailable();
  }

  async getPerpMarkets(): Promise<PerpMarket[]> {
    const payload = await this.cachedJson(
      "/api/hyperliquid/markets",
      undefined,
      NOT_FOUND_MESSAGE,
    );
    return parsePerpMarkets(payload) ?? this.failUnavailable();
  }

  async getEvmPools(network: EvmNetwork): Promise<EvmPool[]> {
    const payload = await this.cachedJson(
      "/api/evm/pools",
      { network },
      NOT_FOUND_MESSAGE,
    );
    return parseEvmPools(payload) ?? this.failUnavailable();
  }

  async getCollectibles(): Promise<Collectible[]> {
    const payload = await this.cachedJson(
      "/api/collectorcrypt/market",
      { sort: "price" },
      NOT_FOUND_MESSAGE,
    );
    return parseCollectibles(payload) ?? this.failUnavailable();
  }

  async getSolanaPool(address: string, lookup: "pool" | "mint"): Promise<PumpPool> {
    const payload = await this.cachedJson(
      "/api/solana/pool",
      lookup === "pool" ? { pool: address } : { mint: address },
      POOL_NOT_FOUND_MESSAGE,
    );
    const pool = parsePumpPool(payload);
    if (pool === null) this.failUnavailable();
    if (lookup === "pool" && pool.poolAddress !== address) {
      this.failUnavailable();
    }
    if (lookup === "mint" && pool.tokenAddress !== address) {
      this.failUnavailable();
    }
    return pool;
  }

  async resolvePool(address: string): Promise<PumpPool> {
    try {
      return await this.getSolanaPool(address, "pool");
    } catch (error) {
      if (error instanceof PlebTradeError && error.kind === "not_found") {
        return this.getSolanaPool(address, "mint");
      }
      throw error;
    }
  }

  async getFlow(poolAddress: string, timeframe: Timeframe): Promise<FlowRead> {
    const payload = await this.cachedJson(
      "/api/pump/flow",
      { pool: poolAddress, tf: timeframe },
      FLOW_NOT_FOUND_MESSAGE,
    );
    return parseFlow(payload, poolAddress, timeframe) ?? this.failUnavailable();
  }

  async getIndicators(
    poolAddress: string,
    timeframe: Timeframe,
  ): Promise<IndicatorsRead> {
    const payload = await this.cachedJson(
      "/api/pump/indicators",
      { pool: poolAddress, tf: timeframe },
      INDICATORS_NOT_FOUND_MESSAGE,
    );
    return parseIndicators(payload, poolAddress, timeframe) ?? this.failUnavailable();
  }

  async getQuote(poolAddress: string, amountSol: string): Promise<QuoteRead> {
    const payload = await this.cachedJson(
      "/api/pump/quote",
      { pool: poolAddress, amountSol },
      QUOTE_NOT_FOUND_MESSAGE,
    );
    return parseQuote(payload, poolAddress) ?? this.failUnavailable();
  }

  async getSentiment(): Promise<SentimentRead> {
    const payload = await this.cachedJson(
      "/api/sentiment/fear-greed",
      undefined,
      NOT_FOUND_MESSAGE,
    );
    return parseSentiment(payload) ?? this.failUnavailable();
  }
}
