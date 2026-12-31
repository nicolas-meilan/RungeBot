import { ChatPort } from '../domain/chat';
import { ChannelContext, ChannelTimers } from '../domain/channel';
import { executeChatEventAction } from '../commandDispatcher';
import { TemplateRuntimeContext } from '../configuration/chatCommandVariables';
import { ChatTimer } from '../domain/timers';
import { MAX_CHAT_TIMER_CHAT_LINES } from '../useCases/timers';
import logger from '../utils/logger';

/** How far back a timer looks for chat messages, as Nightbot does. */
const CHAT_LINES_WINDOW_MS = 5 * 60 * 1000;

/** The stored timers of one channel, each on its own interval. */
export class ChatTimerScheduler implements ChannelTimers {
  private readonly scheduled = new Map<string, ReturnType<typeof setInterval>>();
  private running = false;
  /** When the last chat messages arrived, oldest first. */
  private chatLines: number[] = [];

  public constructor(
    private readonly chat: ChatPort,
    private readonly channel: ChannelContext,
  ) {}

  /** A viewer (not the bot) wrote in the chat. */
  public noteChatMessage(): void {
    this.chatLines.push(Date.now());
    if (this.chatLines.length > MAX_CHAT_TIMER_CHAT_LINES) this.chatLines.shift();
  }

  /** Schedules the stored timers. Errors are logged: the channel runs without timers until a reload works. */
  public async start(): Promise<void> {
    this.running = true;
    try {
      await this.reload();
    } catch (error) {
      logger.error('Failed to load chat timers:', error);
    }
  }

  /**
   * Reloads every stored timer and restarts its interval. Called on start and whenever a timer is
   * added or removed, so changes apply without restarting the bot. Does nothing unless started.
   */
  public readonly reload = async (): Promise<void> => {
    if (!this.running) return;
    const timers = await this.channel.repos.chatTimers.getChatTimers(this.channel.id);
    // Stopped while reading: leave nothing scheduled.
    if (!this.running) return;
    this.clear();
    for (const timer of timers) {
      this.scheduled.set(
        timer.name,
        setInterval(() => { void this.run(timer); }, timer.intervalMinutes * 60 * 1000),
      );
    }
    logger.info(`Chat timers scheduled: ${timers.map(({ name, intervalMinutes }) => `${name} (${intervalMinutes} min)`).join(', ') || 'none'}`);
  };

  public stop(): void {
    this.running = false;
    this.clear();
  }

  private clear(): void {
    this.scheduled.forEach((interval) => clearInterval(interval));
    this.scheduled.clear();
  }

  private async run(timer: ChatTimer): Promise<void> {
    const { chat, channel } = this;
    // Timers only speak while the stream is live, like the old follow/prime reminders.
    if (!channel.stream.isOnline) return;
    // A quiet chat: this turn is skipped, so the bot does not talk to itself.
    const since = Date.now() - CHAT_LINES_WINDOW_MS;
    this.chatLines = this.chatLines.filter((time) => time > since);
    if (this.chatLines.length < timer.minChatLines) return;

    try {
      await executeChatEventAction({
        chat,
        channel,
        action: timer.action,
        runtimeContext: {
          TIMER_NAME: timer.name,
          STREAM_IS_ONLINE: channel.stream.isOnline,
          BROADCASTER: channel.broadcaster.twitchUsername,
          TIMESTAMP: Date.now(),
          LIST: await channel.repos.chatLists.getChatListTemplateData(channel.id),
          USER: { username: channel.broadcaster.twitchUsername, displayName: channel.broadcaster.twitchUsername },
          VALUE: '',
        } satisfies TemplateRuntimeContext,
      });
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown timer error.';
      logger.error(`Failed to execute chat timer "${timer.name}": ${errorMessage}`);
    }
  }
}
