import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { FetchLike } from "../src/core/plebtrade";
import { discordCommands } from "./commands";
import {
  DISCORD_SETUP_DOCS,
  SetupConfigError,
  SetupRequestError,
  validateDiscordConfig,
  type SetupEnv,
} from "./config";

export interface DiscordSetupResult {
  applicationId: string;
  commandCount: number;
}

export async function runDiscordSetup(
  env: SetupEnv,
  fetchImpl: FetchLike,
  log: (message: string) => void = console.log,
): Promise<DiscordSetupResult> {
  const config = validateDiscordConfig(env);
  let response: Response;
  try {
    response = await fetchImpl(
      `https://discord.com/api/v10/applications/${config.applicationId}/commands`,
      {
        method: "PUT",
        headers: {
          authorization: `Bot ${config.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(discordCommands),
        signal: AbortSignal.timeout(10_000),
      },
    );
  } catch {
    throw new SetupRequestError(
      `Could not reach the Discord API. Check network access and try again. See ${DISCORD_SETUP_DOCS}`,
    );
  }
  if (!response.ok) {
    throw new SetupRequestError(
      `Discord rejected command registration (HTTP ${response.status}). Check the bot token and application id. See ${DISCORD_SETUP_DOCS}`,
    );
  }
  log(
    `Registered ${discordCommands.length} global Discord commands for application ${config.applicationId}.`,
  );
  log(`Docs: ${DISCORD_SETUP_DOCS}`);
  return {
    applicationId: config.applicationId,
    commandCount: discordCommands.length,
  };
}

function isMainModule(): boolean {
  const entry = process.argv[1];
  return entry !== undefined && pathToFileURL(resolve(entry)).href === import.meta.url;
}

if (isMainModule()) {
  runDiscordSetup(process.env, (input, init) => fetch(input, init)).catch(
    (error: unknown) => {
      console.error(
        error instanceof SetupConfigError || error instanceof SetupRequestError
          ? error.message
          : `Discord setup failed. See ${DISCORD_SETUP_DOCS}`,
      );
      process.exitCode = 1;
    },
  );
}
