import { Body, Controller, Delete, Get, HttpCode, Inject, NotFoundException, Param, Put, UseGuards } from '@nestjs/common';
import { SetVariable, setVariableSchema } from '@runge-bot/contracts/channels';
import type { AuthorizedPanelChannel as PanelChannel } from '../panelAccess';
import type { Services } from '@runge-bot/core/useCases/index';
import { SERVICES } from '../../tokens';
import { BroadcasterOnly, CurrentChannel, PanelGuard } from '../panelGuard';
import { runUseCase, ZodBody } from './validation';

/** The encrypted variables of a channel. Only their names are ever listed. Broadcaster only. */
@Controller('api/channels/:channelId/variables')
@UseGuards(PanelGuard)
@BroadcasterOnly()
export class VariablesController {
  constructor(@Inject(SERVICES) private readonly services: Services) {}

  @Get()
  async list(@CurrentChannel() channel: PanelChannel): Promise<{ names: string[] }> {
    return { names: await this.services.variables.listVariableNames(channel.databaseId) };
  }

  @Put(':name')
  async set(
    @CurrentChannel() channel: PanelChannel,
    @Param('name') name: string,
    @Body(new ZodBody(setVariableSchema)) body: SetVariable,
  ): Promise<{ name: string }> {
    return { name: await runUseCase(() => this.services.variables.setVariable(channel.databaseId, name, body.value), { validation: true }) };
  }

  @Delete(':name')
  @HttpCode(204)
  async remove(@CurrentChannel() channel: PanelChannel, @Param('name') name: string): Promise<void> {
    if (!await runUseCase(() => this.services.variables.removeVariable(channel.databaseId, name), { validation: true })) {
      throw new NotFoundException(`Variable ${name} not found.`);
    }
  }
}
