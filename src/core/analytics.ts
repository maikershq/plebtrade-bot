import { assertArgumentCount, inputError, noArguments } from "./command-helpers";
import type { CommandContext } from "./context";
import { cleanDynamic, formatNumber, formatTime, formatUsd } from "./format";
import type { BotReply, CommandRequest } from "./model";
import { isSolanaAddress, parseAmountSol, parseTimeframe } from "./validation";

function requireAddress(command: string, raw: string | undefined): string {
  if (!isSolanaAddress(raw)) {
    inputError(
      command,
      "That is not a valid Solana address. Use a base58 mint or pool address (32-44 characters).",
    );
  }
  return raw;
}

function resolveTimeframe(
  command: string,
  raw: string | undefined,
): "5m" | "15m" | "1h" | "4h" {
  const timeframe = parseTimeframe(raw);
  if (timeframe === null) {
    inputError(command, "Timeframe must be 5m, 15m, 1h, or 4h.");
  }
  return timeframe;
}

function poolArguments(
  command: string,
  request: CommandRequest,
): { address: string; timeframe: "5m" | "15m" | "1h" | "4h" } {
  assertArgumentCount(command, request.args, 1, 2);
  return {
    address: requireAddress(command, request.args[0]),
    timeframe: resolveTimeframe(command, request.args[1]),
  };
}

function evidenceValue(rows: readonly { label: string; value: string }[]): string {
  const shown = rows.slice(0, 5).map((row) => {
    const label = cleanDynamic(row.label, 60) || "Evidence";
    const value = cleanDynamic(row.value, 150) || "n/a";
    return `• ${label}: ${value}`;
  });
  if (rows.length > 5) shown.push(`… ${rows.length - 5} more`);
  return shown.length > 0 ? shown.join("\n") : "n/a";
}

function caveatsValue(caveats: readonly string[]): string {
  const shown = caveats.slice(0, 3).map((caveat) => {
    const text = cleanDynamic(caveat, 200) || "n/a";
    return `• ${text}`;
  });
  if (caveats.length > 3) shown.push(`… ${caveats.length - 3} more`);
  return shown.length > 0 ? shown.join("\n") : "n/a";
}

export async function runFlow(
  request: CommandRequest,
  context: CommandContext,
): Promise<BotReply> {
  const { address, timeframe } = poolArguments("flow", request);
  const pool = await context.api.resolvePool(address);
  const flow = await context.api.getFlow(pool.poolAddress, timeframe);

  return {
    title: `Flow read · ${cleanDynamic(pool.name, 70) || "Solana pool"} · ${flow.timeframe}`,
    summary: `Deterministic rule-based read from recent candles and trade flow for ${cleanDynamic(pool.name, 80) || "this pool"}. Research only, not advice. Pool: ${pool.poolAddress}.`,
    fields: [
      {
        name: "Verdict",
        value: `${cleanDynamic(flow.verdict, 40)} · strength ${formatNumber(flow.strengthPct, 2)}% · Score ${formatNumber(flow.score, 2)}`,
      },
      { name: "Strategy", value: cleanDynamic(flow.strategyName, 160) },
      { name: "Evidence", value: evidenceValue(flow.evidence) },
      {
        name: "Invalidated if",
        value: cleanDynamic(flow.invalidatedIf, 600),
      },
      { name: "Caveats", value: caveatsValue(flow.caveats) },
      { name: "Evaluated at", value: formatTime(flow.evaluatedAt) },
      { name: "Fetched at", value: formatTime(flow.fetchedAt) },
    ],
    footer:
      "Rule-based and deterministic: the same inputs give the same read. Not advice.",
    url: `${context.origin}/terminal?pool=${encodeURIComponent(pool.poolAddress)}`,
  };
}

