import { ChatMessage, ChatPort } from '@runge-bot/core/domain/chat';
import { ChannelContext } from '@runge-bot/core/domain/channel';
import { executeCommand, parseCommandMessage } from '@runge-bot/core/commandDispatcher';
import { COMMAND_PREFIX } from '@runge-bot/core/configuration/commandPrefix';
import { AiSession, createAiSession, handleAiMention, isAiMention } from '@runge-bot/core/services/aiService/aiService';
import { ChatReactions } from '@runge-bot/core/services/chatReactions';
import { handleGiveawayMessage } from '@runge-bot/core/services/giveaways/giveawayChat';
import { ChatTimerScheduler } from '@runge-bot/core/services/chatTimers';
import { ChatListExpiration } from '@runge-bot/core/services/chatListExpiration';
import { EventSubConnection } from '@runge-bot/twitch/events';
import { StreamTracker } from './streamTracker';
import { getAppConfig } from '@runge-bot/config/appConfig';

/**
 * Everything that runs for one channel: its chat messages, timers, list expiration, EventSub
 * connection, and AI conversation. Nothing is shared with the runtimes of other channels.
 */
export class ChannelRuntime {
  private readonly reactions: ChatReactions;
  private readonly timers: ChatTimerScheduler;
  private readonly listExpiration: ChatListExpiration;
  private readonly events: EventSubConnection;
  private readonly summary: StreamTracker;
  private readonly ai: AiSession = createAiSession(getAppConfig().ai);

  public constructor(
    public readonly channel: ChannelContext,
    private readonly chat: ChatPort,
  ) {
    this.reactions = new ChatReactions(chat, channel);
    this.timers = new ChatTimerScheduler(chat, channel);
    this.listExpiration = new ChatListExpiration(chat, channel);
    this.summary = new StreamTracker(channel);
    this.events = new EventSubConnection(channel, chat);
    // The admin commands reschedule this channel's timers through its context.
    channel.timers = this.timers;
  }

  /** Runs a chat message of this channel: one for the current giveaway, a command, an AI mention, or a phrase with a reaction. */
  public readonly handleMessage = async ({ text, user, self }: ChatMessage): Promise<void> => {
    const { chat, channel } = this;
    const formattedMessage = text.trim();
    // When the bot is the broadcaster's own account, only what this process sent (self) is the bot's:
    // the broadcaster typing in the chat is still the broadcaster.
    const botIsBroadcaster = channel.bot.twitchId === channel.broadcaster.twitchId;
    const isBotMessage = self || (!botIsBroadcaster && user.username.toLowerCase() === channel.bot.twitchUsername);

    if (!isBotMessage) {
      this.timers.noteChatMessage();
      this.summary.noteMessage(user);
    }

    if (!isBotMessage && await handleGiveawayMessage({ chat, channel, user, text: formattedMessage })) return;

    const isCommand = formattedMessage.startsWith(COMMAND_PREFIX);

    if (!isBotMessage && !isCommand && isAiMention(formattedMessage, channel)) {
      await handleAiMention(this.ai, chat, channel, user, formattedMessage);
      return;
    }
    if (!isCommand) {
      if (!isBotMessage) await this.reactions.handle(user, formattedMessage);
      return;
    }

    const { command, value } = parseCommandMessage(formattedMessage);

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
    await this.summary.start();
  }

  public stop(): void {
    this.timers.stop();
    this.listExpiration.stop();
    this.events.stop();
    this.summary.stop();
  }
}
