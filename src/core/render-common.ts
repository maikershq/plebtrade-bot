import {
  clipText,
  isValidAccentColor,
  safeHttpUrl,
  sanitizeInline,
  sanitizeMultiline,
} from "./format";
import type { BotReply, ReplyField } from "./model";

export const MAX_REPLY_FIELDS = 8;
export const MAX_TITLE_LENGTH = 256;
export const MAX_SUMMARY_LENGTH = 4096;
export const MAX_FOOTER_LENGTH = 2048;
export const MAX_FIELD_NAME_LENGTH = 256;
export const MAX_FIELD_VALUE_LENGTH = 1024;

export interface NormalizedReply {
  title: string;
  summary: string;
  fields: ReplyField[];
  footer: string;
  url?: string;
  accentColor?: number;
}

export function normalizeReply(reply: BotReply): NormalizedReply {
  const fields: ReplyField[] = [];
  for (const field of (reply.fields ?? []).slice(0, MAX_REPLY_FIELDS)) {
    const name = clipText(sanitizeInline(field.name), MAX_FIELD_NAME_LENGTH) || "Field";
    const value = clipText(sanitizeMultiline(field.value), MAX_FIELD_VALUE_LENGTH);
    if (value.length === 0) continue;
    const url = safeHttpUrl(field.url);
    fields.push(url === undefined ? { name, value } : { name, value, url });
  }
  const url = safeHttpUrl(reply.url);
  const normalized: NormalizedReply = {
    title: clipText(sanitizeInline(reply.title), MAX_TITLE_LENGTH) || "pleb.trade",
    summary: clipText(sanitizeMultiline(reply.summary ?? ""), MAX_SUMMARY_LENGTH),
    fields,
    footer: clipText(sanitizeMultiline(reply.footer ?? ""), MAX_FOOTER_LENGTH),
  };
  if (url !== undefined) normalized.url = url;
  if (isValidAccentColor(reply.accentColor)) {
    normalized.accentColor = reply.accentColor;
  }
  return normalized;
}

/**
 * Escape as much of the raw text as fits inside an already-escaped length
 * budget. The ellipsis is included in the budget and cannot split a tag or an
 * entity because it is applied before escaping.
 */
export function fitEscapedText(
  raw: string,
  maxLength: number,
  escape: (value: string) => string,
): string {
  if (maxLength <= 0) return "";
  const full = escape(raw);
  if (full.length <= maxLength) return full;
  const characters = Array.from(raw);
  let low = 0;
  let high = characters.length;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    const candidate = escape(`${characters.slice(0, middle).join("")}…`);
    if (candidate.length <= maxLength) low = middle;
    else high = middle - 1;
  }
  if (low === 0) {
    const ellipsis = escape("…");
    return ellipsis.length <= maxLength ? ellipsis : "";
  }
  return escape(`${characters.slice(0, low).join("")}…`);
}
