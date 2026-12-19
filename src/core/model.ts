export interface ReplyField {
  name: string;
  value: string;
  /** Optional public link attached to this field. */
  url?: string;
}

/**
 * Platform-neutral presentation model. Renderers sanitize and size-bound every
 * string before it reaches Telegram HTML or a Discord embed.
 */
export interface BotReply {
  title: string;
  summary?: string;
  fields?: ReplyField[];
  footer?: string;
  url?: string;
  accentColor?: number;
}

export interface CommandRequest {
  name: string;
  args: string[];
}
