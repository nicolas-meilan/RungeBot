import {
  Body, Controller, Delete, Get, HttpCode, Inject, NotFoundException, Param, Patch, Post, Put, Query, UseGuards,
} from '@nestjs/common';
import {
  Command, CommandDefaults, CreateCommand, createCommandSchema, SetCommandDefaults, setCommandDefaultsSchema, SetCommandCounter, setCommandCounterSchema, UpdateCommand, updateCommandSchema,
} from '@runge-bot/contracts/channels';
import type { AuthorizedPanelChannel as PanelChannel } from '../panelAccess';
import type { ChatCommand } from '@runge-bot/core/domain/commands';
import type { Repositories } from '@runge-bot/core/domain/ports';
import { COMMAND_DELIMITER, type ChatCommandDefinition } from '@runge-bot/core/services/chatCommandExecutor';
import type { Services } from '@runge-bot/core/useCases/index';
import { REPOSITORIES, SERVICES } from '../../tokens';
import { CurrentChannel, PanelGuard } from '../panelGuard';
import { runUseCase, ZodBody } from './validation';

/** A command as the panel reads it: the definition always carries its separator, / when none is stored. */
const toCommand = ({ id, aliases, definition, description, allowedRoles, isSubcommand, counter }: ChatCommand): Command => ({
  id,
  aliases,
  definition: { ...definition, argumentSeparator: definition.argumentSeparator ?? COMMAND_DELIMITER } as Command['definition'],
  description,
  allowedRoles,
  isSubcommand,
  counter,
});

/** The stored commands of a channel, subcommands included. */
@Controller('api/channels/:channelId/commands')
@UseGuards(PanelGuard)
export class CommandsController {
  constructor(
    @Inject(REPOSITORIES) private readonly repos: Repositories,
    @Inject(SERVICES) private readonly services: Services,
  ) {}

  @Get()
  list(@CurrentChannel() channel: PanelChannel): Command[] {
    return this.repos.chatCommands.getChatCommands(channel.databaseId, { includeSubcommands: true }).map(toCommand);
  }

  @Get(':alias')
  get(@CurrentChannel() channel: PanelChannel, @Param('alias') alias: string): Command {
    const command = this.services.commands.getCommand(channel.databaseId, alias);
    if (!command) throw new NotFoundException(`Command ${alias} not found.`);
    return toCommand(command);
  }

  @Post()
  async create(@CurrentChannel() channel: PanelChannel, @Body(new ZodBody(createCommandSchema)) body: CreateCommand): Promise<Command> {
    return toCommand(await runUseCase(() => this.services.commands.addCommand(
      channel.databaseId,
      body.aliases,
      body.definition as ChatCommandDefinition,
      body.description,
      body.allowedRoles,
      body.isSubcommand,
    )));
  }

  /** Replaces the whole command (aliases included); its defaults stay. */
  @Put(':alias')
  async replace(
    @CurrentChannel() channel: PanelChannel,
    @Param('alias') alias: string,
    @Body(new ZodBody(createCommandSchema)) body: CreateCommand,
  ): Promise<Command> {
    return toCommand(await runUseCase(() => this.services.commands.updateCommand(channel.databaseId, alias, {
      aliases: body.aliases,
      definition: body.definition as ChatCommandDefinition,
      description: body.description,
      allowedRoles: body.allowedRoles,
      isSubcommand: body.isSubcommand,
    })));
  }

  @Patch(':alias')
  async update(
    @CurrentChannel() channel: PanelChannel,
    @Param('alias') alias: string,
    @Body(new ZodBody(updateCommandSchema)) body: UpdateCommand,
  ): Promise<Command> {
    return toCommand(await runUseCase(() => this.services.commands.updateDescription(channel.databaseId, alias, body.description)));
  }

  @Put(':alias/counter')
  async setCounter(
    @CurrentChannel() channel: PanelChannel,
    @Param('alias') alias: string,
    @Body(new ZodBody(setCommandCounterSchema)) body: SetCommandCounter,
  ): Promise<Command> {
    return toCommand(await runUseCase(() => this.services.commands.setCounter(channel.databaseId, alias, body.counter)));
  }

  /** Removes one alias; the command goes too when it was its last one. */
  @Delete(':alias')
  async remove(@CurrentChannel() channel: PanelChannel, @Param('alias') alias: string): Promise<{ alias: string; valueDeleted: boolean }> {
    const removed = await runUseCase(() => this.services.commands.removeCommand(channel.databaseId, alias));
    if (!removed) throw new NotFoundException(`Command ${alias} not found.`);
    return removed;
  }

  @Get(':alias/defaults')
  defaults(@CurrentChannel() channel: PanelChannel, @Param('alias') alias: string): Promise<CommandDefaults> {
    if (!this.services.commands.getCommand(channel.databaseId, alias)) throw new NotFoundException(`Command ${alias} not found.`);
    return runUseCase(() => this.services.commands.getDefaultValues(channel.databaseId, alias));
  }

  @Put(':alias/defaults')
  @HttpCode(204)
  async setDefaults(
    @CurrentChannel() channel: PanelChannel,
    @Param('alias') alias: string,
    @Body(new ZodBody(setCommandDefaultsSchema)) body: SetCommandDefaults,
  ): Promise<void> {
    await runUseCase(() => this.services.commands.setDefaultValues(channel.databaseId, alias, body.targetField, body.lookupValue, body.values));
  }

  /** Removes the default values of a command, optionally only of one field or lookup key. */
  @Delete(':alias/defaults')
  async removeDefaults(
    @CurrentChannel() channel: PanelChannel,
    @Param('alias') alias: string,
    @Query('targetField') targetField: unknown,
    @Query('lookupValue') lookupValue: unknown,
  ): Promise<{ removed: number }> {
    const text = (value: unknown) => (typeof value === 'string' && value ? value : undefined);
    return { removed: await runUseCase(() => this.services.commands.removeDefaultValues(channel.databaseId, alias, text(targetField), text(lookupValue))) };
  }
}
