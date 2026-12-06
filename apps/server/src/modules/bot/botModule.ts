import { Global, Module } from '@nestjs/common';
import { BOT_CONTROL } from '../tokens';
import { BotService } from './botService';

/**
 * The chat bot: every ready channel, its chat connection, EventSub, timers, lists, and AI. Global, so
 * the API reaches its BotControl when both run in the same process.
 */
@Global()
@Module({
  providers: [BotService, { provide: BOT_CONTROL, useExisting: BotService }],
  exports: [BotService, BOT_CONTROL],
})
export class BotModule {}
