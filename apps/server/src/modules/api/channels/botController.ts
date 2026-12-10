import {
  BadRequestException, Body, Controller, Get, HttpCode, Inject, Optional, Post, ServiceUnavailableException, UseGuards,
} from '@nestjs/common';
import { ChannelStatus, SendMessage, sendMessageSchema } from '@runge-bot/contracts/channels';
import type { AuthorizedPanelChannel as PanelChannel } from '../panelAccess';
import { sanitizeChatMessageText } from '@runge-bot/core/utils/chatMessage';
import logger from '@runge-bot/core/utils/logger';
import type { Services } from '@runge-bot/core/useCases/index';
import type { BotControl } from '../../bot/botControl';
import { BOT_CONTROL, SERVICES } from '../../tokens';
import { BroadcasterOnly, CurrentChannel, CurrentSession, PanelGuard } from '../panelGuard';
import type { PanelSession } from '../panelSessions';
import { ZodBody } from './validation';

/** The bot in one channel: whether it runs (and pausing it), and messages sent as the bot. */
@Controller('api/channels/:channelId')
@UseGuards(PanelGuard)
export class BotController {
  constructor(
    @Inject(SERVICES) private readonly services: Services,
    @Optional() @Inject(BOT_CONTROL) private readonly bot: BotControl | undefined,
  ) {}

  @Get('status')
  status(@CurrentChannel() channel: PanelChannel): Promise<ChannelStatus> {
    return this.readStatus(channel);
  }

  /**
   * The broadcaster pauses the bot in the channel: it leaves the chat and EventSub until resumed. Without
   * the bot in this process (`api` mode) the pause is stored and applies when the bot starts.
   */
  @Post('status/pause')
  @BroadcasterOnly()
  async pause(@CurrentChannel() channel: PanelChannel, @CurrentSession() session: PanelSession): Promise<ChannelStatus> {
    if (this.bot) await this.bot.pauseChannel(channel.databaseId);
    else await this.services.channels.pause(channel.databaseId, 'manual');
    logger.info(`${session.login} paused the bot in ${channel.name}.`);
    return this.readStatus(channel);
  }

  @Post('status/resume')
  @BroadcasterOnly()
  async resume(@CurrentChannel() channel: PanelChannel, @CurrentSession() session: PanelSession): Promise<ChannelStatus> {
    if (this.bot) await this.bot.resumeChannel(channel.databaseId);
    else await this.services.channels.resume(channel.databaseId);
    logger.info(`${session.login} resumed the bot in ${channel.name}.`);
    return this.readStatus(channel);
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

  /** What the bot does in the channel; the pause comes from the database, so it shows in every mode. */
  private async readStatus(channel: PanelChannel): Promise<ChannelStatus> {
    const running = this.bot?.getChannelStatus(channel.databaseId) ?? { running: false, online: false };
    const { pause } = await this.services.channels.getState(channel.databaseId);
    return { running: running.running, online: running.online, paused: pause?.reason ?? null };
  }
}
