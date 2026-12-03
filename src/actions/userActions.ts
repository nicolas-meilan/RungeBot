import {
  ADMIN_COMMANDS_CONFIG,
  ADMIN_COMMANDS_KEY,
  COMMANDS_KEY,
  COMMANDS_RESPONSE_KEY,
  COMMANDS_SEPARATOR,
  HELP_COMMAND,
  MOD_COMMANDS_KEY,
  MOD_COMMANDS_RESPONSE_KEY,
  SUBCOMMANDS_KEY,
  VIP_COMMANDS_KEY,
  VIP_COMMANDS_RESPONSE_KEY,
} from '../configuration/chat';
import { ActionsType } from './type';
import { getCommandHelp } from '../configuration/commandDescriptions';
import CHAT_KEY_ACTIONS from './chatKeyActions';
import { getChatSubcommandAliases, getConfiguredChatCommandOwnerTwitchId } from '../db/chatCommands';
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
  [SUBCOMMANDS_KEY]: ({ chat }) => {
    const commands = getChatSubcommandAliases(getConfiguredChatCommandOwnerTwitchId()).sort().join(COMMANDS_SEPARATOR);
    sayChatMessages(chat, `Lista de subcomandos: ${COMMANDS_SEPARATOR.trimStart()}${commands}`);
  },
  [ADMIN_COMMANDS_KEY]: ({ chat }) => {
    const commands = [...ADMIN_COMMANDS_CONFIG].sort().join(COMMANDS_SEPARATOR);
    sayChatMessages(chat, `Lista de comandos de administración: ${COMMANDS_SEPARATOR.trimStart()}${commands}`);
  },
};

export default USER_ACTIONS;