export async function runIndicators(
  request: CommandRequest,
  context: CommandContext,
): Promise<BotReply> {
  const { address, timeframe } = poolArguments("indicators", request);
  const pool = await context.api.resolvePool(address);
  const read = await context.api.getIndicators(pool.poolAddress, timeframe);
  const caveat = read.caveats[0]
    ? cleanDynamic(read.caveats[0], 300)
    : "No additional caveat was supplied.";
  const rows = read.indicators.slice(0, 8);
  const shownNote =
    read.indicators.length > 8
      ? ` Showing the first 8 of ${read.indicators.length} rows.`
      : "";

  return {
    title: `Indicators · ${cleanDynamic(pool.name, 70) || "Solana pool"} · ${read.timeframe}`,
    summary: [
      `Technical indicator read for ${read.timeframe}. Research, not advice.`,
      `Lean: ${cleanDynamic(read.summary.lean, 40)} · ${cleanDynamic(read.summary.text, 260)}`,
      `Counts: ${read.summary.available} available · ${read.summary.bullish} bullish · ${read.summary.bearish} bearish · ${read.summary.neutral} neutral`,
    ].join("\n"),
    fields: rows.map((row, index) => ({
      name: `${index + 1}. ${cleanDynamic(row.name, 60)}`,
      value: `${cleanDynamic(row.display, 90)} · ${cleanDynamic(row.signal, 40)}`,
    })),
    footer: `Timeframe ${read.timeframe} · Evaluated at ${formatTime(read.evaluatedAt)}.${shownNote} Caveat: ${caveat}`,
    url: `${context.origin}/terminal?pool=${encodeURIComponent(pool.poolAddress)}`,
  };
}

export async function runQuote(
  request: CommandRequest,
  context: CommandContext,
): Promise<BotReply> {
  assertArgumentCount("quote", request.args, 2, 2);
  const address = requireAddress("quote", request.args[0]);
  const amountSol = parseAmountSol(request.args[1] ?? "");
  if (amountSol === null) {
    inputError("quote", "Amount must be a finite number from 0.01 to 1000 SOL.");
  }
  const pool = await context.api.resolvePool(address);
  const quote = await context.api.getQuote(pool.poolAddress, amountSol);
  const route =
    quote.routeLabels
      .map((label) => cleanDynamic(label, 60))
      .filter((label) => label.length > 0)
      .join(" → ") || "n/a";
  const priceImpact =
    quote.priceImpactPct === null
      ? "Unavailable"
      : `${formatNumber(quote.priceImpactPct, 4)}%`;
  const swapUsdValue =
    quote.swapUsdValue === null ? "Unavailable" : formatUsd(quote.swapUsdValue);
  const slippage = `${formatNumber(quote.slippageBps, 0)} bps (${formatNumber(quote.slippageBps / 100, 2)}%)`;

  return {
    title: `Indicative quote · ${cleanDynamic(quote.tokenSymbol, 70)}`,
    summary:
      "Indicative quote only. This is a read-only research estimate from pleb.trade, not an executable offer or advice. The bot has no order, signing, or execution path.",
    fields: [
      { name: "Input", value: `${formatNumber(quote.amountSol, 9)} SOL` },
      {
        name: "Indicative output",
        value: `${cleanDynamic(quote.outAmountHuman, 160)} ${cleanDynamic(quote.tokenSymbol, 60)}`,
      },
      { name: "Price impact", value: priceImpact },
      { name: "Slippage", value: slippage },
      { name: "Route", value: route },
      { name: "Swap USD value", value: swapUsdValue },
      { name: "Fetched at", value: formatTime(quote.fetchedAt) },
    ],
    footer: `Pool ${pool.poolAddress}. Indicative only; no order, signing, or execution path.`,
    url: `${context.origin}/terminal?pool=${encodeURIComponent(pool.poolAddress)}`,
  };
}

export async function runSentiment(
  request: CommandRequest,
  context: CommandContext,
): Promise<BotReply> {
  noArguments("sentiment", request.args);
  const reading = await context.api.getSentiment();
  const fields = [
    { name: "Value", value: `${formatNumber(reading.value, 0)} / 100` },
    {
      name: "Classification",
      value: cleanDynamic(reading.classification, 64),
    },
  ];
  if (reading.previous !== null) {
    fields.push({
      name: "Previous",
      value: `${formatNumber(reading.previous.value, 0)} / 100 · ${cleanDynamic(reading.previous.classification, 64)}`,
    });
  }
  fields.push({ name: "Fetched at", value: formatTime(reading.fetchedAt) });

  return {
    title: "Crypto Fear & Greed",
    summary:
      "Broad-market third-party sentiment from the Alternative.me Crypto Fear & Greed Index. It describes crypto overall, not a token, pool, or specific trade; it is not token-specific advice.",
    fields,
    footer: "Broad-market context, not token-specific advice.",
    url: `${context.origin}/`,
  };
}
