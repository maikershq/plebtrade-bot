import { describe, expect, it } from "vitest";
import {
  isSolanaAddress,
  normalizeInput,
  normalizeQuery,
  parseAmountSol,
  parseBoard,
  parseNetwork,
  parseTimeframe,
} from "../src/core/validation";
import { MINT, POOL } from "./helpers";

describe("Solana address validation", () => {
  it("accepts base58 addresses between 32 and 44 characters", () => {
    expect(isSolanaAddress(MINT)).toBe(true);
    expect(isSolanaAddress(POOL)).toBe(true);
    expect(isSolanaAddress("1".repeat(32))).toBe(true);
    expect(isSolanaAddress("1".repeat(44))).toBe(true);
  });

  it("rejects wrong lengths, non-base58 characters, and non-strings", () => {
    expect(isSolanaAddress("1".repeat(31))).toBe(false);
    expect(isSolanaAddress("1".repeat(45))).toBe(false);
    expect(isSolanaAddress(`${MINT}0`)).toBe(false);
    expect(isSolanaAddress(`${MINT.slice(0, -1)}l`)).toBe(false);
    expect(isSolanaAddress("")).toBe(false);
    expect(isSolanaAddress(null)).toBe(false);
    expect(isSolanaAddress(42)).toBe(false);
  });
});

describe("user input normalisation", () => {
  it("replaces control characters and collapses whitespace", () => {
    expect(normalizeInput("  hello\u0000\n world\t ")).toBe("hello world");
    expect(normalizeInput("a\u200bb\u202ec")).toBe("a b c");
  });

  it("normalises a bounded search query", () => {
    expect(normalizeQuery("  SOL   bonk ")).toBe("SOL bonk");
    expect(normalizeQuery("x\u0000y")).toBe("x y");
    expect(normalizeQuery("a".repeat(64))).toBe("a".repeat(64));
  });

  it("rejects empty and overlong queries after normalisation", () => {
    expect(normalizeQuery("   ")).toBeNull();
    expect(normalizeQuery("\u0000\n")).toBeNull();
    expect(normalizeQuery("a".repeat(65))).toBeNull();
    expect(normalizeQuery(` ${"a".repeat(64)} `)).toBe("a".repeat(64));
  });
});

describe("command whitelists", () => {
  it("defaults and validates market boards case-insensitively", () => {
    expect(parseBoard(undefined)).toBe("pump");
    expect(parseBoard("EVM")).toBe("evm");
    expect(parseBoard("collectibles")).toBe("collectibles");
    expect(parseBoard("stocks")).toBeNull();
    expect(parseBoard("pump extra")).toBeNull();
  });

  it("defaults and validates EVM networks", () => {
    expect(parseNetwork(undefined)).toBe("base");
    expect(parseNetwork("ETH")).toBe("eth");
    expect(parseNetwork("arbitrum")).toBe("arbitrum");
    expect(parseNetwork("optimism")).toBe("optimism");
    expect(parseNetwork("polygon")).toBeNull();
    expect(parseNetwork("ethereum")).toBeNull();
  });

  it("defaults and validates timeframes", () => {
    expect(parseTimeframe(undefined)).toBe("5m");
    expect(parseTimeframe("15m")).toBe("15m");
    expect(parseTimeframe("1H")).toBe("1h");
    expect(parseTimeframe("4h")).toBe("4h");
    expect(parseTimeframe("1d")).toBeNull();
    expect(parseTimeframe("1h extra")).toBeNull();
  });
});

describe("SOL amount validation", () => {
  it("canonicalises finite amounts inside the inclusive range", () => {
    expect(parseAmountSol("0.01")).toBe("0.01");
    expect(parseAmountSol("1000")).toBe("1000");
    expect(parseAmountSol("1e2")).toBe("100");
    expect(parseAmountSol(".5")).toBe("0.5");
    expect(parseAmountSol("+2.50")).toBe("2.5");
  });

  it("rounds accepted numeric input to upstream precision", () => {
    expect(parseAmountSol("0.0100000004")).toBe("0.01");
    expect(parseAmountSol("1.2345678901")).toBe("1.23456789");
  });

  it("rejects out-of-range, non-finite, and non-numeric text", () => {
    for (const bad of [
      "",
      "0",
      "0.009",
      "1000.0001",
      "-1",
      "NaN",
      "Infinity",
      "abc",
      "1,5",
      "1e309",
    ]) {
      expect(parseAmountSol(bad)).toBeNull();
    }
  });
});
