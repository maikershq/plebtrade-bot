import { escapeDiscordMarkdown } from "./format";
import type { BotReply } from "./model";
import { fitEscapedText, normalizeReply, type NormalizedReply } from "./render-common";

export const DISCORD_EMBED_LIMIT = 6_000;
const SUMMARY_RESERVE = 1_000;

export interface DiscordEmbedField {
  name: string;
  value: string;
  inline: boolean;
}

export interface DiscordEmbed {
  title?: string;
  description?: string;
  url?: string;
  color?: number;
  fields?: DiscordEmbedField[];
  footer?: { text: string };
}

function fieldWithLink(
  field: NormalizedReply["fields"][number],
  valueBudget: number,
): DiscordEmbedField | null {
  const name = fitEscapedText(field.name, 256, escapeDiscordMarkdown);
  const link = field.url ? `\n[Open terminal](${field.url})` : "";
  const effectiveBudget = Math.min(valueBudget, 1024);
  if (link.length > effectiveBudget) return null;
  const value = `${fitEscapedText(
    field.value,
    effectiveBudget - link.length,
    escapeDiscordMarkdown,
  )}${link}`;
  if (value.length === 0) return null;
  return { name: name || "Field", value, inline: false };
}

export function renderDiscordEmbed(reply: BotReply): DiscordEmbed {
  const normalized = normalizeReply(reply);
  const title = fitEscapedText(normalized.title, 256, escapeDiscordMarkdown);
  const footerText = normalized.footer
    ? fitEscapedText(normalized.footer, 2048, escapeDiscordMarkdown)
    : "";
  const summaryEscaped = escapeDiscordMarkdown(normalized.summary);

  let used = title.length + footerText.length;
  const summaryReserve = Math.min(summaryEscaped.length, SUMMARY_RESERVE);
  let fieldBudget = Math.max(0, DISCORD_EMBED_LIMIT - used - summaryReserve);
  const fields: DiscordEmbedField[] = [];

  for (const field of normalized.fields) {
    const name = fitEscapedText(field.name, 256, escapeDiscordMarkdown);
    const link = field.url ? `\n[Open terminal](${field.url})` : "";
    const minimumValue = 16;
    if (fieldBudget < name.length + link.length + minimumValue) break;
    const fieldValue = fieldWithLink(field, fieldBudget - name.length);
    if (fieldValue === null) break;
    fields.push(fieldValue);
    fieldBudget -= fieldValue.name.length + fieldValue.value.length;
    used += fieldValue.name.length + fieldValue.value.length;
  }

  const descriptionBudget = Math.min(4096, DISCORD_EMBED_LIMIT - used);
  const description = fitEscapedText(
    normalized.summary,
    Math.max(0, descriptionBudget),
    escapeDiscordMarkdown,
  );
  used += description.length;

  const embed: DiscordEmbed = { title };
  if (description.length > 0) embed.description = description;
  if (normalized.url !== undefined) embed.url = normalized.url;
  if (normalized.accentColor !== undefined) {
    embed.color = normalized.accentColor;
  }
  if (fields.length > 0) embed.fields = fields;
  if (footerText.length > 0) embed.footer = { text: footerText };
  return embed;
}
