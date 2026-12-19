import { escapeHtml, sanitizeMultiline } from "./format";
import type { BotReply } from "./model";
import { fitEscapedText, normalizeReply, type NormalizedReply } from "./render-common";

export const TELEGRAM_MESSAGE_LIMIT = 4_096;

function fieldHtml(
  field: NormalizedReply["fields"][number],
  valueBudget: number,
): string | null {
  const name = fitEscapedText(field.name, 100, escapeHtml) || "Field";
  const suffix = field.url
    ? `\n<a href="${escapeHtml(field.url)}">Open terminal</a>`
    : "";
  const prefix = `<b>${name}</b>\n`;
  const available = valueBudget - prefix.length - suffix.length;
  if (available < 1) return null;
  const value = fitEscapedText(field.value, available, escapeHtml);
  if (value.length === 0) return null;
  return `${prefix}${value}${suffix}`;
}

function tailHtml(normalized: NormalizedReply): string {
  const blocks: string[] = [];
  if (normalized.footer.length > 0) {
    const footer = fitEscapedText(normalized.footer, 500, escapeHtml);
    if (footer.length > 0) blocks.push(`<i>${footer}</i>`);
  }
  if (normalized.url !== undefined) {
    blocks.push(`<a href="${escapeHtml(normalized.url)}">Open on pleb.trade</a>`);
  }
  return blocks.join("\n\n");
}

function fallbackHtml(normalized: NormalizedReply): string {
  const title = `<b>${fitEscapedText(normalized.title, 256, escapeHtml)}</b>`;
  const anchor =
    normalized.url === undefined
      ? ""
      : `<a href="${escapeHtml(normalized.url)}">Open on pleb.trade</a>`;
  const reserve = anchor.length > 0 ? anchor.length + 2 : 0;
  if (title.length + reserve + 4 > TELEGRAM_MESSAGE_LIMIT) {
    return fitEscapedText(normalized.title, TELEGRAM_MESSAGE_LIMIT, escapeHtml);
  }
  const plain = sanitizeMultiline(
    [
      normalized.summary,
      ...normalized.fields.map((field) => `${field.name}\n${field.value}`),
      normalized.footer,
    ]
      .filter((part) => part.length > 0)
      .join("\n\n"),
  );
  const bodyBudget =
    TELEGRAM_MESSAGE_LIMIT - title.length - reserve - (anchor.length > 0 ? 2 : 0) - 2;
  const body = fitEscapedText(plain, Math.max(0, bodyBudget), escapeHtml);
  return [title, body, anchor].filter((part) => part.length > 0).join("\n\n");
}

/**
 * Render a BotReply as Telegram HTML. All dynamic text is escaped before it is
 * added; numbered blocks only ever contain complete tags and entities. The
 * final length is bounded to Telegram's 4096-character message limit.
 */
export function renderTelegramHtml(reply: BotReply): string {
  const normalized = normalizeReply(reply);
  const titleHtml = `<b>${fitEscapedText(normalized.title, 256, escapeHtml)}</b>`;
  const tail = tailHtml(normalized);
  const tailCost = tail.length + (tail.length > 0 ? 2 : 0);
  const bodyBudget = TELEGRAM_MESSAGE_LIMIT - tailCost;
  if (titleHtml.length > bodyBudget) return fallbackHtml(normalized);

  const bodyBlocks: string[] = [titleHtml];
  let used = titleHtml.length;

  if (normalized.summary.length > 0) {
    const separatorCost = 2;
    const summaryBudget = Math.min(1000, bodyBudget - used - separatorCost);
    if (summaryBudget > 0) {
      const summary = fitEscapedText(normalized.summary, summaryBudget, escapeHtml);
      if (summary.length > 0) {
        bodyBlocks.push(summary);
        used += separatorCost + summary.length;
      }
    }
  }

  for (const field of normalized.fields) {
    const separatorCost = 2;
    const remaining = bodyBudget - used - separatorCost;
    if (remaining < 8) break;
    const block = fieldHtml(field, remaining);
    if (block === null) break;
    bodyBlocks.push(block);
    used += separatorCost + block.length;
  }

  const result = [bodyBlocks.join("\n\n"), tail]
    .filter((part) => part.length > 0)
    .join("\n\n");
  return result.length <= TELEGRAM_MESSAGE_LIMIT ? result : fallbackHtml(normalized);
}
