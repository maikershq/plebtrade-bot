import type { PlebTradeApi } from "./plebtrade";

export interface CommandContext {
  api: PlebTradeApi;
  /** Validated public origin used for generated links. */
  origin: string;
}
