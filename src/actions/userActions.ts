import {
  COMMANDS_KEY,
  COMMANDS_RESPONSE_KEY,
  COMMANDS_SEPARATOR,
  HELP_COMMAND,
  SHOW_COMMAND_SYNTAX_KEY,
  MOD_COMMANDS_KEY,
  MOD_COMMANDS_RESPONSE_KEY,
  VIP_COMMANDS_KEY,
  VIP_COMMANDS_RESPONSE_KEY,
} from '../configuration/chat';
import { ActionsType } from './type';
import { getCommandHelp, getCommandSyntax } from '../configuration/commandDescriptions';
import CHAT_KEY_ACTIONS from './chatKeyActions';
import { getConfiguredChatCommandOwnerTwitchId } from '../db/chatCommands';
import { splitChatMessage } from '../utils/chatMessage';

const BROADCAST_USERNAME = process.env.BROADCAST_USERNAME || '';

const sayChatMessages = (chat: Parameters<ActionsType>[0]['chat'], message: string): void => {
  splitChatMessage(message).forEach((part) => chat.say(BROADCAST_USERNAME, part));
};

const USER_ACTIONS: {
  [command: string]: ActionsType;
} = {
  [HELP_COMMAND]: ({ chat, value }) => {
    chat.say(BROADCAST_USERNAME, getCommandHelp(value?.trim() || ''));
  },
  [SHOW_COMMAND_SYNTAX_KEY]: ({ chat, value }) => {
    sayChatMessages(chat, getCommandSyntax(value || ''));
  },
  [COMMANDS_KEY]: async ({ chat }) => {
    const commands = await CHAT_KEY_ACTIONS[COMMANDS_RESPONSE_KEY](
      undefined,
      getConfiguredChatCommandOwnerTwitchId(),
    );
    sayChatMessages(chat, `Lista de comandos: ${COMMANDS_SEPARATOR.trimStart()}${commands}`);
  },
  [MOD_COMMANDS_KEY]: async ({ chat }) => {
    const commands = await CHAT_KEY_ACTIONS[MOD_COMMANDS_RESPONSE_KEY]();
    sayChatMessages(chat, `Lista de comandos para mods: ${COMMANDS_SEPARATOR.trimStart()}${commands}`);
  },
  [VIP_COMMANDS_KEY]: async ({ chat }) => {
    const commands = await CHAT_KEY_ACTIONS[VIP_COMMANDS_RESPONSE_KEY]();
    sayChatMessages(chat, `Lista de comandos VIP: ${COMMANDS_SEPARATOR.trimStart()}${commands}`);
  },
};

export default USER_ACTIONS;
