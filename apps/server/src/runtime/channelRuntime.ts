import { ChatMessage, ChatPort } from '@twitch-bot/core/domain/chat';
import { ChannelContext } from '@twitch-bot/core/domain/channel';
import { executeCommand, parseCommandMessage } from '@twitch-bot/core/commandDispatcher';
import { getCommandPrefix, toInternalCommandMessage } from '@twitch-bot/core/configuration/commandPrefix';
import { AiSession, createAiSession, handleAiMention, isAiMention } from '@twitch-bot/core/services/aiService/aiService';
import { ChatTimerScheduler } from '@twitch-bot/core/services/chatTimers';
import { ChatListExpiration } from '@twitch-bot/core/services/chatListExpiration';
import { EventSubConnection } from '@twitch-bot/twitch/events';
import { getAppConfig } from '@twitch-bot/config/appConfig';

/**
 * Everything that runs for one channel: its chat messages, timers, list expiration, EventSub
 * connection, and AI conversation. Nothing is shared with the runtimes of other channels.
 */
export class ChannelRuntime {
  private readonly timers: ChatTimerScheduler;
  private readonly listExpiration: ChatListExpiration;
  private readonly events: EventSubConnection;
  private readonly ai: AiSession = createAiSession(getAppConfig().ai);

  public constructor(
    public readonly channel: ChannelContext,
    private readonly chat: ChatPort,
  ) {
    this.timers = new ChatTimerScheduler(chat, channel);
    this.listExpiration = new ChatListExpiration(chat, channel);
    this.events = new EventSubConnection(channel, chat);
    // The admin commands reschedule this channel's timers through its context.
    channel.timers = this.timers;
  }

  /** Runs a chat message of this channel: an AI mention or a command. */
  public readonly handleMessage = async ({ text, user, self }: ChatMessage): Promise<void> => {
    const { chat, channel } = this;
    const formattedMessage = text.trim();
    // When the bot is the broadcaster's own account, only what this process sent (self) is the bot's:
    // the broadcaster typing in the chat is still the broadcaster.
    const botIsBroadcaster = channel.bot.twitchId === channel.broadcaster.twitchId;
    const isBotMessage = self || (!botIsBroadcaster && user.username.toLowerCase() === channel.bot.twitchUsername);

    // Only messages that start with the channel's prefix are commands; inside the bot they use !.
    const commandMessage = toInternalCommandMessage(formattedMessage, getCommandPrefix(channel));

    if (!isBotMessage && !commandMessage && isAiMention(formattedMessage, channel)) {
      await handleAiMention(this.ai, chat, channel, user, formattedMessage);
      return;
    }
    if (!commandMessage) return;

    const { command, value } = parseCommandMessage(commandMessage);

    await executeCommand({ chat, channel, user, command, value });
  };

  /** The bot says a message in this channel's chat. */
  public say(message: string): Promise<void> {
    return this.chat.say(this.channel.name, message);
  }

  /** Reschedules the stored timers after they changed. */
  public reloadTimers(): Promise<void> {
    return this.timers.reload();
  }

  /** Starts the timers, the list expiration, and the EventSub connection, in that order. */
  public async start(): Promise<void> {
    await this.timers.start();
    this.listExpiration.start();
    await this.events.start();
  }

  public stop(): void {
    this.timers.stop();
    this.listExpiration.stop();
    this.events.stop();
  }
}
