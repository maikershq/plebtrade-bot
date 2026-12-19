import type { CommandRequest } from "./model";
import { normalizeInput } from "./validation";

export type TelegramTextParse =
  { kind: "empty" } | { kind: "plain" } | { kind: "command"; request: CommandRequest };

export function parseTelegramText(raw: string): TelegramTextParse {
  const text = normalizeInput(raw);
  if (text.length === 0) return { kind: "empty" };
  if (!text.startsWith("/")) return { kind: "plain" };

  const [token = "", ...args] = text.split(" ");
  const withoutSlash = token.slice(1);
  const mentionIndex = withoutSlash.indexOf("@");
  const rawName =
    mentionIndex >= 0 ? withoutSlash.slice(0, mentionIndex) : withoutSlash;
  const name = rawName.toLowerCase();
  const validName = /^[a-z0-9_]+$/.test(name) ? name : "";
  return { kind: "command", request: { name: validName, args } };
}

const DISCORD_OPTION_ORDER: Record<string, readonly string[]> = {
  help: [],
  markets: ["board", "network"],
  token: ["address"],
  search: ["query"],
  flow: ["address", "timeframe"],
  indicators: ["address", "timeframe"],
  quote: ["address", "amount"],
  sentiment: [],
  terminal: ["address"],
};

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function optionValue(value: unknown): string | null {
  if (typeof value === "string") return normalizeInput(value);
  if (typeof value === "number" && Number.isFinite(value)) {
    return normalizeInput(String(value));
  }
  return null;
}

/**
 * Map Discord's named application-command options to the shared positional
 * grammar. Unknown command names pass through so the command core can return
 * safe usage. Malformed option shapes return null.
 */
export function parseDiscordCommand(data: unknown): CommandRequest | null {
  const command = record(data);
  if (command === null || typeof command.name !== "string") return null;
  const name = normalizeInput(command.name).toLowerCase();
  if (name.length === 0 || name.length > 64) return null;

  const rawOptions = command.options;
  if (rawOptions !== undefined && !Array.isArray(rawOptions)) return null;
  const options = (rawOptions ?? []) as unknown[];
  const order = DISCORD_OPTION_ORDER[name];
  const ordered = new Map<string, string>();
  const extras: string[] = [];
  const allValues: string[] = [];

  for (const rawOption of options) {
    const option = record(rawOption);
    if (option === null || typeof option.name !== "string") return null;
    const optionName = normalizeInput(option.name).toLowerCase();
    const value = optionValue(option.value);
    if (optionName.length === 0 || value === null) return null;
    allValues.push(value);
    if (order === undefined) continue;
    if (order.includes(optionName)) {
      if (ordered.has(optionName)) return null;
      ordered.set(optionName, value);
    } else {
      extras.push(value);
    }
  }

  if (order === undefined) return { name, args: allValues };
  const args: string[] = [];
  for (const optionName of order) {
    const value = ordered.get(optionName);
    if (value !== undefined) args.push(value);
  }
  args.push(...extras);
  return { name, args };
}
