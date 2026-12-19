import { CommandInputError } from "./replies";
import { usageFor } from "./usage";

export function inputError(command: string, detail: string): never {
  throw new CommandInputError(detail, usageFor(command));
}

export function assertArgumentCount(
  command: string,
  args: readonly string[],
  minimum: number,
  maximum: number,
): void {
  if (args.length < minimum) {
    inputError(
      command,
      minimum === maximum
        ? "This command needs more arguments."
        : "This command needs a pool or mint address.",
    );
  }
  if (args.length > maximum) {
    inputError(command, "Too many arguments. Use /help for the command syntax.");
  }
}

export function noArguments(command: string, args: readonly string[]): void {
  if (args.length > 0) {
    inputError(command, "This command does not take arguments.");
  }
}
