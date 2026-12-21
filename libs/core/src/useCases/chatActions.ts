import { isBuiltinCommand, isChannelSettingsCommand } from '../configuration/builtinCommands';
import { CHAT_NAME_SOURCE } from '../domain/names';
import { CHAT_EVENT_DATA_ARGUMENT } from '../configuration/chatCommandVariables';
import { ChatCommandError } from '../domain/commands';
import type { ChatCommandRepository } from '../domain/ports';
import { parseChatCommandRequestDirective } from '../services/chatCommandExecutor';

/**
 * Validates the action of an event, a timer, a reaction, or a list expiration and puts it in its stored form:
 * a request (url=(...)) becomes its JSON definition, and a command call ({command=(!alias ...)})
 * must name an existing command that can run outside the chat. Anything else is a template.
 */
export const normalizeChatAction = (chatCommands: ChatCommandRepository, channelId: number, rawAction: string): string => {
  let action = rawAction;
  if (/^url\s*=/i.test(action)) {
    try {
      action = JSON.stringify(parseChatCommandRequestDirective(action));
    } catch (error) {
      throw new ChatCommandError(error instanceof Error ? error.message : 'Invalid request definition.');
    }
  } else if (/^\{\s*command\s*=\s*\(/i.test(action)) {
    const commandReferencePattern = new RegExp(`^\\{\\s*command\\s*=\\s*\\(\\s*!(${CHAT_NAME_SOURCE})(?:\\s+([\\s\\S]*?))?\\s*\\)\\s*\\}$`, 'i');
    const commandMatch = commandReferencePattern.exec(action);
    if (!commandMatch) {
      throw new ChatCommandError(`Wrap the command call in {command=(...)}, for example {command=(!onsub ${CHAT_EVENT_DATA_ARGUMENT})}.`);
    }
    const alias = `!${commandMatch[1].toLowerCase()}`;
    const commandArguments = commandMatch[2]?.trim() || '';
    if (isChannelSettingsCommand(alias)) {
      throw new ChatCommandError(`${alias} can only be used from the chat.`);
    }
    if (!chatCommands.getChatCommand(channelId, alias) && !isBuiltinCommand(alias)) {
      throw new ChatCommandError(`Command ${alias} not found.`);
    }
    action = `{command=(${alias}${commandArguments ? ` ${commandArguments}` : ''})}`;
  } else if (action.startsWith('!')) {
    throw new ChatCommandError('Write command references as {command=(!alias arguments)}.');
  }
  return action;
};
