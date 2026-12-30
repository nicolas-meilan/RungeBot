import { Body, Controller, HttpCode, Inject, Post, UseGuards } from '@nestjs/common';
import { PreviewTemplate, previewTemplateSchema, TemplatePreview } from '@runge-bot/contracts/channels';
import type { AuthorizedPanelChannel as PanelChannel } from '../panelAccess';
import type { Repositories } from '@runge-bot/core/domain/ports';
import { previewTemplate } from '@runge-bot/core/useCases/templatePreview';
import { REPOSITORIES } from '../../tokens';
import { CurrentChannel, PanelGuard } from '../panelGuard';
import { ZodBody } from './validation';

/** How a text being written would read in the chat, and what is wrong with it. It saves and sends nothing. */
@Controller('api/channels/:channelId/templates')
@UseGuards(PanelGuard)
export class TemplatesController {
  constructor(@Inject(REPOSITORIES) private readonly repos: Repositories) {}

  @Post('preview')
  @HttpCode(200)
  preview(@CurrentChannel() channel: PanelChannel, @Body(new ZodBody(previewTemplateSchema)) body: PreviewTemplate): Promise<TemplatePreview> {
    return previewTemplate(this.repos, { id: channel.databaseId, broadcaster: channel.name }, body);
  }
}
