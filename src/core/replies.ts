import type { BotReply } from "./model";

export class CommandInputError extends Error {
  constructor(
    message: string,
    public readonly usage?: string,
  ) {
    super(message);
    this.name = "CommandInputError";
  }
}

const HELP_FIELDS = [
  {
    name: "Help and start",
    value: "/help, /start\nShow this overview and the command list.",
  },
  {
    name: "Markets",
    value:
      "/markets [pump|jupiter|perps|evm|collectibles] [network]\nTop 5 rows per board. EVM network defaults to base.",
  },
  {
    name: "Token and terminal",
    value: "/token <mint-or-pool>\n/terminal <mint-or-pool>",
  },
  {
    name: "Search",
    value: "/search <query>\nUp to 5 Jupiter token matches.",
  },
  {
    name: "Flow",
    value:
      "/flow <pool-or-mint> [5m|15m|1h|4h]\nDeterministic rule-based read; default 5m.",
  },
  {
    name: "Indicators",
    value:
      "/indicators <pool-or-mint> [5m|15m|1h|4h]\nEight technical rows; default 5m.",
  },
  {
    name: "Quote",
    value:
      "/quote <pool-or-mint> <amountSol>\nIndicative quote for 0.01-1000 SOL; no order path.",
  },
  {
    name: "Sentiment",
    value: "/sentiment\nBroad-market crypto Fear & Greed.",
  },
];

export function helpReply(origin: string): BotReply {
  return {
    title: "pleb.trade Market Desk",
    summary:
      "Public, read-only market research for Telegram and Discord. Data research only, not financial or investment advice. This bot cannot connect a wallet, sign transactions, place orders, or execute trades.",
    fields: HELP_FIELDS.map((field) => ({ ...field })),
    footer: "Data research, not advice. Source: pleb.trade",
    url: `${origin}/`,
  };
}

export function unknownCommandReply(origin: string): BotReply {
  return {
    title: "Unknown command",
    summary:
      "That command is not part of this read-only desk. Use /help for the command list.",
    fields: [{ name: "Usage", value: "/help" }],
    url: `${origin}/`,
  };
}

export function plainMessageReply(origin: string): BotReply {
  return {
    title: "Command-only desk",
    summary:
      "This bot responds to slash commands. Use /help to see the read-only market research commands.",
    url: `${origin}/`,
  };
}

export function invalidInputReply(
  origin: string,
  detail: string,
  usage?: string,
): BotReply {
  return {
    title: "Invalid input",
    summary: detail,
    fields: [{ name: "Usage", value: usage ?? "Use /help for the command list." }],
    footer: "Use /help for the full command list.",
    url: `${origin}/`,
  };
}

export function notFoundReply(origin: string, message: string): BotReply {
  return {
    title: "Not found",
    summary: message,
    footer: "Check the address or use /search to find a market.",
    url: `${origin}/`,
  };
}

export function unavailableReply(origin: string): BotReply {
  return {
    title: "Data unavailable",
    summary: "pleb.trade market data is unavailable right now. Please try again later.",
    footer: "No upstream details were included.",
    url: `${origin}/`,
  };
}

export function unexpectedErrorReply(origin: string): BotReply {
  return {
    title: "Something went wrong",
    summary: "The market desk could not complete that request. Please try again later.",
    url: `${origin}/`,
  };
}
