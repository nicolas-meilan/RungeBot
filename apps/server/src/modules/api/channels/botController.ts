import {
  BadRequestException, Body, Controller, Get, HttpCode, Inject, Optional, Post, Query, ServiceUnavailableException, UseGuards,
} from '@nestjs/common';
import { ChannelStatus, LoginPermissions, SendMessage, sendMessageSchema } from '@runge-bot/contracts/channels';
import type { StreamSummaryAnswer } from '@runge-bot/contracts/streamSummary';
import type { StreamSummary } from '@runge-bot/core/domain/streamSummary';
import type { AuthorizedPanelChannel as PanelChannel } from '../panelAccess';
import { sanitizeChatMessageText } from '@runge-bot/core/utils/chatMessage';
import logger from '@runge-bot/core/utils/logger';
import type { Repositories } from '@runge-bot/core/domain/ports';
import type { TwitchUser } from '@runge-bot/core/domain/accounts';
import type { Services } from '@runge-bot/core/useCases/index';
import { AccountTokenStore, getScopesForRoles, missingScopes } from '@runge-bot/twitch/auth';
import { fetchAvatarImages } from '@runge-bot/twitch/avatars';
import { LoginFlow } from '@runge-bot/twitch/loginFlow';
import type { BotControl } from '../../bot/botControl';
import { ACCOUNT_TOKENS, BOT_CONTROL, REPOSITORIES, SERVICES } from '../../tokens';
import { BroadcasterOnly, CurrentChannel, CurrentSession, PanelGuard } from '../panelGuard';
import type { PanelSession } from '../panelSessions';
import { ZodBody } from './validation';

/** The bot in one channel: whether it runs (and pausing it), what its logins lack, and messages sent as the bot. */
@Controller('api/channels/:channelId')
@UseGuards(PanelGuard)
export class BotController {
  constructor(
    @Inject(SERVICES) private readonly services: Services,
    @Inject(REPOSITORIES) private readonly repos: Repositories,
    @Inject(ACCOUNT_TOKENS) private readonly tokens: AccountTokenStore,
    @Inject(LoginFlow) private readonly logins: LoginFlow,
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

  /** A finished stream (`at` 0 is the last one), for the image the broadcaster shares. */
  @Get('stream-summary')
  @BroadcasterOnly()
  async streamSummary(
    @CurrentChannel() channel: PanelChannel, @Query('at') at?: string, @Query('photos') photos?: string,
  ): Promise<StreamSummaryAnswer> {
    const broadcaster = await this.repos.users.getUserByTwitchUsername(channel.name);
    if (!broadcaster) return { summary: null, at: 0, total: 0, photos: {} };
    const answer = await this.services.streamSummary.getAt(channel.databaseId, broadcaster.twitchId, Number(at) || 0);
    return { ...answer, photos: photos && answer.summary ? await this.readPhotos(channel, answer.summary) : {} };
  }

  private async readPhotos(channel: PanelChannel, { chatters, winner, requester, raids }: StreamSummary): Promise<Record<string, string>> {
    const ids = [...chatters.map(({ twitchId }) => twitchId), winner?.twitchId, requester?.twitchId, raids?.top.twitchId];
    const bot = await this.repos.channels.getChannelBot(channel.name);
    const accessToken = bot && (await this.tokens.get(bot))?.access_token;
    return accessToken ? fetchAvatarImages([...new Set(ids.filter((id): id is string => !!id))], accessToken) : {};
  }

  /** Which accounts of the channel have to log in again to grant the permissions RungeBot asks for today. */
  @Get('login-permissions')
  @BroadcasterOnly()
  async loginPermissions(@CurrentChannel() channel: PanelChannel): Promise<LoginPermissions> {
    const broadcaster = await this.repos.users.getUserByTwitchUsername(channel.name);
    const bot = await this.repos.channels.getChannelBot(channel.name);
    const [broadcasterLacks, botLacks] = await Promise.all([
      broadcaster ? this.lacksScopes(broadcaster, await this.logins.getPanelLoginScopes(broadcaster.twitchId)) : false,
      bot && bot.id !== broadcaster?.id ? this.lacksScopes(bot, getScopesForRoles(['bot'])) : false,
    ]);
    return { missing: [...(broadcasterLacks ? ['broadcaster' as const] : []), ...(botLacks ? ['bot' as const] : [])] };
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

  /** False when it cannot be known: without a login (the panel already asks for it) or without an answer from Twitch. */
  private async lacksScopes(account: TwitchUser, scopes: string[]): Promise<boolean> {
    try {
      const login = await this.tokens.load(account);
      return !!login && missingScopes(login.identity, scopes).length > 0;
    } catch (error) {
      logger.warn(`The permissions of ${account.twitchUsername} could not be read:`, error);
      return false;
    }
  }

  /** What the bot does in the channel; the pause comes from the database, so it shows in every mode. */
  private async readStatus(channel: PanelChannel): Promise<ChannelStatus> {
    const running = this.bot?.getChannelStatus(channel.databaseId) ?? { running: false, online: false };
    const { pause } = await this.services.channels.getState(channel.databaseId);
    return { running: running.running, online: running.online, paused: pause?.reason ?? null };
  }
}
