import { ChatMessage, ChatPort } from '../domain/chat';
import { ChannelContext } from '../domain/channel';
import { executeCommand, parseCommandMessage } from '../commandDispatcher';
import { AiSession, createAiSession, handleAiMention, isAiMention } from '../services/aiService/aiService';
import { ChatTimerScheduler } from '../services/chatTimers';
import { ChatListExpiration } from '../services/chatListExpiration';
import { EventSubConnection } from '../services/twitch/events';

/**
 * Everything that runs for one channel: its chat messages, timers, list expiration, EventSub
 * connection, and AI conversation. Nothing is shared with the runtimes of other channels.
 */
export class ChannelRuntime {
  private readonly timers: ChatTimerScheduler;
  private readonly listExpiration: ChatListExpiration;
  private readonly events: EventSubConnection;
  private readonly ai: AiSession = createAiSession();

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

    if (!isBotMessage && !formattedMessage.startsWith('!') && isAiMention(formattedMessage, channel)) {
      await handleAiMention(this.ai, chat, channel, user, formattedMessage);
      return;
    }

    const { command, value } = parseCommandMessage(formattedMessage);

    await executeCommand({ chat, channel, user, command, value });
  };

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
