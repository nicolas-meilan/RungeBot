import { ChatPort } from '../domain/chat';
import { ChannelContext } from '../domain/channel';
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
} from '../db/chatCommands';
import { COMMANDS_SEPARATOR, splitChatMessage } from '../utils/chatMessage';
import { BuiltinCommandHandler } from './type';
import { UserRole } from './userRoles';

const sayCommandList = (chat: ChatPort, channel: ChannelContext, title: string, commands: string[]): void => {
  const list = [...commands].sort().join(COMMANDS_SEPARATOR);
  splitChatMessage(`${title}: ${COMMANDS_SEPARATOR.trimStart()}${list}`)
    .forEach((part) => chat.say(channel.name, part));
};

const showHelp: BuiltinCommandHandler = ({ chat, channel, value }) => {
  chat.say(channel.name, getCommandHelp(value?.trim() || '', channel.broadcaster.twitchId));
};

const listCommands: BuiltinCommandHandler = ({ chat, channel }) => {
  sayCommandList(chat, channel, 'Commands', [
    ...getChatCommandAliases(channel.broadcaster.twitchId, UserRole.BASIC),
    ...getInfoCommands(),
  ]);
};

const listModCommands: BuiltinCommandHandler = ({ chat, channel }) => {
  const ownerId = channel.broadcaster.twitchId;
  sayCommandList(chat, channel, 'Moderator commands', [
    ...getChatCommandAliases(ownerId, UserRole.MOD),
    ...(getChannelSettings(ownerId).allowModAdminCommands ? getModDelegableAdminCommands() : []),
  ]);
};

const listVipCommands: BuiltinCommandHandler = ({ chat, channel }) => {
  sayCommandList(chat, channel, 'VIP commands', getChatCommandAliases(channel.broadcaster.twitchId, UserRole.VIP));
};

const listSubcommands: BuiltinCommandHandler = ({ chat, channel }) => {
  sayCommandList(chat, channel, 'Subcommands', getChatSubcommandAliases(channel.broadcaster.twitchId));
};

const listAdminCommands: BuiltinCommandHandler = ({ chat, channel }) => {
  sayCommandList(chat, channel, 'Admin commands', getAdminCommands());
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
