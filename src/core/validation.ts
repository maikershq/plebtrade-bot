export const MARKET_BOARDS = [
  "pump",
  "jupiter",
  "perps",
  "evm",
  "collectibles",
] as const;
export type MarketBoard = (typeof MARKET_BOARDS)[number];

export const EVM_NETWORKS = ["base", "eth", "arbitrum", "optimism"] as const;
export type EvmNetwork = (typeof EVM_NETWORKS)[number];

export const EVM_NETWORK_LABELS: Record<EvmNetwork, string> = {
  base: "Base",
  eth: "Ethereum",
  arbitrum: "Arbitrum",
  optimism: "Optimism",
};

export const TIMEFRAMES = ["5m", "15m", "1h", "4h"] as const;
export type Timeframe = (typeof TIMEFRAMES)[number];

const BASE58_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const CONTROL_CHARACTERS =
  // eslint-disable-next-line no-control-regex -- these code points are intentionally replaced.
  /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g;
const NUMERIC_INPUT = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

export function normalizeInput(value: string): string {
  return value.replace(CONTROL_CHARACTERS, " ").replace(/\s+/g, " ").trim();
}

export function isSolanaAddress(value: unknown): value is string {
  return typeof value === "string" && BASE58_ADDRESS.test(value);
}

export function normalizeQuery(value: string): string | null {
  if (typeof value !== "string") return null;
  const normalized = normalizeInput(value);
  if (normalized.length === 0 || normalized.length > 64) return null;
  return normalized;
}

export function parseBoard(raw: string | undefined): MarketBoard | null {
  if (raw === undefined) return "pump";
  const normalized = normalizeInput(raw).toLowerCase();
  return (MARKET_BOARDS as readonly string[]).includes(normalized)
    ? (normalized as MarketBoard)
    : null;
}

export function parseNetwork(raw: string | undefined): EvmNetwork | null {
  if (raw === undefined) return "base";
  const normalized = normalizeInput(raw).toLowerCase();
  return (EVM_NETWORKS as readonly string[]).includes(normalized)
    ? (normalized as EvmNetwork)
    : null;
}

export function parseTimeframe(raw: string | undefined): Timeframe | null {
  if (raw === undefined) return "5m";
  const normalized = normalizeInput(raw).toLowerCase();
  return (TIMEFRAMES as readonly string[]).includes(normalized)
    ? (normalized as Timeframe)
    : null;
}

/**
 * Convert a finite numeric SOL amount in [0.01, 1000] to the canonical decimal
 * string accepted by the pleb.trade quote API (at most nine decimal places).
 */
export function parseAmountSol(raw: string): string | null {
  const value = normalizeInput(raw);
  if (value.length === 0 || !NUMERIC_INPUT.test(value)) return null;
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0.01 || amount > 1000) return null;
  let fixed = amount.toFixed(9);
  if (fixed.includes(".")) {
    fixed = fixed.replace(/0+$/, "").replace(/\.$/, "");
  }
  return fixed;
}
