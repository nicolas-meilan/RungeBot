import {
  Body, ConflictException, Controller, Delete, Get, HttpCode, Inject, NotFoundException, Param, Patch, Post, Put, UseGuards,
} from '@nestjs/common';
import {
  AddListItem, addListItemSchema, List, ListAvailability, listAvailabilitySchema, SaveList, saveListSchema, UpdateListItem, updateListItemSchema,
} from '@twitch-bot/contracts/channels';
import type { PanelChannel } from '@twitch-bot/contracts/session';
import type { Repositories } from '@twitch-bot/core/domain/ports';
import type { Services } from '@twitch-bot/core/useCases/index';
import { REPOSITORIES, SERVICES } from '../../tokens';
import { CurrentChannel, PanelGuard } from '../panelGuard';
import { runUseCase, ZodBody } from './validation';

const found = (done: boolean, what: string): void => {
  if (!done) throw new NotFoundException(`${what} not found.`);
};

/** The lists of a channel and their items (each identified by its "key"). */
@Controller('api/channels/:channelId/lists')
@UseGuards(PanelGuard)
export class ListsController {
  constructor(
    @Inject(REPOSITORIES) private readonly repos: Repositories,
    @Inject(SERVICES) private readonly services: Services,
  ) {}

  @Get()
  async list(@CurrentChannel() channel: PanelChannel): Promise<List[]> {
    return Object.entries(await this.repos.chatLists.getChatLists(channel.id)).map(([name, items]) => ({ name, items }));
  }

  /** Creates the list, or changes its expiration and adds `initialItem`. `changed` is false when nothing changed. */
  @Put(':name')
  async save(
    @CurrentChannel() channel: PanelChannel,
    @Param('name') name: string,
    @Body(new ZodBody(saveListSchema)) body: SaveList,
  ): Promise<{ changed: boolean }> {
    return { changed: await runUseCase(() => this.services.lists.saveList(channel.id, name, body)) };
  }

  @Delete(':name')
  @HttpCode(204)
  async remove(@CurrentChannel() channel: PanelChannel, @Param('name') name: string): Promise<void> {
    found(await runUseCase(() => this.services.lists.removeList(channel.id, name)), `List ${name}`);
  }

  /** Removes every item; the list stays. */
  @Post(':name/clean')
  @HttpCode(200)
  async clean(@CurrentChannel() channel: PanelChannel, @Param('name') name: string): Promise<{ removed: number }> {
    return { removed: await runUseCase(() => this.services.lists.cleanList(channel.id, name)) };
  }

  @Put(':name/availability')
  @HttpCode(204)
  async setAvailability(
    @CurrentChannel() channel: PanelChannel,
    @Param('name') name: string,
    @Body(new ZodBody(listAvailabilitySchema)) body: ListAvailability,
  ): Promise<void> {
    found(await runUseCase(() => this.services.lists.setAvailability(channel.id, name, body.available)), `List ${name}`);
  }

  /** Adds an item; 409 when its key is already in the list. */
  @Post(':name/items')
  async addItem(
    @CurrentChannel() channel: PanelChannel,
    @Param('name') name: string,
    @Body(new ZodBody(addListItemSchema)) body: AddListItem,
  ): Promise<{ position: number }> {
    const position = await runUseCase(() => this.services.lists.addItem(channel.id, name, body.item));
    if (position === false) throw new ConflictException('The item is already in the list.');
    return { position };
  }

  @Patch(':name/items/:key')
  @HttpCode(204)
  async updateItem(
    @CurrentChannel() channel: PanelChannel,
    @Param('name') name: string,
    @Param('key') key: string,
    @Body(new ZodBody(updateListItemSchema)) body: UpdateListItem,
  ): Promise<void> {
    found(await runUseCase(() => this.services.lists.updateItem(channel.id, name, key, body.changes)), `Item ${key}`);
  }

  @Delete(':name/items/:key')
  @HttpCode(204)
  async removeItem(@CurrentChannel() channel: PanelChannel, @Param('name') name: string, @Param('key') key: string): Promise<void> {
    found(await runUseCase(() => this.services.lists.removeItem(channel.id, name, key)), `Item ${key}`);
  }
}
