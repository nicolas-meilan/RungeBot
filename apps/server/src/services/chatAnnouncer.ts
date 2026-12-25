import { Injectable } from '@nestjs/common';
import logger from '@runge-bot/core/utils/logger';

type Say = (channelId: number, message: string) => Promise<unknown>;

/** Lets the music and the giveaways talk in the chat: the bot, which starts after them, gives its voice here. */
@Injectable()
export class ChatAnnouncer {
  private speak: Say | undefined;

  useVoice(say: Say | undefined): void {
    this.speak = say;
  }

  say(channelId: number, message: string): void {
    this.speak?.(channelId, message).catch((error: unknown) => logger.error('Could not say it in the chat:', error));
  }
}
