import { ChannelContext } from './domain/channel';
import { ChatConnection } from './services/twitch/chatConnection';
import { ChannelRuntime } from './runtime/channelRuntime';

export interface RunningBot {
  connection: ChatConnection;
  runtime: ChannelRuntime;
}

/**
 * Connects the channel's bot to its chat and starts the channel runtime. One connection per bot
 * account can join several channels; A8 starts every enabled channel this way.
 */
const startBot = async (channel: ChannelContext): Promise<RunningBot> => {
  const connection = new ChatConnection(channel.bot.twitchUsername, channel.repos);
  const runtime = new ChannelRuntime(channel, connection.chat);
  connection.join(channel.name, runtime.handleMessage);

  await connection.connect();
  await runtime.start();

  return { connection, runtime };
};

export default startBot;
