import {
  Body, ConflictException, Controller, Delete, Get, HttpCode, Inject, NotFoundException, Optional, Param, Patch, Post, Put, UseGuards,
} from '@nestjs/common';
import {
  AddListItem, addListItemSchema, List, ListAvailability, listAvailabilitySchema, SaveList, saveListSchema, UpdateListItem, updateListItemSchema,
} from '@runge-bot/contracts/channels';
import type { AuthorizedPanelChannel as PanelChannel } from '../panelAccess';
import type { Repositories } from '@runge-bot/core/domain/ports';
import type { Services } from '@runge-bot/core/useCases/index';
import { REPOSITORIES, SERVICES } from '../../tokens';
import { CurrentChannel, PanelGuard } from '../panelGuard';
import { runUseCase, ZodBody } from './validation';
import type { BotControl } from '../../bot/botControl';
import { BOT_CONTROL } from '../../tokens';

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
    @Optional() @Inject(BOT_CONTROL) private readonly bot: BotControl | undefined,
  ) {}

  @Get()
  async list(@CurrentChannel() channel: PanelChannel): Promise<List[]> {
    return this.repos.chatLists.getChatListDetails(channel.databaseId);
  }

  /** Creates the list, or changes its expiration and adds `initialItem`. `changed` is false when nothing changed. */
  @Put(':name')
  async save(
    @CurrentChannel() channel: PanelChannel,
    @Param('name') name: string,
    @Body(new ZodBody(saveListSchema)) body: SaveList,
  ): Promise<{ changed: boolean }> {
    const changed = await runUseCase(() => this.services.lists.saveList(channel.databaseId, name, body));
    if (changed && body.initialItem && typeof this.bot?.runListAction === 'function') {
      const listName = name.toLowerCase().replace(/\s+/g, '_');
      const items = (await this.repos.chatLists.getChatLists(channel.databaseId))[listName] ?? [];
      const item = [...items].reverse().find((candidate) => String(candidate.key) === String(body.initialItem?.key)) ?? body.initialItem;
      await this.bot.runListAction(channel.databaseId, 'add', listName, item);
    }
    return { changed };
  }

  @Delete(':name')
  @HttpCode(204)
  async remove(@CurrentChannel() channel: PanelChannel, @Param('name') name: string): Promise<void> {
    found(await runUseCase(() => this.services.lists.removeList(channel.databaseId, name)), `List ${name}`);
  }

  /** Removes every item; the list stays. */
  @Post(':name/clean')
  @HttpCode(200)
  async clean(@CurrentChannel() channel: PanelChannel, @Param('name') name: string): Promise<{ removed: number }> {
    const listName = name.toLowerCase().replace(/\s+/g, '_');
    const items = (await this.repos.chatLists.getChatLists(channel.databaseId))[listName] ?? [];
    const removed = await runUseCase(() => this.services.lists.cleanList(channel.databaseId, name));
    if (typeof this.bot?.runListAction === 'function') {
      for (const item of items) await this.bot.runListAction(channel.databaseId, 'remove', listName, item);
    }
    return { removed };
  }

  @Put(':name/availability')
  @HttpCode(204)
  async setAvailability(
    @CurrentChannel() channel: PanelChannel,
    @Param('name') name: string,
    @Body(new ZodBody(listAvailabilitySchema)) body: ListAvailability,
  ): Promise<void> {
    found(await runUseCase(() => this.services.lists.setAvailability(channel.databaseId, name, body.available)), `List ${name}`);
  }

  /** Adds an item; 409 when its key is already in the list. */
  @Post(':name/items')
  async addItem(
    @CurrentChannel() channel: PanelChannel,
    @Param('name') name: string,
    @Body(new ZodBody(addListItemSchema)) body: AddListItem,
  ): Promise<{ position: number }> {
    const position = await runUseCase(() => this.services.lists.addItem(channel.databaseId, name, body.item));
    if (position === false) throw new ConflictException('The item is already in the list.');
    const listName = name.toLowerCase().replace(/\s+/g, '_');
    const storedItem = (await this.repos.chatLists.getChatLists(channel.databaseId))[listName]?.[position - 1] ?? body.item;
    if (typeof this.bot?.runListAction === 'function') await this.bot.runListAction(channel.databaseId, 'add', listName, storedItem);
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
    found(await runUseCase(() => this.services.lists.updateItem(channel.databaseId, name, key, body.changes)), `Item ${key}`);
  }

  @Patch(':name/items/id/:itemId')
  @HttpCode(204)
  async updateItemById(
    @CurrentChannel() channel: PanelChannel,
    @Param('itemId') itemId: string,
    @Body(new ZodBody(updateListItemSchema)) body: UpdateListItem,
  ): Promise<void> {
    found(await runUseCase(() => this.services.lists.updateItemById(channel.databaseId, Number(itemId), body.changes)), `Item ${itemId}`);
  }

  @Delete(':name/items/:key')
  @HttpCode(204)
  async removeItem(@CurrentChannel() channel: PanelChannel, @Param('name') name: string, @Param('key') key: string): Promise<void> {
    const listName = name.toLowerCase().replace(/\s+/g, '_');
    const items = (await this.repos.chatLists.getChatLists(channel.databaseId))[listName] ?? [];
    const item = items.find((candidate) => String(candidate.key) === key);
    found(await runUseCase(() => this.services.lists.removeItem(channel.databaseId, name, key)), `Item ${key}`);
    if (item && typeof this.bot?.runListAction === 'function') await this.bot.runListAction(channel.databaseId, 'remove', listName, item);
  }

  @Delete(':name/items/id/:itemId')
  @HttpCode(204)
  async removeItemById(@CurrentChannel() channel: PanelChannel, @Param('name') name: string, @Param('itemId') itemId: string): Promise<void> {
    const listName = name.toLowerCase().replace(/\s+/g, '_');
    const list = (await this.repos.chatLists.getChatListDetails(channel.databaseId)).find((candidate) => candidate.name === listName);
    const index = list?.itemIds.indexOf(Number(itemId)) ?? -1;
    const item = list && index >= 0 ? list.items[index] : undefined;
    found(await this.services.lists.removeItemById(channel.databaseId, Number(itemId)), `Item ${itemId}`);
    if (item && typeof this.bot?.runListAction === 'function') await this.bot.runListAction(channel.databaseId, 'remove', listName, item);
  }
}
