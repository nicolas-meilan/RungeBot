import type { ChannelContext } from '@runge-bot/core/domain/channel';
import type { ChatUser } from '@runge-bot/core/domain/chat';
import logger from '@runge-bot/core/utils/logger';
import { KNOWN_BOTS } from '@runge-bot/twitch/chatters';

/** How often the counts are stored and the stream's start and end are noticed. */
const SYNC_MS = 15_000;

/**
 * Keeps what the summary of a channel's stream needs: when it started and ended, and how much each
 * one wrote. Messages are counted in memory and stored every few seconds.
 */
export class StreamTracker {
  private pending = new Map<string, { twitchId: string; name: string; messages: number }>();
  /** This process saw the stream live, so it knows when it ended. */
  private sawLive = false;
  private interval?: ReturnType<typeof setInterval>;
  private work: Promise<void> = Promise.resolve();

  public constructor(private readonly channel: ChannelContext) {}

  /** A chat message that is not the bot's. */
  public noteMessage({ id, username, displayName }: ChatUser): void {
    const { stream, broadcaster } = this.channel;
    if (!stream.isOnline || !id || id === broadcaster.twitchId || KNOWN_BOTS.has(username)) return;
    const viewer = this.pending.get(id) ?? { twitchId: id, name: displayName || username, messages: 0 };
    viewer.messages += 1;
    this.pending.set(id, viewer);
  }

  public async start(): Promise<void> {
    this.stop();
    this.interval = setInterval(() => void this.sync(), SYNC_MS);
    await this.sync();
  }

  /** Stores what was counted. The stream stays open: it may go on after a restart. */
  public stop(): void {
    if (!this.interval) return;
    clearInterval(this.interval);
    this.interval = undefined;
    void this.sync();
  }

  /** One at a time, so a slow one is not overtaken. Never rejects. */
  public sync(now = Date.now()): Promise<void> {
    this.work = this.work.then(() => this.store(now))
      .catch((error: unknown) => { logger.error(`Could not store the stream summary of ${this.channel.name}:`, error); });
    return this.work;
  }

  private async store(now: number): Promise<void> {
    const { id, stream, repos, services } = this.channel;
    const online = stream.isOnline;
    if (online) {
      // Without Twitch's start time, the first one seen is kept for as long as the stream is live.
      stream.startedAt ??= now;
      await services.streamSummary.open(id, this.channel.broadcaster.twitchId, stream.startedAt, now);
    }
    if (this.pending.size) {
      const viewers = [...this.pending.values()];
      this.pending = new Map();
      await repos.streamSummary.addMessages(id, viewers);
    }
    if (!online) await repos.streamSummary.close(id, this.sawLive ? now : undefined);
    this.sawLive = online;
  }
}
