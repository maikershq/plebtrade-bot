export const COMMAND_USAGE: Record<string, string> = {
  help: "/help",
  start: "/help",
  markets: "/markets [pump|jupiter|perps|evm|collectibles] [network]",
  token: "/token <mint-or-pool>",
  search: "/search <query>",
  flow: "/flow <pool-or-mint> [5m|15m|1h|4h]",
  indicators: "/indicators <pool-or-mint> [5m|15m|1h|4h]",
  quote: "/quote <pool-or-mint> <amountSol>",
  sentiment: "/sentiment",
  terminal: "/terminal <mint-or-pool>",
};

export function usageFor(command: string): string {
  return COMMAND_USAGE[command] ?? "/help";
}
