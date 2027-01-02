import {
  BadRequestException, Body, Controller, Delete, Get, HttpCode, Inject, NotFoundException, Param, Post, Put, Query, Req, UseGuards,
} from '@nestjs/common';
import {
  AddDiscordChannel, addDiscordChannelSchema, DeletedDiscord, Discord, SaveDiscord, saveDiscordSchema, testDiscordSchema,
} from '@runge-bot/contracts/discord';
import { sameDiscordName } from '@runge-bot/core/domain/discord';
import type { Repositories } from '@runge-bot/core/domain/ports';
import type { IncomingMessage } from 'node:http';
import type { AuthorizedPanelChannel as PanelChannel } from '../panelAccess';
import { isDiscordWebhookDeleted, postDiscordMessage, postDiscordPicture } from '../../../services/discord';
import { REPOSITORIES } from '../../tokens';
import { BroadcasterOnly, CurrentChannel, PanelGuard } from '../panelGuard';
import { readRequestBody } from '../requests';
import { ZodBody } from './validation';

const MAX_DISCORD_CHANNELS = 20;
const MAX_PICTURE_BYTES = 8 * 1024 * 1024;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Where the channel posts in Discord. Its moderators read the names, to choose one for a command or an event. */
@Controller('api/channels/:channelId/discord')
@UseGuards(PanelGuard)
export class DiscordController {
  constructor(@Inject(REPOSITORIES) private readonly repos: Repositories) {}

  @Get()
  async read(@CurrentChannel() channel: PanelChannel): Promise<Discord> {
    const [channels, { shareSummary, shareQuiet, summaryChannelId, summaryMessage, shareWinners, winnerMessage, winnerChannelId, language }] = await Promise.all([
      this.repos.discord.getChannels(channel.databaseId), this.repos.discord.getSettings(channel.databaseId),
    ]);
    return { channels, shareSummary, shareQuiet, summaryChannelId, summaryMessage, shareWinners, winnerMessage, winnerChannelId, language };
  }

  /** Asks Discord about each webhook, without posting anything. */
  @Get('deleted')
  async deleted(@CurrentChannel() channel: PanelChannel): Promise<DeletedDiscord> {
    const webhooks = await this.repos.discord.getWebhooks(channel.databaseId);
    const gone = await Promise.all(webhooks.map(({ url }) => isDiscordWebhookDeleted(url)));
    return { deleted: webhooks.filter((_, index) => gone[index]).map(({ id }) => id) };
  }

  @Put()
  @BroadcasterOnly()
  async save(@CurrentChannel() channel: PanelChannel, @Body(new ZodBody(saveDiscordSchema)) body: SaveDiscord): Promise<Discord> {
    await this.repos.discord.saveSettings(channel.databaseId, body);
    return this.read(channel);
  }

  @Post('channels')
  @BroadcasterOnly()
  async add(@CurrentChannel() channel: PanelChannel, @Body(new ZodBody(addDiscordChannelSchema)) body: AddDiscordChannel): Promise<Discord> {
    const name = body.name.trim().replace(/^#\s*/, '');
    const channels = await this.repos.discord.getChannels(channel.databaseId);
    // Commands and events find their channel by name.
    const same = channels.find((each) => sameDiscordName(each.name, name));
    if (same) {
      // One whose webhook was deleted takes the new one, and keeps what points at it.
      const webhook = await this.repos.discord.getWebhook(channel.databaseId, same.id);
      if (!webhook || !await isDiscordWebhookDeleted(webhook)) {
        throw new BadRequestException('There is already a Discord channel with that name.');
      }
      await this.repos.discord.setWebhook(channel.databaseId, same.id, body.url);
    } else {
      if (channels.length >= MAX_DISCORD_CHANNELS) throw new BadRequestException('There are too many Discord channels. Remove one first.');
      await this.repos.discord.addChannel(channel.databaseId, name, body.url);
    }
    if (body.language && !(await this.repos.discord.getSettings(channel.databaseId)).language) {
      await this.repos.discord.saveSettings(channel.databaseId, { language: body.language });
    }
    return this.read(channel);
  }

  @Delete('channels/:discordChannelId')
  @BroadcasterOnly()
  async remove(@CurrentChannel() channel: PanelChannel, @Param('discordChannelId') id: string): Promise<Discord> {
    if (!await this.repos.discord.removeChannel(channel.databaseId, Number(id))) throw new NotFoundException();
    return this.read(channel);
  }

  @Post('test')
  @BroadcasterOnly()
  @HttpCode(204)
  async test(
    @CurrentChannel() channel: PanelChannel, @Body(new ZodBody(testDiscordSchema)) body: { channelId?: number; message: string },
  ): Promise<void> {
    if (!await postDiscordMessage(await this.webhook(channel, body.channelId), body.message)) this.rejected();
  }

  /** The picture of a stream that the broadcaster shares from the panel, as the raw body. */
  @Post('summary')
  @BroadcasterOnly()
  @HttpCode(204)
  async summary(
    @CurrentChannel() channel: PanelChannel,
    @Req() request: IncomingMessage,
    @Query('stream') stream?: string,
  ): Promise<void> {
    const startedAt = Number(stream);
    if (!Number.isSafeInteger(startedAt) || startedAt <= 0) throw new BadRequestException('Which stream is it?');
    const picture = await readRequestBody(request, MAX_PICTURE_BYTES);
    if (!picture.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) throw new BadRequestException('The picture must be a PNG.');
    const { summaryChannelId, summaryMessage = '' } = await this.repos.discord.getSettings(channel.databaseId);
    const webhook = await this.webhook(channel, summaryChannelId);
    if (!await postDiscordPicture(webhook, summaryMessage, picture, 'stream.png')) this.rejected();
    // What was posted by hand is not posted again on its own.
    const { sharedStream = 0 } = await this.repos.discord.getSettings(channel.databaseId);
    await this.repos.discord.saveSettings(channel.databaseId, { sharedStream: Math.max(sharedStream, startedAt) });
  }

  private async webhook(channel: PanelChannel, discordChannelId?: number): Promise<string> {
    const webhook = await this.repos.discord.getWebhook(channel.databaseId, discordChannelId);
    if (!webhook) throw new BadRequestException('Connect a Discord channel first.');
    return webhook;
  }

  private rejected(): never {
    throw new BadRequestException('Discord did not take the message. Check that the webhook still exists.');
  }
}
