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
import { getActiveMusicCommands, getMusicHelp } from '../services/music/musicChat';
import { COMMANDS_SEPARATOR, splitChatMessage } from '../utils/chatMessage';
import { BuiltinCommandHandler } from './type';
import { UserRole } from './userRoles';

const sayCommandList = (chat: ChatPort, channel: ChannelContext, title: string, commands: string[]): void => {
  const list = [...commands].sort().join(COMMANDS_SEPARATOR);
  splitChatMessage(`${title}: ${COMMANDS_SEPARATOR.trimStart()}${list}`)
    .forEach((part) => chat.say(channel.name, part));
};

const showHelp: BuiltinCommandHandler = async ({ chat, channel, value }) => {
  const asked = value?.trim() || '';
  chat.say(channel.name, await getMusicHelp(channel, asked) ?? getCommandHelp(asked, channel));
};

const listCommands: BuiltinCommandHandler = async ({ chat, channel }) => {
  const giveaway = await channel.repos.giveaways.getCurrent(channel.id);
  sayCommandList(chat, channel, 'Commands', [
    ...channel.repos.chatCommands.getChatCommandAliases(channel.id, UserRole.BASIC),
    ...getInfoCommands(),
    ...await getActiveMusicCommands(channel),
    ...(giveaway?.phase === 'open' ? [`!${giveaway.command}`] : []),
  ]);
};

const listModCommands: BuiltinCommandHandler = ({ chat, channel }) => {
  const channelId = channel.id;
  sayCommandList(chat, channel, 'Moderator commands', [
    ...channel.repos.chatCommands.getChatCommandAliases(channelId, UserRole.MOD),
    ...(channel.repos.channelSettings.getChannelSettings(channelId).allowModAdminCommands ? getModDelegableAdminCommands() : []),
  ]);
};

const listVipCommands: BuiltinCommandHandler = ({ chat, channel }) => {
  sayCommandList(chat, channel, 'VIP commands', channel.repos.chatCommands.getChatCommandAliases(channel.id, UserRole.VIP));
};

const listHiddenCommands: BuiltinCommandHandler = ({ chat, channel }) => {
  sayCommandList(chat, channel, 'Hidden commands', channel.repos.chatCommands.getChatSubcommandAliases(channel.id));
};

const listAdminCommands: BuiltinCommandHandler = ({ chat, channel }) => {
  sayCommandList(chat, channel, 'Admin commands', getAdminCommands());
};

const INFO_COMMAND_HANDLERS: Record<InfoCommand, BuiltinCommandHandler> = {
  [INFO_COMMANDS.HELP]: showHelp,
  [INFO_COMMANDS.COMMANDS]: listCommands,
  [INFO_COMMANDS.MOD_COMMANDS]: listModCommands,
  [INFO_COMMANDS.VIP_COMMANDS]: listVipCommands,
  [INFO_COMMANDS.HIDDEN_COMMANDS]: listHiddenCommands,
  [INFO_COMMANDS.ADMIN_COMMANDS]: listAdminCommands,
};

export const runInfoCommand = (command: InfoCommand, params: Parameters<BuiltinCommandHandler>[0]) => (
  INFO_COMMAND_HANDLERS[command](params)
);
