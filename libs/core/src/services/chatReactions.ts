import { executeChatReactionAction } from '../commandDispatcher';
import type { ChannelContext } from '../domain/channel';
import type { ChatPort, ChatUser } from '../domain/chat';
import type { ChatReaction } from '../domain/reactions';
import logger from '../utils/logger';
import { matchReaction } from './reactionMatcher';

/** The reactions of one channel, with when each one last ran (in memory). */
export class ChatReactions {
  /** By the reaction as it was read: after a change they are read again, so whoever edits one can try it at once. */
  private readonly lastRuns = new WeakMap<ChatReaction, number>();

  public constructor(
    private readonly chat: ChatPort,
    private readonly channel: ChannelContext,
  ) {}

  /**
   * Runs the reaction a message fires, if any. It stays silent when it does not run (its wait, a command
   * the person cannot use, an error): nobody asked the bot for anything.
   */
  public async handle(user: ChatUser, text: string): Promise<void> {
    const { chat, channel } = this;
    try {
      const match = matchReaction(await channel.repos.chatReactions.getChatReactions(channel.id), text);
      if (!match) return;
      const { reaction, value } = match;
      const now = Date.now();
      const last = this.lastRuns.get(reaction);
      if (last !== undefined && now - last < reaction.cooldownSeconds * 1000) return;
      // Before running: a second message meanwhile must not run it too.
      this.lastRuns.set(reaction, now);
      const allowed = await executeChatReactionAction({ chat, channel, user, action: reaction.action, value });
      if (allowed) {
        logger.info(`Ran reaction ${reaction.id}.`);
      } else {
        // Someone who cannot use its command does not make the rest wait.
        this.lastRuns.delete(reaction);
      }
    } catch (error) {
      logger.error(`Failed to run a reaction: ${error instanceof Error ? error.message : 'Unknown error.'}`);
    }
  }
}
