import { runFlow, runIndicators, runQuote, runSentiment } from "./analytics";
import type { CommandContext } from "./context";
import { noArguments } from "./command-helpers";
import { runMarkets } from "./markets";
import type { BotReply, CommandRequest } from "./model";
import { PlebTradeError } from "./plebtrade";
import {
  helpReply,
  invalidInputReply,
  notFoundReply,
  unavailableReply,
  unknownCommandReply,
  CommandInputError,
} from "./replies";
import { runSearch, runTerminal, runToken } from "./inspect";

/**
 * Shared command seam for both channels. User-facing validation and API
 * failures are converted to bounded, safe BotReply values; only unexpected
 * programmer errors escape for the adapter's final safety net.
 */
export async function executeCommand(
  request: CommandRequest,
  context: CommandContext,
): Promise<BotReply> {
  const name = request.name.trim().toLowerCase();
  try {
    switch (name) {
      case "help":
      case "start":
        noArguments(name, request.args);
        return helpReply(context.origin);
      case "markets":
        return await runMarkets(request, context);
      case "token":
        return await runToken(request, context);
      case "search":
        return await runSearch(request, context);
      case "flow":
        return await runFlow(request, context);
      case "indicators":
        return await runIndicators(request, context);
      case "quote":
        return await runQuote(request, context);
      case "sentiment":
        return await runSentiment(request, context);
      case "terminal":
        return await runTerminal(request, context);
      default:
        return unknownCommandReply(context.origin);
    }
  } catch (error) {
    if (error instanceof CommandInputError) {
      return invalidInputReply(context.origin, error.message, error.usage);
    }
    if (error instanceof PlebTradeError) {
      return error.kind === "not_found"
        ? notFoundReply(context.origin, error.message)
        : unavailableReply(context.origin);
    }
    throw error;
  }
}
