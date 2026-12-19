import { describe, expect, it } from "vitest";
import { parseDiscordCommand, parseTelegramText } from "../src/core/parser";
import { MINT, POOL } from "./helpers";

describe("Telegram command parsing", () => {
  it("parses a bare slash command", () => {
    expect(parseTelegramText("/help")).toEqual({
      kind: "command",
      request: { name: "help", args: [] },
    });
  });

  it("strips a bot mention, lowercases the name, and splits arguments", () => {
    expect(parseTelegramText("  /MARKETS@PlebTradeBot   evm   ETH  ")).toEqual({
      kind: "command",
      request: { name: "markets", args: ["evm", "ETH"] },
    });
  });

  it("keeps search words as arguments for the shared command core", () => {
    expect(parseTelegramText("/search  wrapped\n sol ")).toEqual({
      kind: "command",
      request: { name: "search", args: ["wrapped", "sol"] },
    });
  });

  it("treats plain text as a message and blank text as empty", () => {
    expect(parseTelegramText("show me the markets")).toEqual({ kind: "plain" });
    expect(parseTelegramText(" \u0000\n ")).toEqual({ kind: "empty" });
  });

  it("turns a bare slash into an unknown command request", () => {
    expect(parseTelegramText("/")).toEqual({
      kind: "command",
      request: { name: "", args: [] },
    });
  });

  it("does not treat an inline slash as a command", () => {
    expect(parseTelegramText("please /help")).toEqual({ kind: "plain" });
  });
});

describe("Discord command parsing", () => {
  it("maps named options into the shared positional grammar", () => {
    expect(
      parseDiscordCommand({
        name: "flow",
        options: [
          { name: "timeframe", type: 3, value: "1h" },
          { name: "address", type: 3, value: MINT },
        ],
      }),
    ).toEqual({ name: "flow", args: [MINT, "1h"] });
  });

  it("maps markets and quote options and turns finite numbers into strings", () => {
    expect(
      parseDiscordCommand({
        name: "markets",
        options: [
          { name: "network", type: 3, value: "eth" },
          { name: "board", type: 3, value: "evm" },
        ],
      }),
    ).toEqual({ name: "markets", args: ["evm", "eth"] });
    expect(
      parseDiscordCommand({
        name: "quote",
        options: [
          { name: "address", type: 3, value: POOL },
          { name: "amount", type: 10, value: 0.5 },
        ],
      }),
    ).toEqual({ name: "quote", args: [POOL, "0.5"] });
  });

  it("normalises option text and retains the order used by the setup script", () => {
    expect(
      parseDiscordCommand({
        name: "search",
        options: [{ name: "query", type: 3, value: "  bonk\u0000sol " }],
      }),
    ).toEqual({ name: "search", args: ["bonk sol"] });
  });

  it("allows omitted options but marks extra options for command validation", () => {
    expect(parseDiscordCommand({ name: "help" })).toEqual({
      name: "help",
      args: [],
    });
    expect(
      parseDiscordCommand({
        name: "help",
        options: [{ name: "bogus", type: 3, value: "x" }],
      }),
    ).toEqual({ name: "help", args: ["x"] });
  });

  it("rejects malformed payloads and duplicate known options", () => {
    expect(parseDiscordCommand(null)).toBeNull();
    expect(parseDiscordCommand({ name: "help", options: "nope" })).toBeNull();
    expect(
      parseDiscordCommand({
        name: "help",
        options: [{ name: "board", type: 3 }],
      }),
    ).toBeNull();
    expect(
      parseDiscordCommand({
        name: "markets",
        options: [
          { name: "board", type: 3, value: "evm" },
          { name: "board", type: 3, value: "pump" },
        ],
      }),
    ).toBeNull();
    expect(
      parseDiscordCommand({
        name: "quote",
        options: [{ name: "amount", type: 10, value: Number.NaN }],
      }),
    ).toBeNull();
  });
});
