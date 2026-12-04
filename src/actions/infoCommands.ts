import { ChatPort } from '../domain/chat';
import {
  getAdminCommands,
  getInfoCommands,
  getModDelegableAdminCommands,
  INFO_COMMANDS,
  InfoCommand,
} from '../configuration/builtinCommands';
import { getCommandHelp } from '../configuration/commandDescriptions';
import { getChannelSettings } from '../db/channelSettings';
import {
  getChatCommandAliases,
  getChatSubcommandAliases,
  getConfiguredChatCommandOwnerTwitchId,
} from '../db/chatCommands';
import { COMMANDS_SEPARATOR, splitChatMessage } from '../utils/chatMessage';
import { BuiltinCommandHandler } from './type';
import { UserRole } from './userRoles';
import { getBroadcasterUsername } from '../config/activeChannel';

const sayCommandList = (chat: ChatPort, title: string, commands: string[]): void => {
  const list = [...commands].sort().join(COMMANDS_SEPARATOR);
  splitChatMessage(`${title}: ${COMMANDS_SEPARATOR.trimStart()}${list}`)
    .forEach((part) => chat.say(getBroadcasterUsername(), part));
};

const showHelp: BuiltinCommandHandler = ({ chat, value }) => {
  chat.say(getBroadcasterUsername(), getCommandHelp(value?.trim() || ''));
};

const listCommands: BuiltinCommandHandler = ({ chat }) => {
  sayCommandList(chat, 'Commands', [
    ...getChatCommandAliases(getConfiguredChatCommandOwnerTwitchId(), UserRole.BASIC),
    ...getInfoCommands(),
  ]);
};

const listModCommands: BuiltinCommandHandler = ({ chat }) => {
  const ownerId = getConfiguredChatCommandOwnerTwitchId();
  sayCommandList(chat, 'Moderator commands', [
    ...getChatCommandAliases(ownerId, UserRole.MOD),
    ...(getChannelSettings(ownerId).allowModAdminCommands ? getModDelegableAdminCommands() : []),
  ]);
};

const listVipCommands: BuiltinCommandHandler = ({ chat }) => {
  sayCommandList(chat, 'VIP commands', getChatCommandAliases(getConfiguredChatCommandOwnerTwitchId(), UserRole.VIP));
};

const listSubcommands: BuiltinCommandHandler = ({ chat }) => {
  sayCommandList(chat, 'Subcommands', getChatSubcommandAliases(getConfiguredChatCommandOwnerTwitchId()));
};

const listAdminCommands: BuiltinCommandHandler = ({ chat }) => {
  sayCommandList(chat, 'Admin commands', getAdminCommands());
};

const INFO_COMMAND_HANDLERS: Record<InfoCommand, BuiltinCommandHandler> = {
  [INFO_COMMANDS.HELP]: showHelp,
  [INFO_COMMANDS.COMMANDS]: listCommands,
  [INFO_COMMANDS.MOD_COMMANDS]: listModCommands,
  [INFO_COMMANDS.VIP_COMMANDS]: listVipCommands,
  [INFO_COMMANDS.SUBCOMMANDS]: listSubcommands,
  [INFO_COMMANDS.ADMIN_COMMANDS]: listAdminCommands,
};

export const runInfoCommand = (command: InfoCommand, params: Parameters<BuiltinCommandHandler>[0]) => (
  INFO_COMMAND_HANDLERS[command](params)
);
