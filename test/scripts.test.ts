import { describe, expect, it, vi } from "vitest";
import {
  DISCORD_SETUP_DOCS,
  SetupConfigError,
  SetupRequestError,
  TELEGRAM_SETUP_DOCS,
  validateDiscordConfig,
  validateTelegramConfig,
} from "../scripts/config";
import { discordCommands, telegramCommands } from "../scripts/commands";
import { runTelegramSetup } from "../scripts/set-telegram-webhook";
import { runDiscordSetup } from "../scripts/register-discord-commands";
import { requestBodyText } from "./command-harness";
import { jsonResponse } from "./helpers";

const TELEGRAM_TOKEN = "123456789:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghi";
const TELEGRAM_SECRET = "hook_secret-123";
const PUBLIC_URL = "https://plebtrade-bot.example.workers.dev/";
const DISCORD_TOKEN = "discord-bot-token-value";
const DISCORD_APPLICATION_ID = "123456789012345678";

const telegramEnv = {
  TELEGRAM_BOT_TOKEN: TELEGRAM_TOKEN,
  TELEGRAM_WEBHOOK_SECRET: TELEGRAM_SECRET,
  BOT_PUBLIC_URL: PUBLIC_URL,
};

const discordEnv = {
  DISCORD_BOT_TOKEN: DISCORD_TOKEN,
  DISCORD_APPLICATION_ID,
};

describe("setup configuration validation", () => {
  it("validates a Telegram token, webhook secret, and HTTPS public origin", () => {
    expect(validateTelegramConfig(telegramEnv)).toEqual({
      token: TELEGRAM_TOKEN,
      secret: TELEGRAM_SECRET,
      publicUrl: "https://plebtrade-bot.example.workers.dev",
      webhookUrl: "https://plebtrade-bot.example.workers.dev/telegram/webhook",
    });
  });

  it("rejects Telegram config that is missing or cannot be a public webhook", () => {
    for (const env of [
      { ...telegramEnv, TELEGRAM_BOT_TOKEN: "" },
      { ...telegramEnv, TELEGRAM_BOT_TOKEN: "not-a-bot-token" },
      { ...telegramEnv, TELEGRAM_WEBHOOK_SECRET: "" },
      { ...telegramEnv, TELEGRAM_WEBHOOK_SECRET: "bad secret with spaces" },
      { ...telegramEnv, BOT_PUBLIC_URL: "" },
      { ...telegramEnv, BOT_PUBLIC_URL: "http://bot.example" },
      { ...telegramEnv, BOT_PUBLIC_URL: "https://bot.example/custom" },
      { ...telegramEnv, BOT_PUBLIC_URL: "https://bot.example/?a=1" },
      { ...telegramEnv, BOT_PUBLIC_URL: "https://user:pass@bot.example" },
    ]) {
      expect(() => validateTelegramConfig(env)).toThrow(SetupConfigError);
    }
  });

  it("validates Discord bot credentials and snowflake-style application id", () => {
    expect(validateDiscordConfig(discordEnv)).toEqual({
      token: DISCORD_TOKEN,
      applicationId: DISCORD_APPLICATION_ID,
    });
    for (const env of [
      { ...discordEnv, DISCORD_BOT_TOKEN: "" },
      { ...discordEnv, DISCORD_BOT_TOKEN: "token with whitespace" },
      { ...discordEnv, DISCORD_APPLICATION_ID: "" },
      { ...discordEnv, DISCORD_APPLICATION_ID: "not-a-snowflake" },
      { ...discordEnv, DISCORD_APPLICATION_ID: "1234" },
    ]) {
      expect(() => validateDiscordConfig(env)).toThrow(SetupConfigError);
    }
  });

  it("tells operators to export missing environment values instead of loading .dev.vars", () => {
    let telegramMessage = "";
    try {
      validateTelegramConfig({});
    } catch (error) {
      telegramMessage = (error as Error).message;
    }

    expect(telegramMessage).toContain("Export it in your environment");
    expect(telegramMessage).not.toContain(".dev.vars");
    expect(() => validateDiscordConfig({})).toThrow(/Export it in your environment/);
  });
});

