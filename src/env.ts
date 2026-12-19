/**
 * Runtime bindings for the Worker. All values are optional at the type level
 * because tests and partially configured deployments reach the route guards,
 * which fail closed with fixed messages.
 */
export interface BotEnv {
  PLEBTRADE_ORIGIN?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_WEBHOOK_SECRET?: string;
  DISCORD_PUBLIC_KEY?: string;
  DISCORD_APPLICATION_ID?: string;
  /** Setup-only; never read by the Worker. */
  DISCORD_BOT_TOKEN?: string;
}
