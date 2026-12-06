import { Module } from '@nestjs/common';
import { BotService } from './botService';

/** The chat bot: every ready channel, its chat connection, EventSub, timers, lists, and AI. */
@Module({
  providers: [BotService],
  exports: [BotService],
})
export class BotModule {}
