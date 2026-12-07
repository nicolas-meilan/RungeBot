import {
  BadRequestException, Body, Controller, Get, HttpCode, Inject, Optional, Post, ServiceUnavailableException, UseGuards,
} from '@nestjs/common';
import { ChannelStatus, SendMessage, sendMessageSchema } from '@runge-bot/contracts/channels';
import type { AuthorizedPanelChannel as PanelChannel } from '../panelAccess';
import { sanitizeChatMessageText } from '@runge-bot/core/utils/chatMessage';
import logger from '@runge-bot/core/utils/logger';
import type { BotControl } from '../../bot/botControl';
import { BOT_CONTROL } from '../../tokens';
import { CurrentChannel, CurrentSession, PanelGuard } from '../panelGuard';
import type { PanelSession } from '../panelSessions';
import { ZodBody } from './validation';

/** The bot in one channel: whether it runs, and messages sent as the bot. */
@Controller('api/channels/:channelId')
@UseGuards(PanelGuard)
export class BotController {
  constructor(@Optional() @Inject(BOT_CONTROL) private readonly bot: BotControl | undefined) {}

  @Get('status')
  status(@CurrentChannel() channel: PanelChannel): ChannelStatus {
    return this.bot?.getChannelStatus(channel.databaseId) ?? { running: false, online: false };
  }

  /** The bot says the text in the channel's chat; 503 when the bot does not run the channel. */
  @Post('messages')
  @HttpCode(204)
  async say(
    @CurrentChannel() channel: PanelChannel,
    @CurrentSession() session: PanelSession,
    @Body(new ZodBody(sendMessageSchema)) body: SendMessage,
  ): Promise<void> {
    const text = sanitizeChatMessageText(body.text).trim();
    if (!text) throw new BadRequestException('The message is empty.');
    if (!await this.bot?.say(channel.databaseId, text)) throw new ServiceUnavailableException('The bot does not run this channel.');
    logger.info(`${session.login} sent a message to ${channel.name} from the panel.`);
  }
}
