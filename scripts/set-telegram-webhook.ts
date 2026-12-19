import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { FetchLike } from "../src/core/plebtrade";
import { telegramCommands } from "./commands";
import {
  SetupConfigError,
  SetupRequestError,
  TELEGRAM_SETUP_DOCS,
  validateTelegramConfig,
  type SetupEnv,
} from "./config";

export interface TelegramSetupResult {
  webhookUrl: string;
  commandCount: number;
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

async function callTelegram(
  token: string,
  method: string,
  body: unknown,
  fetchImpl: FetchLike,
): Promise<void> {
  let response: Response;
  try {
    response = await fetchImpl(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new SetupRequestError(
      `Could not reach the Telegram API. Check network access and try again. See ${TELEGRAM_SETUP_DOCS}`,
    );
  }
  if (!response.ok) {
    throw new SetupRequestError(
      `Telegram rejected ${method} (HTTP ${response.status}). Check the bot token and webhook configuration. See ${TELEGRAM_SETUP_DOCS}`,
    );
  }
  let payload: unknown;
  try {
    payload = await response.json<unknown>();
  } catch {
    throw new SetupRequestError(
      `Telegram did not return a readable ${method} response. See ${TELEGRAM_SETUP_DOCS}`,
    );
  }
  if (record(payload)?.ok !== true) {
    throw new SetupRequestError(
      `Telegram did not confirm ${method}. Check the bot token and webhook configuration. See ${TELEGRAM_SETUP_DOCS}`,
    );
  }
}

export async function runTelegramSetup(
  env: SetupEnv,
  fetchImpl: FetchLike,
  log: (message: string) => void = console.log,
): Promise<TelegramSetupResult> {
  const config = validateTelegramConfig(env);
  await callTelegram(
    config.token,
    "setWebhook",
    {
      url: config.webhookUrl,
      secret_token: config.secret,
      allowed_updates: ["message"],
    },
    fetchImpl,
  );
  await callTelegram(
    config.token,
    "setMyCommands",
    { commands: telegramCommands },
    fetchImpl,
  );
  log(`Telegram webhook configured at ${config.webhookUrl}.`);
  log(
    `Registered ${telegramCommands.length} Telegram commands. Docs: ${TELEGRAM_SETUP_DOCS}`,
  );
  return {
    webhookUrl: config.webhookUrl,
    commandCount: telegramCommands.length,
  };
}

function isMainModule(): boolean {
  const entry = process.argv[1];
  return entry !== undefined && pathToFileURL(resolve(entry)).href === import.meta.url;
}

if (isMainModule()) {
  runTelegramSetup(process.env, (input, init) => fetch(input, init)).catch(
    (error: unknown) => {
      console.error(
        error instanceof SetupConfigError || error instanceof SetupRequestError
          ? error.message
          : `Telegram setup failed. See ${TELEGRAM_SETUP_DOCS}`,
      );
      process.exitCode = 1;
    },
  );
}