describe("command registration definitions", () => {
  it("covers every command, including /start for Telegram, with unique names", () => {
    expect(telegramCommands.map((command) => command.command)).toEqual([
      "start",
      "help",
      "markets",
      "token",
      "search",
      "flow",
      "indicators",
      "quote",
      "sentiment",
      "terminal",
    ]);
    expect(discordCommands.map((command) => command.name)).toEqual([
      "help",
      "markets",
      "token",
      "search",
      "flow",
      "indicators",
      "quote",
      "sentiment",
      "terminal",
    ]);
    expect(new Set(discordCommands.map((command) => command.name)).size).toBe(
      discordCommands.length,
    );
    for (const command of telegramCommands) {
      expect(command.description.length).toBeLessThanOrEqual(256);
    }
    for (const command of discordCommands) {
      expect(command.description.length).toBeLessThanOrEqual(100);
      expect(command.type).toBe(1);
      for (const option of command.options ?? []) {
        expect(option.description.length).toBeLessThanOrEqual(100);
        if (option.max_length !== undefined) {
          expect(option.max_length).toBeLessThanOrEqual(64);
        }
      }
    }
  });

  it("maps Discord markets, flow, quote, and terminal options to the shared grammar", () => {
    const byName = new Map(discordCommands.map((command) => [command.name, command]));
    expect(byName.get("markets")?.options?.map((option) => option.name)).toEqual([
      "board",
      "network",
    ]);
    expect(byName.get("flow")?.options?.map((option) => option.name)).toEqual([
      "address",
      "timeframe",
    ]);
    expect(byName.get("quote")?.options?.map((option) => option.name)).toEqual([
      "address",
      "amount",
    ]);
    expect(byName.get("terminal")?.options?.map((option) => option.name)).toEqual([
      "address",
    ]);
  });
});

describe("Telegram setup script", () => {
  it("sets the webhook and commands without printing the token or secret", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ ok: true }))
      .mockResolvedValueOnce(jsonResponse({ ok: true }));
    const logs: string[] = [];

    const result = await runTelegramSetup(telegramEnv, fetchImpl, (message) =>
      logs.push(message),
    );

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const [webhookUrl, webhookInit] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(webhookUrl).toBe(`https://api.telegram.org/bot${TELEGRAM_TOKEN}/setWebhook`);
    expect(webhookInit.method).toBe("POST");
    expect(JSON.parse(requestBodyText(webhookInit))).toEqual({
      url: "https://plebtrade-bot.example.workers.dev/telegram/webhook",
      secret_token: TELEGRAM_SECRET,
      allowed_updates: ["message"],
    });

    const [commandsUrl, commandsInit] = fetchImpl.mock.calls[1] as [
      string,
      RequestInit,
    ];
    expect(commandsUrl).toBe(
      `https://api.telegram.org/bot${TELEGRAM_TOKEN}/setMyCommands`,
    );
    expect(JSON.parse(requestBodyText(commandsInit))).toEqual({
      commands: telegramCommands,
    });
    expect(result).toEqual({
      webhookUrl: "https://plebtrade-bot.example.workers.dev/telegram/webhook",
      commandCount: telegramCommands.length,
    });
    const printed = logs.join("\n");
    expect(printed).not.toContain(TELEGRAM_TOKEN);
    expect(printed).not.toContain(TELEGRAM_SECRET);
    expect(printed).toContain(TELEGRAM_SETUP_DOCS);
  });

  it("surfaces a sanitized setup failure when Telegram rejects a request", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(
        new Response(
          JSON.stringify({ ok: false, description: `bad ${TELEGRAM_TOKEN}` }),
          { status: 401 },
        ),
      );
    const error = await runTelegramSetup(telegramEnv, fetchImpl, () => undefined).catch(
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(SetupRequestError);
    expect((error as Error).message).toContain("401");
    expect((error as Error).message).not.toContain(TELEGRAM_TOKEN);
    expect((error as Error).message).not.toContain(TELEGRAM_SECRET);
    expect((error as Error).message).toContain(TELEGRAM_SETUP_DOCS);
  });
});

describe("Discord command registration script", () => {
  it("PUTs global commands with the bot token only in the Authorization header", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse([]));
    const logs: string[] = [];

    const result = await runDiscordSetup(discordEnv, fetchImpl, (message) =>
      logs.push(message),
    );

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(
      `https://discord.com/api/v10/applications/${DISCORD_APPLICATION_ID}/commands`,
    );
    expect(init.method).toBe("PUT");
    expect(init.headers).toEqual({
      authorization: `Bot ${DISCORD_TOKEN}`,
      "content-type": "application/json",
    });
    expect(JSON.parse(requestBodyText(init))).toEqual(discordCommands);
    expect(result).toEqual({
      applicationId: DISCORD_APPLICATION_ID,
      commandCount: discordCommands.length,
    });
    const printed = logs.join("\n");
    expect(printed).not.toContain(DISCORD_TOKEN);
    expect(printed).toContain(DISCORD_SETUP_DOCS);
  });

  it("surfaces a sanitized setup failure when Discord rejects the PUT", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ message: `bad ${DISCORD_TOKEN}` }), {
        status: 403,
      }),
    );
    const error = await runDiscordSetup(discordEnv, fetchImpl, () => undefined).catch(
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(SetupRequestError);
    expect((error as Error).message).toContain("403");
    expect((error as Error).message).not.toContain(DISCORD_TOKEN);
    expect((error as Error).message).toContain(DISCORD_SETUP_DOCS);
  });
});
