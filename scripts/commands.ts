export interface TelegramBotCommand {
  command: string;
  description: string;
}

export const telegramCommands: TelegramBotCommand[] = [
  {
    command: "start",
    description: "Open the read-only pleb.trade market desk guide.",
  },
  {
    command: "help",
    description: "Show commands, scope, and disclaimer.",
  },
  {
    command: "markets",
    description: "Show top 5 rows from a market board.",
  },
  {
    command: "token",
    description: "Look up a Solana token or pool by address.",
  },
  {
    command: "search",
    description: "Search Jupiter tokens (up to 5 results).",
  },
  {
    command: "flow",
    description: "Show the deterministic rule-based flow read.",
  },
  {
    command: "indicators",
    description: "Show eight technical indicators and their summary.",
  },
  {
    command: "quote",
    description: "Show an indicative quote for 0.01-1000 SOL.",
  },
  {
    command: "sentiment",
    description: "Show broad-market Fear & Greed sentiment.",
  },
  {
    command: "terminal",
    description: "Resolve a pool and return its terminal link.",
  },
];

export interface DiscordCommandChoice {
  name: string;
  value: string;
}

export interface DiscordStringOption {
  type: 3;
  name: string;
  description: string;
  required?: boolean;
  min_length?: number;
  max_length?: number;
  choices?: DiscordCommandChoice[];
}

export interface DiscordCommandDefinition {
  type: 1;
  name: string;
  description: string;
  options?: DiscordStringOption[];
}

const BOARD_CHOICES: DiscordCommandChoice[] = [
  { name: "Pump", value: "pump" },
  { name: "Jupiter", value: "jupiter" },
  { name: "Perps", value: "perps" },
  { name: "EVM", value: "evm" },
  { name: "Collectibles", value: "collectibles" },
];

const NETWORK_CHOICES: DiscordCommandChoice[] = [
  { name: "Base", value: "base" },
  { name: "Ethereum", value: "eth" },
  { name: "Arbitrum", value: "arbitrum" },
  { name: "Optimism", value: "optimism" },
];

const TIMEFRAME_CHOICES: DiscordCommandChoice[] = [
  { name: "5 minutes", value: "5m" },
  { name: "15 minutes", value: "15m" },
  { name: "1 hour", value: "1h" },
  { name: "4 hours", value: "4h" },
];

function addressOption(description: string): DiscordStringOption {
  return {
    type: 3,
    name: "address",
    description,
    required: true,
    min_length: 32,
    max_length: 44,
  };
}

function timeframeOption(): DiscordStringOption {
  return {
    type: 3,
    name: "timeframe",
    description: "Candle timeframe (default: 5m).",
    required: false,
    choices: TIMEFRAME_CHOICES,
  };
}

export const discordCommands: DiscordCommandDefinition[] = [
  {
    type: 1,
    name: "help",
    description: "Show the read-only market desk commands and safety notes.",
  },
  {
    type: 1,
    name: "markets",
    description: "Show top 5 rows from a pleb.trade market board.",
    options: [
      {
        type: 3,
        name: "board",
        description: "Market board (default: pump).",
        required: false,
        choices: BOARD_CHOICES,
      },
      {
        type: 3,
        name: "network",
        description: "EVM network; only valid with board=evm (default: base).",
        required: false,
        choices: NETWORK_CHOICES,
      },
    ],
  },
  {
    type: 1,
    name: "token",
    description: "Look up a Solana token or pool by address.",
    options: [addressOption("Solana mint or pool address (base58, 32-44 chars).")],
  },
  {
    type: 1,
    name: "search",
    description: "Search Jupiter tokens and show up to 5 matches.",
    options: [
      {
        type: 3,
        name: "query",
        description: "Token symbol, name, or mint (1-64 chars).",
        required: true,
        min_length: 1,
        max_length: 64,
      },
    ],
  },
  {
    type: 1,
    name: "flow",
    description: "Read the deterministic rule-based flow summary for a pool.",
    options: [
      addressOption("Solana mint or pool address (base58, 32-44 chars)."),
      timeframeOption(),
    ],
  },
  {
    type: 1,
    name: "indicators",
    description: "Read the eight technical indicators for a pool.",
    options: [
      addressOption("Solana mint or pool address (base58, 32-44 chars)."),
      timeframeOption(),
    ],
  },
  {
    type: 1,
    name: "quote",
    description: "Show an indicative read-only quote for a SOL amount.",
    options: [
      addressOption("Solana mint or pool address (base58, 32-44 chars)."),
      {
        type: 3,
        name: "amount",
        description: "Amount in SOL, from 0.01 to 1000.",
        required: true,
        min_length: 1,
        max_length: 24,
      },
    ],
  },
  {
    type: 1,
    name: "sentiment",
    description: "Show the broad-market Fear & Greed sentiment reading.",
  },
  {
    type: 1,
    name: "terminal",
    description: "Resolve a pool and return its pleb.trade terminal link.",
    options: [addressOption("Solana mint or pool address (base58, 32-44 chars).")],
  },
];
