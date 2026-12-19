export const TELEGRAM_SETUP_DOCS =
  "https://github.com/MaikersHQ/plebtrade-bot#telegram-webhook";
export const DISCORD_SETUP_DOCS =
  "https://github.com/MaikersHQ/plebtrade-bot#discord-commands";

export type SetupEnv = Readonly<Record<string, string | undefined>>;

export class SetupConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SetupConfigError";
  }
}

export class SetupRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SetupRequestError";
  }
}

export interface TelegramSetupConfig {
  token: string;
  secret: string;
  publicUrl: string;
  webhookUrl: string;
}

export interface DiscordSetupConfig {
  token: string;
  applicationId: string;
}

function required(env: SetupEnv, key: string, docs: string): string {
  const value = env[key];
  if (value === undefined || value.trim().length === 0) {
    throw new SetupConfigError(
      `${key} is required. Export it in your environment before running this setup script. See ${docs}`,
    );
  }
  return value.trim();
}

export function validateTelegramConfig(env: SetupEnv): TelegramSetupConfig {
  const docs = `${TELEGRAM_SETUP_DOCS}`;
  const token = required(env, "TELEGRAM_BOT_TOKEN", docs);
  if (!/^\d+:[A-Za-z0-9_-]{20,}$/.test(token)) {
    throw new SetupConfigError(
      `TELEGRAM_BOT_TOKEN does not look like a BotFather token. Replace the environment value and retry. See ${docs}`,
    );
  }
  const secret = required(env, "TELEGRAM_WEBHOOK_SECRET", docs);
  if (!/^[A-Za-z0-9_-]{1,256}$/.test(secret)) {
    throw new SetupConfigError(
      `TELEGRAM_WEBHOOK_SECRET must be 1-256 characters from A-Z, a-z, 0-9, underscore, and hyphen. See ${docs}`,
    );
  }
  const publicValue = required(env, "BOT_PUBLIC_URL", docs);
  let publicUrl: URL;
  try {
    publicUrl = new URL(publicValue);
  } catch {
    throw new SetupConfigError(
      `BOT_PUBLIC_URL must be a valid HTTPS origin, such as https://your-worker.workers.dev. See ${docs}`,
    );
  }
  if (
    publicUrl.protocol !== "https:" ||
    publicUrl.username !== "" ||
    publicUrl.password !== "" ||
    publicUrl.pathname !== "/" ||
    publicUrl.search !== "" ||
    publicUrl.hash !== ""
  ) {
    throw new SetupConfigError(
      `BOT_PUBLIC_URL must be an HTTPS origin with no path, query, fragment, or credentials. See ${docs}`,
    );
  }
  const origin = publicUrl.origin;
  return {
    token,
    secret,
    publicUrl: origin,
    webhookUrl: `${origin}/telegram/webhook`,
  };
}

export function validateDiscordConfig(env: SetupEnv): DiscordSetupConfig {
  const docs = DISCORD_SETUP_DOCS;
  const token = required(env, "DISCORD_BOT_TOKEN", docs);
  if (/\s/.test(token)) {
    throw new SetupConfigError(
      `DISCORD_BOT_TOKEN must not contain whitespace. Replace the environment value and retry. See ${docs}`,
    );
  }
  const applicationId = required(env, "DISCORD_APPLICATION_ID", docs);
  if (!/^\d{17,20}$/.test(applicationId)) {
    throw new SetupConfigError(
      `DISCORD_APPLICATION_ID must be a 17-20 digit Discord application id. See ${docs}`,
    );
  }
  return { token, applicationId };
}
