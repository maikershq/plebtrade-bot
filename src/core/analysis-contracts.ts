import {
  count,
  finite,
  presentText,
  record,
  strings,
  timestamp,
  type FlowRead,
  type IndicatorRow,
  type IndicatorsRead,
} from "./contracts";
import type { Timeframe } from "./validation";

export function parseFlow(
  value: unknown,
  poolAddress: string,
  timeframe: Timeframe,
): FlowRead | null {
  const row = record(value);
  const read = record(row?.read);
  if (
    row === null ||
    read === null ||
    row.poolAddress !== poolAddress ||
    row.timeframe !== timeframe ||
    read.poolAddress !== poolAddress ||
    read.timeframe !== timeframe
  ) {
    return null;
  }
  const strategyName = presentText(read.strategyName, 160);
  const verdict = presentText(read.verdict, 40);
  const invalidatedIf = presentText(read.invalidatedIf, 1200);
  const evaluatedAt = timestamp(read.evaluatedAt);
  const fetchedAt = timestamp(row.fetchedAt);
  const strengthPct = finite(read.strengthPct);
  const score = finite(read.score);
  if (
    strategyName === null ||
    verdict === null ||
    invalidatedIf === null ||
    evaluatedAt === null ||
    fetchedAt === null ||
    strengthPct === null ||
    score === null
  ) {
    return null;
  }
  const evidence = Array.isArray(read.evidence)
    ? read.evidence.flatMap((item) => {
        const entry = record(item);
        const label = presentText(entry?.label, 200);
        const evidenceValue = presentText(entry?.value, 500);
        return label !== null && evidenceValue !== null
          ? [{ label, value: evidenceValue }]
          : [];
      })
    : [];
  return {
    poolAddress,
    timeframe,
    strategyName,
    evaluatedAt,
    fetchedAt,
    verdict,
    strengthPct,
    score,
    evidence,
    invalidatedIf,
    caveats: strings(read.caveats, 20),
  };
}

export function parseIndicators(
  value: unknown,
  poolAddress: string,
  timeframe: Timeframe,
): IndicatorsRead | null {
  const row = record(value);
  const read = record(row?.read);
  const summary = record(read?.summary);
  if (
    row === null ||
    read === null ||
    summary === null ||
    row.poolAddress !== poolAddress ||
    row.timeframe !== timeframe ||
    !Array.isArray(read.indicators)
  ) {
    return null;
  }
  const lean = presentText(summary.lean, 40);
  const summaryText = presentText(summary.text, 1000);
  const available = count(summary.available);
  const bullish = count(summary.bullish);
  const bearish = count(summary.bearish);
  const neutral = count(summary.neutral);
  const fetchedAt = timestamp(row.fetchedAt);
  if (
    lean === null ||
    summaryText === null ||
    available === null ||
    bullish === null ||
    bearish === null ||
    neutral === null ||
    fetchedAt === null
  ) {
    return null;
  }
  const indicators: IndicatorRow[] = [];
  for (const rawIndicator of read.indicators) {
    const indicator = record(rawIndicator);
    if (indicator === null) continue;
    const name = presentText(indicator.name, 80);
    const display = presentText(indicator.display, 160);
    const signal = presentText(indicator.signal, 40);
    if (name !== null && display !== null && signal !== null) {
      indicators.push({ name, display, signal });
    }
  }
  return {
    poolAddress,
    timeframe,
    evaluatedAt: timestamp(read.evaluatedAt),
    fetchedAt,
    summary: {
      lean,
      text: summaryText,
      available,
      bullish,
      bearish,
      neutral,
    },
    indicators,
    caveats: strings(read.caveats, 20),
  };
}
