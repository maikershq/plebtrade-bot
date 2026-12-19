import { normalizeInput } from "./validation";

const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

const MARKDOWN_ESCAPED = /([\\`*_~|>\u005b\u005d()#])/g;
const LINE_START_MARKER = /(^|\n)([ \t]*)([-+])/g;
const UNSAFE_MULTILINE_CONTROLS =
  // eslint-disable-next-line no-control-regex -- control characters are normalised here.
  /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g;
// eslint-disable-next-line no-control-regex -- control characters are rejected in links here.
const HAS_CONTROL_CHARACTER = /[\u0000-\u001f\u007f]/;

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => HTML_ESCAPES[character] ?? character);
}

/**
 * Escape Discord's formatting characters, including list markers at line
 * starts. Text is rendered literally; no user text is interpreted as Markdown.
 */
export function escapeDiscordMarkdown(value: string): string {
  return value.replace(MARKDOWN_ESCAPED, "\\$1").replace(LINE_START_MARKER, "$1$2\\$3");
}

export function sanitizeInline(value: unknown): string {
  return typeof value === "string" ? normalizeInput(value) : "";
}

/**
 * Normalise generated multiline content while removing control characters.
 * Horizontal whitespace is collapsed; intentional line breaks remain.
 */
export function sanitizeMultiline(value: unknown): string {
  if (typeof value !== "string") return "";
  const normalised = value
    .replace(/\r\n?/g, "\n")
    .replace(/\t/g, " ")
    .replace(UNSAFE_MULTILINE_CONTROLS, " ");
  return normalised
    .split("\n")
    .map((line) => line.replace(/[ \u00a0]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function clipText(value: string, maxLength: number): string {
  if (maxLength <= 0) return "";
  if (value.length <= maxLength) return value;
  const characters = Array.from(value);
  if (characters.length <= maxLength) return value;
  if (maxLength === 1) return "…";
  return `${characters.slice(0, maxLength - 1).join("")}…`;
}

export function cleanDynamic(
  value: string | null | undefined,
  maxLength = 120,
): string {
  return value == null ? "" : clipText(sanitizeInline(value), Math.max(0, maxLength));
}

/** Return a canonical http/https URL or undefined for unsafe link targets. */
export function safeHttpUrl(value: string | null | undefined): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (
    trimmed.length === 0 ||
    trimmed.length > 512 ||
    HAS_CONTROL_CHARACTER.test(trimmed)
  ) {
    return undefined;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return undefined;
    }
    if (parsed.username !== "" || parsed.password !== "") return undefined;
    return parsed.toString();
  } catch {
    return undefined;
  }
}

export function isValidAccentColor(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 0xffffff
  );
}

const usdBelowMillion = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 2,
});
const smallUsd = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 6,
});
const integerFormatter = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 0,
});

export function formatUsd(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "n/a";
  }
  const absolute = Math.abs(value);
  if (absolute >= 1e12) return `$${(value / 1e12).toFixed(2)}T`;
  if (absolute >= 1e9) return `$${(value / 1e9).toFixed(2)}B`;
  if (absolute >= 1e6) return `$${(value / 1e6).toFixed(2)}M`;
  if (absolute >= 1000) return `$${usdBelowMillion.format(value)}`;
  if (absolute >= 0.01) return `$${smallUsd.format(value)}`;
  if (absolute === 0) return "$0";
  return `$${value.toPrecision(4)}`;
}

export function formatNumber(
  value: number | null | undefined,
  maxFractionDigits = 2,
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "n/a";
  }
  return new Intl.NumberFormat("en-US", {
    maximumFractionDigits: Math.min(20, Math.max(0, maxFractionDigits)),
  }).format(value);
}

export function formatInteger(value: number | null | undefined): string {
  return value === null || value === undefined || !Number.isFinite(value)
    ? "n/a"
    : integerFormatter.format(value);
}

export function formatPercent(
  value: number | null | undefined,
  options: { digits?: number; sign?: boolean } = {},
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "n/a";
  }
  const digits = options.digits ?? 2;
  const signed = options.sign ?? true;
  const normalised = Object.is(value, -0) ? 0 : value;
  const prefix = signed && normalised > 0 ? "+" : "";
  return `${prefix}${formatNumber(normalised, digits)}%`;
}

export function formatTime(value: string | null | undefined): string {
  if (value === null || value === undefined || value.length === 0) {
    return "n/a";
  }
  const millis = Date.parse(value);
  return Number.isNaN(millis) ? "n/a" : new Date(millis).toISOString();
}
